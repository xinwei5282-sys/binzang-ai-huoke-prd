"""Loopback-only web entry for a dedicated project-management test instance."""

import argparse
from datetime import date, datetime
from functools import partial
import hashlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import re
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock
from time import monotonic
from types import SimpleNamespace
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4
from zoneinfo import ZoneInfo

from langgraph.types import Command

from meeting_to_tasks import build_workflow, openproject_api
from model_providers import transcribe
from project_materials import MAX_SIZE as MAX_MATERIAL, analyse_project_material, anchor_for, material_archive, material_state, material_tasks, personal_tasks, publish_tasks, read_material, read_stored_material, store_material, suggest_tasks, task_detail
from project_schedule import ProjectSchedule
from project_workflow import ProjectWorkflow, WorkflowError
from codex_usage import CodexTime

ROOT = Path(__file__).resolve().parent
MAX_AUDIO = 25 * 1024 * 1024
MEETING_PROJECT_PREFIX = "aihuoke-cycle-meeting-"
AUDIO_TYPES = {".wav", ".mp3", ".m4a", ".webm", ".ogg", ".mp4"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8038)
    parser.add_argument("--url", default="http://127.0.0.1:8037")
    parser.add_argument("--project", type=int, required=True)
    parser.add_argument("--workflow-users", nargs=3, type=int, metavar=("MANAGER", "STAFF", "QA"))
    parser.add_argument("--business-user", type=int, metavar="USER")
    parser.add_argument("--report-project", action="append", type=int, default=[])
    parser.add_argument("--task-type", type=int, required=True)
    parser.add_argument("--whisper-model", type=Path)
    parser.add_argument("--codex-usage-config", type=Path)
    parser.add_argument("--token-file", type=Path)
    parser.add_argument("--meeting-demo", type=Path, help="Local meeting demo fixture")
    args = parser.parse_args()
    if args.token_file:
        os.environ["OPENPROJECT_API_TOKEN"] = args.token_file.read_text().strip()
    if not os.getenv("OPENPROJECT_API_TOKEN"):
        parser.error("Provide OPENPROJECT_API_TOKEN or --token-file")
    args.existing_task = None
    meeting_demo = json.loads(args.meeting_demo.read_text()) if args.meeting_demo else {}
    host = f"127.0.0.1:{args.port}"
    origin = f"http://{host}"
    report_projects = list(dict.fromkeys([args.project, *args.report_project]))
    codex_time = CodexTime(args.url, args.codex_usage_config, report_projects) if args.codex_usage_config else None
    workflow = None
    if args.workflow_users:
        actors = dict(zip(("manager", "staff", "qa"), args.workflow_users))
        if args.business_user is not None:
            if args.business_user <= 0 or args.business_user in actors.values():
                parser.error("--business-user must be a distinct positive OpenProject user ID")
            actors["business"] = args.business_user
        for role in ("presales", "product"):
            user = meeting_demo.get(f"{role}_user")
            if user is not None:
                if type(user) is not int or user <= 0 or user in actors.values():
                    parser.error(f"The meeting demo {role} user must be a distinct positive OpenProject user ID")
                actors[role] = user
        workflow = ProjectWorkflow(args.url, args.task_type, actors)
    schedule = ProjectSchedule(workflow) if workflow else None
    drafts = {}
    material_drafts = {}
    knowledge_drafts = {}
    lock = Lock()

    class Handler(SimpleHTTPRequestHandler):
        def reply(self, payload, status=200):
            data = json.dumps(payload, ensure_ascii=False).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if self.headers.get("Host") != host:
                self.reply({"error": "请使用本机回环地址访问。"}, 403)
                return
            requested = urlsplit(self.path)
            path = requested.path
            query = parse_qs(requested.query)
            if path in {"/", "/index.html"} and meeting_demo.get("case_only") and query.get("meetingApi") == ["1"]:
                if query.get("review") == ["project-agent-pc"]:
                    self.send_response(303)
                    self.send_header("Location", "/index.html?review=project-agent-supervisor&actor=acct-supervisor&meetingApi=1")
                    self.end_headers()
                    return
                page = (ROOT.parent / "prototype/index.html").read_bytes().replace(
                    b"</head>", b"<script>globalThis.projectAgentMeetingCaseOnly = true;</script></head>", 1,
                )
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(page)))
                self.end_headers()
                self.wfile.write(page)
                return
            if path == "/pilot/meeting-audio":
                self.meeting_audio()
            elif path == "/pilot/api/codex-reports":
                self.codex_usage_read(published=True)
            elif path == "/pilot/api/codex-usage":
                self.codex_usage_read()
            elif path == "/pilot/api/schedule":
                self.schedule_read()
            elif path == "/pilot/api/project-info":
                self.project_info(query=query)
            elif path == "/pilot/api/project-knowledge":
                self.project_knowledge_read(query)
            elif path == "/pilot/api/meeting-report-draft":
                actor = query.get("actor", [""])[0]
                drafts = meeting_demo.get("report_drafts", {})
                if not workflow or actor not in workflow.actors or actor not in drafts:
                    self.reply({"draft": None})
                else:
                    self.reply({"draft": drafts[actor]})
            elif path == "/pilot/api/meeting-tasks":
                self.meeting_tasks_read()
            elif path == "/pilot/api/workflow":
                self.project_workflow_read()
            elif path in {"/pilot/api/project-material", "/pilot/api/my-project-tasks", "/pilot/api/project-task"}:
                self.material_read(path)
            elif path == "/pilot/report-projects":
                projects = []
                for project_id in report_projects:
                    try:
                        item = openproject_api(args.url, f"/api/v3/projects/{project_id}")
                        projects.append({"id": project_id, "name": item["name"]})
                    except Exception:
                        print(f"Report project {project_id} unavailable", flush=True)
                self.reply(projects)
            elif path in {"/pilot/meeting", "/pilot/report", "/pilot/workflow", "/pilot/codex-time", "/pilot/schedule"}:
                name = path.rsplit("/", 1)[1] + ".html"
                data = (ROOT / name).read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            elif path == "/pilot/tasks":
                self.send_response(303)
                self.send_header("Location", f"{args.url.rstrip('/')}/projects/{args.project}/work_packages")
                self.end_headers()
            else:
                super().do_GET()

        def meeting_audio(self):
            source = Path(meeting_demo.get("audio_file", ""))
            if not meeting_demo.get("case_only") or not source.is_file():
                self.send_error(404)
                return
            size = source.stat().st_size
            start, end = 0, size - 1
            requested = self.headers.get("Range")
            if requested:
                match = re.fullmatch(r"bytes=(\d+)-(\d*)", requested)
                if not match or int(match[1]) >= size:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.end_headers()
                    return
                start = int(match[1])
                if match[2]:
                    end = min(end, int(match[2]))
                if start > end:
                    self.send_error(416)
                    return
            self.send_response(206 if requested else 200)
            self.send_header("Content-Type", "audio/ogg")
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(end - start + 1))
            if requested:
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.end_headers()
            with source.open("rb") as audio:
                audio.seek(start)
                remaining = end - start + 1
                while remaining:
                    chunk = audio.read(min(remaining, 65536))
                    if not chunk:
                        break
                    try:
                        self.wfile.write(chunk)
                    except (BrokenPipeError, ConnectionResetError):
                        break
                    remaining -= len(chunk)

        def do_POST(self):
            if self.headers.get("Origin") != origin or self.headers.get("Host") != host:
                self.reply({"error": "请从本地试点页面提交。"}, 403)
                return
            path = urlsplit(self.path).path
            try:
                if path == "/pilot/api/codex-confirm":
                    if not codex_time:
                        raise WorkflowError("尚未配置 Codex 试点采集。", 503)
                    with lock:
                        try:
                            receipt = codex_time.confirm(json.loads(self.read_body(24000)))
                        except ValueError as error:
                            raise WorkflowError(str(error)) from error
                    self.reply(receipt)
                elif path == "/pilot/api/schedule":
                    if not schedule:
                        raise WorkflowError("尚未配置项目管理试点。", 503)
                    with lock:
                        result = schedule.move(json.loads(self.read_body(4096)))
                    self.reply(result)
                elif path == "/pilot/api/workflow":
                    if not workflow:
                        raise WorkflowError("尚未配置项目管理试点账号。", 503)
                    with lock:
                        result = workflow.transition(json.loads(self.read_body(8192)))
                    self.reply(result)
                elif path == "/pilot/api/project-info":
                    self.project_info(body=json.loads(self.read_body(32768)))
                elif path == "/pilot/api/project-knowledge":
                    self.project_knowledge_upload()
                elif path == "/pilot/api/project-knowledge-confirm":
                    self.project_knowledge_confirm()
                elif path == "/pilot/api/meeting-project":
                    self.classify_meeting_task()
                elif path == "/pilot/api/project-material":
                    self.project_material()
                elif path == "/pilot/api/project-material-confirm":
                    self.project_material_confirm()
                elif path == "/pilot/api/draft":
                    self.draft()
                elif path == "/pilot/api/report-draft":
                    self.report_draft()
                elif path == "/pilot/api/decision":
                    self.decision()
                else:
                    self.reply({"error": "接口不存在。"}, 404)
            except WorkflowError as error:
                self.reply({"error": str(error)}, error.status)
            except HTTPError as error:
                print(f"OpenProject returned HTTP {error.code}", flush=True)
                if error.code == 409:
                    self.reply({"error": "项目任务刚被更新，请重新读取后重试。"}, 409)
                else:
                    self.reply({"error": "OpenProject 暂时无法完成写入，请重试。"}, 502)
            except (ValueError, KeyError, TypeError) as error:
                print(f"Pilot request rejected: {type(error).__name__}", flush=True)
                self.reply({"error": "请检查录音格式、草稿或行动项后重试。"}, 400)
            except Exception as error:
                print(f"Pilot request failed: {type(error).__name__}", flush=True)
                self.reply({"error": "转写、分析或任务接口暂不可用。请重试。"}, 502)

        def codex_usage_read(self, *, published=False):
            if not codex_time:
                self.reply({"error": "尚未配置 Codex 试点采集。"}, 503)
                return
            try:
                day = date.fromisoformat(parse_qs(urlsplit(self.path).query).get("date", [""])[0])
                if published:
                    self.reply({"reports": codex_time.published(day)})
                    return
                rows = codex_time.usage(day)
                tasks = {project: codex_time.tasks(project) for project in {row["project"] for row in rows}}
                self.reply({"rows": rows, "tasks": tasks})
            except ValueError:
                self.reply({"error": "请输入有效的工作日期。"}, 400)
            except Exception as error:
                print(f"Codex usage read failed: {type(error).__name__}", flush=True)
                self.reply({"error": "暂时无法读取 Codex 或 OpenProject 数据。"}, 502)

        def schedule_read(self):
            try:
                if not schedule:
                    raise WorkflowError("尚未配置项目管理试点。", 503)
                params = parse_qs(urlsplit(self.path).query)
                project = params.get("project")
                if not project:
                    raise WorkflowError("请选择一个试点项目。")
                project_id = int(project[0])
                if params.get("actor") == ["business"]:
                    workflow.require_business_project(project_id)
                self.reply(schedule.state(project_id))
            except WorkflowError as error:
                self.reply({"error": str(error)}, error.status)
            except ValueError:
                self.reply({"error": "无效的项目编号。"}, 400)
            except Exception as error:
                print(f"Schedule read failed: {type(error).__name__}", flush=True)
                self.reply({"error": "项目排期暂不可用。"}, 502)

        def project_workflow_read(self):
            try:
                if not workflow:
                    raise WorkflowError("尚未配置项目管理试点账号。", 503)
                params = parse_qs(urlsplit(self.path).query)
                project = params.get("project")
                business = params.get("actor") == ["business"]
                if project:
                    project_id = int(project[0])
                    native = workflow.require_business_project(project_id) if business else workflow.project(project_id)
                    self.reply(workflow.state(native))
                else:
                    projects = workflow.projects()
                    if business:
                        projects = [{**item, "stage": state["stage"], "has_task": "task" in state,
                                         "has_material_tasks": bool(material_tasks(workflow, item["id"])) if "task" not in state else False}
                                    for item in projects if workflow.business_owns(item["id"])
                                    for state in [workflow.state(item)]]
                    self.reply({"projects": projects})
            except WorkflowError as error:
                self.reply({"error": str(error)}, error.status)
            except ValueError:
                self.reply({"error": "无效的项目编号。"}, 400)
            except Exception as error:
                print(f"Project workflow read failed: {type(error).__name__}", flush=True)
                self.reply({"error": "OpenProject 暂不可用。"}, 502)

        def meeting_projects(self):
            if not workflow:
                return []
            return [project for project in workflow.projects() if project["id"] != args.project]

        def meeting_work_packages(self, projects):
            for project in projects:
                for row in workflow.items(f"/projects/{project['id']}/work_packages"):
                    yield project, row

        def classify_meeting_task(self):
            if not workflow:
                raise WorkflowError("尚未配置项目管理试点。", 503)
            body = json.loads(self.read_body(4096))
            actor = body.get("actor", "manager")
            manual = body.get("manual") is True
            if actor not in workflow.actors or actor not in ({"manager", "business"} if manual else {"manager"}):
                raise WorkflowError("当前身份不能执行此操作。", 403)
            ids = [] if manual else body.get("tasks", [body.get("task")])
            if not manual and (not isinstance(ids, list) or not 1 <= len(ids) <= 100
                    or any(type(task) is not int or task <= 0 for task in ids)):
                raise WorkflowError("请选择需要归类的会议任务。")
            inbox = f"/api/v3/projects/{args.project}"
            with lock:
                tasks = [workflow.api(f"/work_packages/{task}") for task in dict.fromkeys(ids)]
                if any(not (task.get("description") or {}).get("raw", "").startswith("会议试点来源 ") for task in tasks):
                    raise WorkflowError("只能归类会议来源的待办。", 409)
                projects = self.meeting_projects()
                target = body.get("project")
                if target is not None:
                    if manual or type(target) is not int or target not in {p["id"] for p in projects}:
                        raise WorkflowError("请选择现有试点项目。")
                    project = workflow.project(target)
                else:
                    name = body.get("name")
                    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 120:
                        raise WorkflowError("请填写项目名称。")
                    name = name.strip()
                    if not manual and body.get("confirm_create") is not True:
                        raise WorkflowError("请先确认新建项目。")
                    key = hashlib.sha256(name.casefold().encode()).hexdigest()[:28]
                    identifier = MEETING_PROJECT_PREFIX + key
                    matches = [item for item in projects if item["name"].casefold() == name.casefold()]
                    project = next((item for item in matches if item.get("identifier") == identifier), None)
                    if matches and (manual or len(matches) != 1 or project is None):
                        raise WorkflowError("已有同名项目，请在现有项目中选择。", 409)
                    if project is None:
                        if any(task["_links"]["project"]["href"] != inbox for task in tasks):
                            raise WorkflowError("部分待办已归类，请刷新后重试。", 409)
                        project = workflow.api("/projects", {"name": name, "identifier": identifier, "public": False})
                    workflow.ensure_members(project["id"], "business" if "business" in workflow.actors else "manager")
                destination = f"/api/v3/projects/{project['id']}"
                if any(task["_links"]["project"]["href"] not in {inbox, destination} for task in tasks):
                    raise WorkflowError("部分待办已归入其他项目，请刷新后重试。", 409)
                if tasks:
                    allowed = {f"/api/v3/users/{person['id']}" for person in self.meeting_assignees(project["id"])}
                    if any(task["_links"]["assignee"]["href"] and task["_links"]["assignee"]["href"] not in allowed for task in tasks):
                        raise WorkflowError("目标项目缺少当前负责人，请核对项目成员。", 409)
                for task in tasks:
                    if task["_links"]["project"]["href"] == destination:
                        continue
                    result = workflow.api(f"/work_packages/{task['id']}", {
                        "lockVersion": task["lockVersion"], "_links": {"project": {"href": destination}},
                    }, method="PATCH")
                    if result["_links"]["project"]["href"] != destination:
                        raise WorkflowError("部分任务尚未归入，刷新后可继续。", 409)
                self.reply({"tasks": [task["id"] for task in tasks],
                            "project": {"id": project["id"], "name": project["name"]}})

        def leader_meeting_risk(self, task):
            due = task.get("dueDate")
            status = task["_links"]["status"]["title"]
            marker = f"会议试点来源 {meeting_demo.get('sha256')}\n"
            description = (task.get("description") or {}).get("raw", "")
            today = datetime.now(ZoneInfo("Asia/Shanghai")).date().isoformat()
            return bool(meeting_demo.get("case_only") and meeting_demo.get("risk") and description.startswith(marker)
                        and due and due < today and status not in {"Closed", "已完成"})

        def meeting_tasks_read(self):
            actor = parse_qs(urlsplit(self.path).query).get("actor", [""])[0]
            user = workflow.actors.get(actor) if workflow else None
            leader_case = workflow is not None and actor == "leader" and meeting_demo.get("case_only")
            if user is None and not leader_case:
                self.reply({"error": "试点身份不可用。"}, 403)
                return
            try:
                tasks = []
                hidden_tasks = set(meeting_demo.get("hidden_task_ids", ()))
                cases = meeting_demo.get("case_tasks", {})
                meeting_record = None
                project = workflow.api(f"/projects/{args.project}")
                inbox = {"id": args.project, "name": project["name"]}
                projects = self.meeting_projects()
                for current, row in self.meeting_work_packages([inbox, *projects]):
                    if row["id"] in hidden_tasks:
                        continue
                    description = (row.get("description") or {}).get("raw", "")
                    from_knowledge = description.startswith("项目知识库待办 ")
                    if not from_knowledge and not description.startswith("会议试点来源 "):
                        continue
                    assignee = row["_links"]["assignee"]
                    _, _, minutes = description.partition("\n\n会议纪要\n")
                    summary, _, _ = minutes.partition("\n\n录音转写\n")
                    source_id = description.partition("\n")[0].removeprefix("会议试点来源 ")
                    meeting_title = meeting_demo.get("title") if source_id == meeting_demo.get("sha256") else None
                    case = cases.get(str(row["id"]), {})
                    if meeting_title:
                        meeting_record = {
                            "id": row["id"], "project": current["id"], "meeting_title": meeting_title,
                            "recorded_at": meeting_demo.get("recorded_at"),
                            "duration_seconds": meeting_demo.get("duration_seconds"),
                            "audio_url": "/pilot/meeting-audio" if meeting_demo.get("audio_file") else None,
                        }
                    if meeting_demo.get("case_only") and not case and not meeting_title and not from_knowledge:
                        continue
                    if leader_case:
                        if not self.leader_meeting_risk(row):
                            continue
                    elif actor != "manager" and assignee["href"] != f"/api/v3/users/{user}":
                        continue
                    tasks.append({
                        "id": row["id"], "title": row["subject"], "meeting_title": meeting_title,
                        "status": row["_links"]["status"]["title"],
                        "assignee": assignee.get("title"), "summary": summary,
                        "assigned_to_current": user is not None and assignee["href"] == f"/api/v3/users/{user}",
                        "due": row.get("dueDate"),
                        "risk": meeting_demo.get("risk") if meeting_title else None,
                        "project": current["id"], "project_name": current["name"],
                        "needs_project": current["id"] == args.project,
                        "project_hint": case.get("project_hint") or (meeting_demo.get("project_hint") if meeting_title else None),
                        "case_role": case.get("role"), "source": "knowledge" if from_knowledge else "meeting",
                    })
                if meeting_demo.get("case_only"):
                    names = {case["project_hint"] for case in cases.values()}
                    projects = [item for item in projects if item["name"] in names or item.get("identifier", "").startswith(MEETING_PROJECT_PREFIX)]
                assigned_projects = {task["project"] for task in tasks if not task["needs_project"]}
                visible_projects = projects if actor == "manager" else [
                    item for item in projects
                    if (meeting_demo.get("case_only") and item["id"] in assigned_projects and not leader_case)
                    or (actor == "business" and item.get("identifier", "").startswith(MEETING_PROJECT_PREFIX)
                        and workflow.business_owns(item["id"]))
                ]
                self.reply({
                    "project": inbox,
                    "projects": visible_projects,
                    "tasks": sorted(tasks, key=lambda row: row["id"], reverse=True),
                    "meeting_record": meeting_record if actor in {"manager", "presales", "business", "product", "staff"} else None,
                    "report_draft": meeting_demo.get("report_drafts", {}).get(actor),
                })
            except (HTTPError, OSError, ValueError, KeyError):
                self.reply({"error": "会议待办暂不可用。"}, 502)

        def material_read(self, path):
            if not workflow:
                self.reply({"error": "尚未配置项目管理试点。"}, 503)
                return
            try:
                params = parse_qs(urlsplit(self.path).query)
                if path == "/pilot/api/project-material":
                    self.reply(material_state(workflow, int(params.get("project", ["0"])[0])))
                    return
                actor = params.get("actor", [""])[0]
                if path == "/pilot/api/project-task":
                    project = int(params.get("project", ["0"])[0])
                    task = int(params.get("task", ["0"])[0])
                    if params.get("source") == ["knowledge"]:
                        self.knowledge_access(project, actor)
                        saved = workflow.api(f"/work_packages/{task}")
                        if (saved["_links"]["project"]["href"] != f"/api/v3/projects/{project}"
                                or not (saved.get("description") or {}).get("raw", "").startswith("项目知识库待办 ")):
                            raise WorkflowError("该待办不属于项目知识库。", 404)
                        if actor != "manager" and saved["_links"]["assignee"]["href"] != f"/api/v3/users/{workflow.actors[actor]}":
                            raise WorkflowError("该待办未分派给当前身份。", 403)
                        self.reply(task_detail(workflow, "manager", project, task))
                        return
                    meeting_project = None
                    if params.get("source") == ["meeting"]:
                        if project != args.project:
                            workflow.project(project)
                        meeting_project = project
                    if actor == "leader" and meeting_project is not None:
                        saved = workflow.api(f"/work_packages/{task}")
                        if not self.leader_meeting_risk(saved):
                            raise WorkflowError("该任务不在领导风险待办范围内。", 403)
                        detail = task_detail(workflow, "manager", project, task, meeting_project=meeting_project)
                        detail["description"] = meeting_demo["risk"]
                        self.reply(detail)
                        return
                    if params.get("view") == ["minutes"] and meeting_project is not None:
                        if actor not in {"manager", "presales", "business", "product", "staff"} or actor not in workflow.actors:
                            raise WorkflowError("会议纪要超出当前试点身份范围。", 403)
                        saved = workflow.api(f"/work_packages/{task}")
                        marker = f"会议试点来源 {meeting_demo.get('sha256')}\n"
                        if not (saved.get("description") or {}).get("raw", "").startswith(marker):
                            raise WorkflowError("会议记录不可用。", 404)
                        record = task_detail(workflow, "manager", project, task, meeting_project=meeting_project)
                        self.reply({"description": record["description"]})
                        return
                    self.reply(task_detail(workflow, actor, project, task, meeting_project=meeting_project))
                    return
                user = workflow.actors.get(actor)
                if not user:
                    raise WorkflowError("此试点角色没有项目待办。", 403)
                self.reply({"tasks": personal_tasks(workflow, user)})
            except WorkflowError as error:
                self.reply({"error": str(error)}, error.status)
            except HTTPError as error:
                if error.code == 404:
                    self.reply({"error": "任务不存在。"}, 404)
                else:
                    self.reply({"error": "项目资料暂不可用。"}, 502)
            except (ValueError, KeyError):
                self.reply({"error": "无效的项目参数。"}, 400)
            except Exception:
                self.reply({"error": "项目资料暂不可用。"}, 502)

        def knowledge_access(self, project, actor, *, upload=False):
            if not workflow or actor not in workflow.actors:
                raise WorkflowError("项目资料不可用。", 403)
            if project == args.project:
                raise WorkflowError("请先确认正式项目，再补充项目资料。", 403)
            native = workflow.project(project)
            if actor == "manager":
                return native
            user = f"/api/v3/users/{workflow.actors[actor]}"
            if upload and actor != "business":
                raise WorkflowError("该身份只可查看项目资料。", 403)
            if not any(member["_links"]["principal"]["href"] == user for member in workflow.memberships(project)):
                raise WorkflowError("项目资料超出当前身份范围。", 403)

            return native

        def project_info(self, *, query=None, body=None):
            try:
                values = body if body is not None else {key: val[0] for key, val in query.items()}
                project = int(values.get("project", 0))
                actor = values.get("actor", "")
                fields = {"customer": "客户或业务方", "goal": "项目目标", "scope": "交付范围",
                          "deadline": "项目截止日期"}
                marker = re.compile(r"\n?<!-- pilot-project-info ([^\n]*) -->\n.*?<!-- /pilot-project-info -->", re.S)
                with lock:
                    native = self.knowledge_access(project, actor, upload=body is not None)
                    raw = (native.get("description") or {}).get("raw") or ""
                    match = marker.search(raw)
                    profile = json.loads(match[1]) if match else {}
                    if body is not None:
                        name = values.get("name", "").strip()
                        profile = {key: values.get(key, "").strip() for key in fields}
                        if not name or len(name) > 255 or any(len(value) > 2000 for value in profile.values()):
                            raise WorkflowError("请输入项目名称，客户、目标和范围各限 2000 字。")
                        deadline = profile["deadline"]
                        if deadline and (not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", deadline)
                                         or date.fromisoformat(deadline).isoformat() != deadline):
                            raise WorkflowError("请输入有效的项目截止日期。")
                        metadata = json.dumps(profile, ensure_ascii=True).replace("-", r"\u002d").replace("<", r"\u003c").replace(">", r"\u003e")
                        summary = "\n\n".join(f"**{label}**\n\n{profile[key]}" for key, label in fields.items() if profile[key])
                        block = f"\n<!-- pilot-project-info {metadata} -->\n{summary}\n<!-- /pilot-project-info -->"
                        if match:
                            updated = raw[:match.start()] + block + raw[match.end():]
                        else:
                            updated = raw.rstrip() + "\n" + block
                        native = workflow.api(f"/projects/{project}", {
                            "name": name, "description": {"raw": updated}
                        }, method="PATCH")
                self.reply({"name": native["name"], **profile, "editable": actor in {"manager", "business"}})
            except WorkflowError as error:
                self.reply({"error": str(error)}, error.status)
            except (ValueError, TypeError, AttributeError):
                self.reply({"error": "请检查项目信息后重试。"}, 400)
            except HTTPError:
                self.reply({"error": "暂时无法同步项目信息，请重试。"}, 502)

        def project_knowledge_read(self, query):
            try:
                project = int(query.get("project", ["0"])[0])
                actor = query.get("actor", [""])[0]
                self.knowledge_access(project, actor)
                anchor = material_archive(workflow, project)
                rows = workflow.items(f"/work_packages/{anchor}/attachments") if anchor else []
                document = query.get("document", [""])[0]
                if document:
                    item = next((row for row in rows if row["id"] == int(document)), None)
                    if not item:
                        raise WorkflowError("该资料不属于当前项目。", 404)
                    self.reply({"name": item["fileName"], "text": read_stored_material(workflow, item)})
                    return
                self.reply({"documents": [{"id": row["id"], "name": row["fileName"]} for row in rows]})
            except WorkflowError as error:
                self.reply({"error": str(error)}, error.status)
            except (HTTPError, OSError, ValueError, KeyError):
                self.reply({"error": "暂时无法读取项目资料。"}, 502)

        def project_knowledge_upload(self):
            project = int(self.headers.get("X-Project-Id", "0"))
            actor = self.headers.get("X-Project-Actor", "")
            self.knowledge_access(project, actor, upload=True)
            content = self.read_body(MAX_MATERIAL)
            name, text = read_material(self.headers.get("X-File-Name", ""), content)
            with lock:
                anchor = material_archive(workflow, project, create=True)
                attachment = store_material(workflow, anchor, name, content)
            packages = workflow.items(f"/projects/{project}/work_packages")
            stage, suggestions = analyse_project_material(text, packages)
            draft_id = uuid4().hex if suggestions else None
            if draft_id:
                with lock:
                    for key, item in list(knowledge_drafts.items()):
                        if monotonic() - item[0] > 3600:
                            del knowledge_drafts[key]
                    knowledge_drafts[draft_id] = (monotonic(), project, anchor, attachment["id"], suggestions)
            allowed = {person["id"]: person["name"] for person in self.meeting_assignees(project)}
            assignees = [{"role": key, "name": allowed[user]} for key, user in workflow.actors.items() if user in allowed]
            self.reply({"document": {"id": attachment["id"], "name": attachment["fileName"]},
                        "stage": stage, "draft_id": draft_id, "tasks": suggestions, "assignees": assignees})

        def project_knowledge_confirm(self):
            body = json.loads(self.read_body(40000))
            project, actor = body.get("project"), body.get("actor")
            if type(project) is not int or not isinstance(actor, str):
                raise WorkflowError("项目资料参数无效。")
            self.knowledge_access(project, actor, upload=True)
            with lock:
                item = knowledge_drafts.get(body.get("draft_id"))
                if not item or monotonic() - item[0] > 3600:
                    raise WorkflowError("草稿已过期，请重新上传同一资料生成待办。", 404)
                _, original_project, anchor, attachment, suggestions = item
                if original_project != project or material_archive(workflow, project) != anchor:
                    raise WorkflowError("草稿不属于当前项目。", 403)
                allowed = {person["id"] for person in self.meeting_assignees(project)}
                selected = body.get("tasks")
                if isinstance(selected, list) and any(isinstance(task, dict) and task.get("assignee") and
                        workflow.actors.get(task["assignee"]) not in allowed for task in selected):
                    raise WorkflowError("请选择目标项目成员。")
                result = publish_tasks(workflow, project, anchor, attachment, suggestions, selected,
                                       marker_prefix="项目知识库待办")
            self.reply({"tasks": result})

        def project_material(self):
            if not workflow:
                raise WorkflowError("尚未配置项目管理试点。", 503)
            project = int(self.headers.get("X-Project-Id", "0"))
            workflow.require_business_project(project)
            payload = self.read_body(MAX_MATERIAL)
            name, content = read_material(self.headers.get("X-File-Name", ""), payload)
            with lock:
                anchor = anchor_for(workflow, project, create=True)
                attachment = store_material(workflow, anchor, name, payload)
            try:
                suggestions = suggest_tasks(content)
            except Exception as error:
                if isinstance(error, WorkflowError):
                    raise WorkflowError("资料已保存。" + str(error), error.status) from error
                raise WorkflowError("资料已保存。AI 暂不可用，请上传同一文件重试。", 502) from error
            draft_id = uuid4().hex
            with lock:
                for key, item in list(material_drafts.items()):
                    if monotonic() - item[0] > 3600:
                        del material_drafts[key]
                material_drafts[draft_id] = (monotonic(), project, anchor, attachment["id"], suggestions)
            self.reply({"draft_id": draft_id, "attachment_id": attachment["id"], "tasks": suggestions})

        def project_material_confirm(self):
            if not workflow:
                raise WorkflowError("尚未配置项目管理试点。", 503)
            body = json.loads(self.read_body(40000))
            with lock:
                item = material_drafts.get(body.get("draft_id"))
                if not item or monotonic() - item[0] > 3600:
                    raise WorkflowError("草稿已过期，请重新解析资料。", 404)
                _, project, anchor, attachment, suggestions = item
                if body.get("project") != project or anchor_for(workflow, project) != anchor:
                    raise WorkflowError("草稿不属于当前项目。", 403)
                result = publish_tasks(workflow, project, anchor, attachment, suggestions, body.get("tasks"))
            self.reply({"tasks": result})

        def read_body(self, limit):
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size <= limit:
                raise ValueError("Invalid body length")
            payload = self.rfile.read(size)
            if len(payload) != size:
                raise ValueError("Incomplete body")
            return payload

        def draft(self):
            suffix = Path(self.headers.get("X-Audio-Filename", "")).suffix.lower()
            if suffix not in AUDIO_TYPES:
                raise ValueError("Unsupported audio format")
            data = self.read_body(MAX_AUDIO)
            with TemporaryDirectory() as directory:
                audio = Path(directory) / ("meeting" + suffix)
                audio.write_bytes(data)
                transcript = transcribe(audio, args.whisper_model)
            source_id = hashlib.sha256(data).hexdigest()
            projects = self.meeting_projects()
            hint = meeting_demo.get("project_hint") if source_id == meeting_demo.get("sha256") else None
            existing = []
            if workflow:
                existing = [project for project, row in self.meeting_work_packages([{"id": args.project, "name": ""}, *projects])
                            if (row.get("description") or {}).get("raw", "").startswith(f"会议试点来源 {source_id}\n")]
            normalized = "".join((hint or transcript).split()).casefold()
            matches = [project for project in projects if "".join(project["name"].split()).casefold() in normalized]
            target = existing[0] if existing else matches[0] if len(matches) == 1 else None
            project = target["id"] if target else args.project
            project_args = SimpleNamespace(url=args.url, project=project, task_type=args.task_type, existing_task=None)
            self.create_draft(transcript, source_id, project_args, "会议", project_match=target, project_hint=hint)

        def report_draft(self):
            body = json.loads(self.read_body(16000))
            project = body["project"]
            work_date = body["date"]
            text = body["text"].strip()
            if type(project) is not int or project not in report_projects or not text or len(text) > 3000:
                raise ValueError("Invalid daily report")
            work_date = date.fromisoformat(work_date).isoformat()
            content = f"{work_date} 日报\n{text}"
            source_id = hashlib.sha256(content.encode()).hexdigest()
            project_args = SimpleNamespace(url=args.url, project=project, task_type=args.task_type, existing_task=None)
            self.create_draft(content, source_id, project_args, "日报")

        def meeting_assignees(self, project):
            if not workflow:
                return []
            return [
                {"id": row["id"], "name": row["name"]}
                for row in workflow.items(f"/projects/{project}/available_assignees")
                if row.get("_type") == "User" and row["id"] in workflow.actors.values()
            ]

        def create_draft(self, transcript, source_id, project_args, source_kind, *, project_match=None, project_hint=None):
            draft_id = uuid4().hex
            graph = build_workflow(project_args, source_id, source_kind)
            config = {"configurable": {"thread_id": draft_id}}
            review = graph.invoke({"transcript": transcript}, config)["__interrupt__"][0].value
            with lock:
                for key, (created, _, _, _, _) in list(drafts.items()):
                    if monotonic() - created > 3600:
                        del drafts[key]
                drafts[draft_id] = (monotonic(), graph, config, None, project_args.project)
            if source_kind == "会议":
                assignees = self.meeting_assignees(project_args.project)
                review = {**review, "assignees": assignees, "project_match": project_match or None, "project_hint": project_hint}
                if source_id == meeting_demo.get("sha256"):
                    candidate = meeting_demo.get("assignee")
                    review.update(
                        summary=meeting_demo["summary"], new_action=meeting_demo["action"],
                        existing_task_id=None,
                        suggested_assignee=candidate if any(person["id"] == candidate for person in assignees) else None,
                        demo_suggestion=True,
                    )
            self.reply({**review, "draft_id": draft_id})

        def decision(self):
            body = json.loads(self.read_body(32000))
            with lock:
                created, graph, config, receipt, project = drafts[body["draft_id"]]
                if monotonic() - created > 3600:
                    raise ValueError("Draft expired")
                if receipt is None:
                    snapshot = graph.get_state(config)
                    if body["approved"] is True:
                        task = body["existing_task_id"]
                        action = body["action"]
                        allowed = snapshot.values["candidates"]
                        if (task is not None and (type(task) is not int or task not in {item["id"] for item in allowed})
                                or not isinstance(action, str) or len(action.strip()) > 255
                                or (task is None and not action.strip())):
                            raise ValueError("Invalid task selection")
                        assignee = body.get("assignee")
                        if assignee is not None and (
                            "ai_generated" not in snapshot.values or not action.strip() or type(assignee) is not int
                            or assignee not in {person["id"] for person in self.meeting_assignees(project)}
                        ):
                            raise WorkflowError("请选择该项目可分派的员工。")
                        decision = {"existing_task_id": task, "action": action, "assignee": assignee}
                        if "summary" in body and snapshot.values.get("summary"):
                            summary = body["summary"]
                            if not isinstance(summary, str) or not 1 <= len(summary.strip()) <= 3000:
                                raise WorkflowError("请填写 1 到 3000 字的会议纪要。")
                            decision["summary"] = summary.strip()
                    else:
                        decision = False
                    # If the API failed after approval, resume the failed write node.
                    pending = any(task.interrupts for task in snapshot.tasks)
                    if not pending and not decision:
                        self.reply({"error": "写入已开始，请继续重试并核对回执。"}, 409)
                        return
                    state = graph.invoke(Command(resume=decision) if pending else None, config)
                    receipt = state["result"]
                    if receipt["status"] == "written":
                        receipt["project_review"] = bool(receipt.get("new_task_id") and project == args.project)
                        receipt["project_id"] = project
                        receipt["project_url"] = f"{args.url.rstrip('/')}/projects/{project}/work_packages"
                        for key in ("existing_task_id", "new_task_id"):
                            if key in receipt:
                                receipt[key.replace("_id", "_url")] = f"{args.url.rstrip('/')}/work_packages/{receipt[key]}"
                    drafts[body["draft_id"]] = (created, graph, config, receipt, project)
            self.reply(receipt)

    handler = partial(Handler, directory=str(ROOT.parent / "prototype"))
    print(f"Meeting pilot: {origin}/index.html?review=project-agent-mobile&meetingApi=1", flush=True)
    ThreadingHTTPServer(("127.0.0.1", args.port), handler).serve_forever()


if __name__ == "__main__":
    main()
