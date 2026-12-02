"""Project lifecycle backed by native OpenProject work packages."""

from hashlib import sha256
import json
import re
from urllib.error import HTTPError
from urllib.parse import urlencode

from meeting_to_tasks import include_closed, openproject_api, openproject_items

PREFIX = "aihuoke-cycle-"
MARKERS = {"task": "AI获客试点 · 开发任务", "blocker": "AI获客试点 · 卡点",
           "handoff": "AI获客试点 · 测试交接"}
STAGES = {"new": "New", "active": "In progress", "blocked": "On hold",
          "closed": "Closed"}
ACTORS = {"create": {"manager", "business"}, "assign": {"manager", "business"}, "block": {"staff"},
          "resolve": {"manager", "business"}, "accept": {"qa"}}
MEMBER_ROLES = {"manager": 5, "staff": 3, "qa": 3, "business": 4, "presales": 3, "product": 3}


class WorkflowError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def link(collection, resource_id):
    return {"href": f"/api/v3/{collection}/{resource_id}"}


def text(value, limit):
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > limit:
        raise WorkflowError(f"请填写 1 至 {limit} 字。")
    return value.strip()


class ProjectWorkflow:
    def __init__(self, url, task_type, actors):
        self.url = url.rstrip("/")
        self.task_type = task_type
        self.actors = actors
        self._status_ids = None

    def api(self, path, body=None, *, method=None):
        return openproject_api(self.url, "/api/v3" + path, body, method=method)

    def items(self, path):
        return list(openproject_items(self.url, "/api/v3" + path))

    def status(self, name):
        if self._status_ids is None:
            self._status_ids = {item["name"]: item["id"] for item in self.items("/statuses")}
        return self._status_ids[STAGES[name]]

    def matches(self, package, name):
        return package["_links"]["status"]["href"] == link("statuses", self.status(name))["href"]

    def projects(self):
        return [self.project_info(item) for item in self.items("/projects")
                if item["identifier"].startswith(PREFIX)]

    def project_info(self, project):
        return {"id": project["id"], "name": project["name"], "identifier": project["identifier"],
                "url": f"{self.url}/projects/{project['id']}/work_packages"}

    def project(self, project_id):
        if type(project_id) is not int or project_id <= 0:
            raise WorkflowError("请选择一个试点项目。")
        try:
            project = self.api(f"/projects/{project_id}")
        except HTTPError as error:
            if error.code == 404:
                raise WorkflowError("试点项目不存在。", 404) from error
            raise
        if not project["identifier"].startswith(PREFIX):
            raise WorkflowError("该项目不在主流程试点范围内。", 403)
        return project

    def packages(self, project_id):
        found = {}
        for item in self.items(include_closed(f"/projects/{project_id}/work_packages")):
            description = (item.get("description") or {}).get("raw", "")
            for key, marker in MARKERS.items():
                if description.split("\n", 1)[0] == marker:
                    if key in found:
                        raise WorkflowError("项目存在重复的试点工作包，请在 OpenProject 核对。", 409)
                    found[key] = item
        return found

    def state(self, project, packages=None):
        packages = self.packages(project["id"]) if packages is None else packages
        task, blocker, handoff = [packages.get(key) for key in ("task", "blocker", "handoff")]
        if handoff and (self.matches(handoff, "active") or self.matches(handoff, "closed")):
            stage = "accepted"
        elif handoff and task and blocker and self.matches(blocker, "closed") and self.matches(task, "closed"):
            stage = "handoff"
        elif blocker:
            stage = "blocked"
        elif task and task["_links"]["assignee"]["href"]:
            stage = "assigned"
        else:
            stage = "created"
        result = {"project": self.project_info(project), "stage": stage}
        for key, item in packages.items():
            result[key] = {"id": item["id"], "title": item["subject"],
                           "assignee": item["_links"]["assignee"].get("title"),
                           "status": item["_links"]["status"].get("title"),
                           "url": f"{self.url}/work_packages/{item['id']}"}
        return result

    def memberships(self, project_id):
        query = urlencode({"filters": json.dumps([{"project": {"operator": "=", "values": [str(project_id)]}}])})
        return self.items("/memberships?" + query)

    def business_owns(self, project_id):
        business = self.actors.get("business")
        return business is not None and any(
            member["_links"]["principal"]["href"] == link("users", business)["href"]
            and link("roles", MEMBER_ROLES["business"])["href"] in {role["href"] for role in member["_links"]["roles"]}
            for member in self.memberships(project_id)
        )

    def require_business_project(self, project_id):
        project = self.project(project_id)
        if not self.business_owns(project_id):
            raise WorkflowError("商务只能管理自己创建的项目。", 403)
        return project

    def ensure_members(self, project_id, creator):
        current = {item["_links"]["principal"]["href"]: item for item in self.memberships(project_id)}
        for actor, user in self.actors.items():
            if actor == "business" and creator != actor:
                continue
            principal = link("users", user)
            roles = [link("roles", MEMBER_ROLES[actor])]
            if actor == "business":
                roles.append(link("roles", MEMBER_ROLES["staff"]))
            membership = current.get(principal["href"])
            if membership is None:
                self.api("/memberships", {"_links": {"project": link("projects", project_id),
                                                     "principal": principal, "roles": roles}})
            elif actor == "business":
                assigned = {role["href"] for role in membership["_links"]["roles"]}
                additions = [role for role in roles if role["href"] not in assigned]
                if additions:
                    roles = [{"href": href} for href in sorted(assigned)] + additions
                    self.api(f"/memberships/{membership['id']}", {"_links": {"roles": roles}}, method="PATCH")

    def add_package(self, project_id, kind, title, note="", *, assignee=None, parent=None):
        links = {"type": link("types", self.task_type), "project": link("projects", project_id)}
        if assignee:
            links["assignee"] = link("users", assignee)
        if parent:
            links["parent"] = link("work_packages", parent)
        return self.api("/work_packages?notify=false", {
            "subject": title, "description": {"raw": f"{MARKERS[kind]}\n\n{note}"}, "_links": links,
        })

    def patch(self, item, *, status=None, assignee=None, description=None):
        links = {}
        body = {"lockVersion": item["lockVersion"], "_links": links}
        if status is not None:
            links["status"] = link("statuses", self.status(status))
        if assignee is not None:
            links["assignee"] = link("users", assignee)
        if description is not None:
            body["description"] = {"raw": description}
        return self.api(f"/work_packages/{item['id']}?notify=false", body, method="PATCH")

    def create(self, body):
        key = body.get("key")
        if not isinstance(key, str) or not re.fullmatch(r"[a-f0-9]{32}", key):
            raise WorkflowError("项目创建请求无效。")
        actor = body["actor"]
        if actor == "business":
            key = sha256(f"business:{self.actors[actor]}:{key}".encode()).hexdigest()[:32]
        task_title = body.get("task", "")
        if actor == "business" and isinstance(task_title, str) and not task_title.strip():
            task_title = ""
        else:
            task_title = text(task_title, 200)
        identifier = PREFIX + key
        try:
            project = self.api(f"/projects/{identifier}")
        except HTTPError as error:
            if error.code != 404:
                raise
            project = self.api("/projects", {"name": text(body.get("name"), 120),
                                             "identifier": identifier, "public": False})
        project_id = project["id"]
        self.ensure_members(project_id, body["actor"])
        if task_title and "task" not in self.packages(project_id):
            self.add_package(project_id, "task", task_title)
        return self.state(project)

    def transition(self, body):
        action = body.get("action")
        if action not in ACTORS:
            raise WorkflowError("试点动作不存在。", 404)
        actor = body.get("actor")
        if not isinstance(actor, str) or actor not in ACTORS[action] or actor not in self.actors:
            raise WorkflowError("请切换到这个动作的对应试点角色。", 403)
        if action == "create":
            return self.create(body)

        project_id = body.get("project")
        project = self.require_business_project(project_id) if actor == "business" else self.project(project_id)
        packages = self.packages(project["id"])
        task, blocker, handoff = [packages.get(key) for key in ("task", "blocker", "handoff")]
        stage = self.state(project, packages)["stage"]
        if action == "assign" and stage == "created" and task:
            self.patch(task, status="active", assignee=self.actors["staff"])
        elif action == "block" and stage in {"assigned", "blocked"}:
            if not blocker:
                note = text(body.get("note"), 1500)
                blocker = self.add_package(project["id"], "blocker", "联调卡点", note,
                                           assignee=self.actors["manager"], parent=task["id"])
                task = self.api(f"/work_packages/{task['id']}")
            if not handoff and not self.matches(task, "blocked"):
                self.patch(task, status="blocked")
        elif action == "resolve" and stage == "blocked" and blocker:
            if not handoff:
                note = text(body.get("note"), 1500)
                handoff = self.add_package(project["id"], "handoff", "测试接手", note,
                                           assignee=self.actors["qa"], parent=task["id"])
            if not self.matches(blocker, "closed"):
                resolution = handoff["description"]["raw"].split("\n\n", 1)[-1]
                description = blocker["description"]["raw"] + "\n\n处理结果\n" + resolution
                self.patch(blocker, status="closed", description=description)
            task = self.api(f"/work_packages/{task['id']}")
            if not self.matches(task, "closed"):
                self.patch(task, status="closed")
        elif action == "accept" and stage == "handoff":
            self.patch(handoff, status="active")
        elif ((action == "assign" and stage in {"assigned", "blocked", "handoff", "accepted"})
              or (action in {"block", "resolve"} and stage in {"handoff", "accepted"})
              or (action == "accept" and stage == "accepted")):
            pass
        else:
            raise WorkflowError("需要先完成当前阶段。", 409)
        return self.state(project)
