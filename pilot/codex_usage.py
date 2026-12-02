"""Summarize authorized local Codex turns by employee, project, and workday."""

from collections import defaultdict
from datetime import date, datetime, time, timedelta
from hashlib import sha256
import json
from pathlib import Path
import re
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

from meeting_to_tasks import openproject_api, openproject_items

ZONE = ZoneInfo("Asia/Shanghai")
MARKER = "AI获客 Codex 日报"
MAX_SOURCES = 12


def day_bounds(day):
    return (datetime.combine(day, time.min, ZONE).timestamp(),
            datetime.combine(day + timedelta(days=1), time.min, ZONE).timestamp())


def project_for(cwd, mapping):
    if not isinstance(cwd, str) or not cwd.startswith("/"):
        return None
    path = Path(cwd).resolve()
    for root, project in mapping:
        if path.is_relative_to(root):
            return project
    return None


def event_time(value):
    if isinstance(value, (float, int)) and not isinstance(value, bool):
        return float(value)
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()
        except ValueError:
            pass
    return None


def records_for_file(path, employees, mapping, start, end):
    with path.open(encoding="utf-8") as file:
        head = json.loads(file.readline())
        meta = head.get("payload", {})
        if head.get("type") != "session_meta" or meta.get("creator_user_id") not in employees:
            return
        source = meta.get("source")
        if isinstance(source, dict) and "subagent" in source:
            return
        if isinstance(source, str) and source.lower().startswith("subagent"):
            return
        session = meta.get("id") or meta.get("session_id")
        if not session:
            return
        employee = employees[meta["creator_user_id"]]
        default_project = project_for(meta.get("cwd"), mapping)
        current = None
        contexts = {}
        previous_tokens = 0
        previous_cached = 0
        for line in file:
            try:
                row = json.loads(line)
            except ValueError:
                continue
            data = row.get("payload")
            if not isinstance(data, dict):
                continue
            kind = data.get("type")
            if row.get("type") == "turn_context":
                turn_id = data.get("turn_id")
                project = project_for(data["cwd"], mapping) if "cwd" in data else default_project
                contexts[turn_id] = (project, data.get("model"))
            elif kind == "task_started":
                identity = data.get("turn_id")
                if identity and data.get("root_turn_id") in (None, identity):
                    current = {"turn": identity, "start": event_time(row.get("timestamp")) or event_time(data.get("started_at")),
                               "tokens": 0, "cached_tokens": 0, "has_tokens": False, "has_cached": False}
                else:
                    current = None
            elif kind == "token_count":
                info = data.get("info") or {}
                totals = info.get("total_token_usage") or {}
                usage = totals.get("total_tokens")
                if isinstance(usage, int) and usage >= 0:
                    if current is not None and usage >= previous_tokens:
                        current["tokens"] += usage - previous_tokens
                        current["has_tokens"] = True
                    previous_tokens = usage
                cached = totals.get("cached_input_tokens")
                if isinstance(cached, int) and cached >= 0:
                    if current is not None and cached >= previous_cached:
                        current["cached_tokens"] += cached - previous_cached
                        current["has_cached"] = True
                    previous_cached = cached
            elif kind == "task_complete" and current and data.get("turn_id") == current["turn"]:
                turn = current
                current = None
                if data.get("root_turn_id") not in (None, turn["turn"]):
                    continue
                project, model = contexts.get(turn["turn"], (default_project, None))
                started = turn["start"] or event_time(data.get("started_at"))
                duration = data.get("duration_ms")
                finished = (started + duration / 1000 if started and isinstance(duration, (int, float)) and duration >= 0
                            else event_time(data.get("completed_at")) or event_time(row.get("timestamp")))
                if not project or not started or not finished or not started < end or not finished > start or finished <= started:
                    continue
                final = data.get("last_agent_message")
                excerpt = "" if data.get("error") or not isinstance(final, str) else final.strip()[:360]
                yield {"employee": employee, "project": project, "session": session, "turn": turn["turn"],
                       "start": started, "end": finished, "tokens": turn["tokens"] if turn["has_tokens"] else None,
                       "cached_tokens": turn["cached_tokens"] if turn["has_cached"] else None,
                       "model": model, "excerpt": excerpt}


def collect(session_root, employees, mappings, day):
    start, end = day_bounds(day)
    mapping = sorted(((Path(row["root"]).resolve(), row["project"]) for row in mappings),
                     key=lambda item: len(item[0].parts), reverse=True)
    found = {}
    for path in sorted(session_root.glob("*/*/*/*.jsonl")):
        try:
            if path.is_symlink() or path.stat().st_mtime < start:
                continue
            for row in records_for_file(path, employees, mapping, start, end):
                key = (row["employee"], row["turn"])
                found.setdefault(key, row)
        except (OSError, ValueError, TypeError):
            continue
    return list(found.values())


def aggregate(records, day):
    start, end = day_bounds(day)
    groups = defaultdict(list)
    for row in records:
        if row["start"] < end and row["end"] > start:
            groups[row["employee"], row["project"]].append(row)
    result = []
    for (employee, project), rows in sorted(groups.items()):
        rows.sort(key=lambda row: (row["start"], row["turn"]))
        seconds = 0.0
        previous_end = start
        for row in rows:
            left, right = max(start, row["start"]), min(end, row["end"])
            seconds += max(0, right - max(left, previous_end))
            previous_end = max(previous_end, right)
        def tokens_for(key):
            values = [row[key] for row in rows if start < row["end"] <= end and row.get(key) is not None]
            return sum(values) if values else None
        sources = [{key: row[key] for key in ("session", "turn", "model", "excerpt")}
                   for row in rows[-MAX_SOURCES:]]
        excerpts = list(dict.fromkeys(
            f"- {source['excerpt']}" for source in sources if source["excerpt"]
        ))
        notes = "\n".join(excerpts) if excerpts else "当天有 Codex 运行记录，请补充实际工作进展。"
        result.append({"employee": employee, "project": project, "date": day.isoformat(),
                       "seconds": round(seconds, 1), "tokens": tokens_for("tokens"),
                       "cached_tokens": tokens_for("cached_tokens"),
                       "turn_count": len(rows), "session_count": len({row["session"] for row in rows}),
                       "sources": sources, "notes": notes[:3500],
                       "digest": sha256(json.dumps(rows, ensure_ascii=False, sort_keys=True).encode()).hexdigest()})
    return result


def api_filters(**fields):
    return "?" + urlencode({"filters": json.dumps(
        [{key: {"operator": "=", "values": [str(value)]}} for key, value in fields.items()]
    )})


class CodexTime:
    def __init__(self, url, config, report_projects):
        data = json.loads(config.read_text(encoding="utf-8"))
        self.url = url.rstrip("/")
        self.root = Path(data["sessions"]).expanduser().resolve()
        self.employees = data["employees"]
        self.mapping = data["projects"]
        if (not self.root.is_dir() or not self.employees or not self.mapping
                or any(type(user) is not int or user < 1 for user in self.employees.values()) or any(
            type(row["project"]) is not int or row["project"] not in report_projects or not Path(row["root"]).is_absolute()
            for row in self.mapping
        )):
            raise ValueError("Codex usage configuration requires local sessions and explicit authorized project roots")

    def api(self, path, body=None):
        return openproject_api(self.url, "/api/v3" + path, body)

    def items(self, path):
        return list(openproject_items(self.url, "/api/v3" + path))

    def time_entries(self, day, employee, project):
        filtering = api_filters(user_id=employee, project_id=project)
        prefix = f"{MARKER} {day}/{employee}/{project}/"
        return [entry for entry in self.items("/time_entries" + filtering)
                if entry.get("spentOn") == day and (entry.get("comment") or {}).get("raw", "").startswith(prefix)]

    def usage(self, day):
        rows = aggregate(collect(self.root, self.employees, self.mapping, day), day)
        for row in rows:
            user = self.api(f"/users/{row['employee']}")
            project = self.api(f"/projects/{row['project']}")
            entries = self.time_entries(day.isoformat(), row["employee"], row["project"])
            row.update(employee_name=user["name"], project_name=project["name"],
                       confirmed_hours=entries[0]["hours"] if entries else None)
        return rows

    def tasks(self, project):
        return [{"id": item["id"], "subject": item["subject"]}
                for item in self.items(f"/projects/{project}/work_packages")]

    def report_activity(self, task, marker):
        return next((item for item in self.items(f"/work_packages/{task}/activities")
                     if (item.get("comment") or {}).get("raw", "").partition("\n")[0] == marker), None)

    def published(self, day):
        reports = []
        for employee in sorted(set(self.employees.values())):
            for project in sorted({item["project"] for item in self.mapping}):
                for entry in self.time_entries(day.isoformat(), employee, project):
                    entity = entry["_links"]["entity"]
                    match = re.fullmatch(r"/api/v3/work_packages/(\d+)", entity.get("href") or "")
                    if not match:
                        continue
                    marker = entry["comment"]["raw"]
                    activity = self.report_activity(int(match[1]), marker)
                    if not activity:
                        continue
                    links = entry["_links"]
                    reports.append({
                        "date": entry["spentOn"], "employee_name": links["user"]["title"],
                        "project_name": links["project"]["title"], "task_name": entity["title"],
                        "confirmed_hours": entry["hours"],
                        "body": activity["comment"]["raw"].partition("\n\n")[2],
                    })
        return reports

    def confirm(self, body):
        day = date.fromisoformat(body["date"])
        employee, project, task = (body[key] for key in ("employee", "project", "task"))
        minutes = body["minutes"]
        notes = body["notes"]
        if (type(minutes) is not int or not 1 <= minutes <= 1440
                or any(type(value) is not int or value < 1 for value in (employee, project, task))
                or not isinstance(notes, str) or not 1 <= len(notes.strip()) <= 3500):
            raise ValueError("请核对日报正文、任务和实际投入分钟数。")
        notes = notes.strip()
        row = next((item for item in self.usage(day) if (item["employee"], item["project"]) == (employee, project)), None)
        if row is None or row["digest"] != body["digest"]:
            raise ValueError("Codex 记录已变化，请重新采集并确认。")
        task_data = self.api(f"/work_packages/{task}")
        if task_data["_links"]["project"]["href"] != f"/api/v3/projects/{project}":
            raise ValueError("关联任务不属于所选项目。")

        prefix = f"{MARKER} {day.isoformat()}/{employee}/{project}/"
        commit = sha256(json.dumps([row["digest"], task, minutes, notes], ensure_ascii=False).encode()).hexdigest()
        marker = prefix + commit
        entries = self.time_entries(day.isoformat(), employee, project)
        if entries:
            if len(entries) != 1 or entries[0]["comment"]["raw"] != marker:
                raise ValueError("该员工和项目已有当天确认的工时。")
            entry = entries[0]
        else:
            entry = self.api("/time_entries", {
                "hours": f"PT{minutes}M", "spentOn": day.isoformat(), "comment": {"raw": marker},
                "_links": {"entity": {"href": f"/api/v3/work_packages/{task}"},
                           "user": {"href": f"/api/v3/users/{employee}"}},
            })
        path = f"/work_packages/{task}/activities"
        activity = self.report_activity(task, marker)
        if activity is None:
            sources = "\n".join(f"- 会话 {item['session']} · 轮次 {item['turn']}" for item in row["sources"])
            tokens = row["tokens"] if row["tokens"] is not None else "未记录"
            content = (f"{marker}\n\n{day.isoformat()} 日报\n\n{notes}\n\n"
                       f"员工确认投入 {minutes} 分钟。Codex 运行 {row['seconds']} 秒"
                       f"，{row['turn_count']} 轮，Token {tokens}。\n\n记录来源\n{sources}")
            activity = self.api(path + "?notify=false", {"comment": {"raw": content}})
        return {"time_entry_id": entry["id"], "activity_id": activity["id"], "confirmed_hours": entry["hours"],
                "body": activity["comment"]["raw"].partition("\n\n")[2],
                "task_name": task_data["subject"]}
