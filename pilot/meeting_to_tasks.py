"""Local meeting-to-task pilot. Run against a dedicated OpenProject test project."""

import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
from typing import TypedDict
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt

from meeting_ai import generate_minutes
from model_providers import extract_action, transcribe


class Meeting(TypedDict, total=False):
    transcript: str
    evidence: str
    summary: str
    ai_generated: bool
    action: str
    assignee: int | None
    confirmed: bool
    existing_task_id: int | None
    candidates: list[dict]
    result: dict


def openproject_api(url, path, body=None, *, method=None):
    token = os.environ["OPENPROJECT_API_TOKEN"]
    authorization = base64.b64encode(f"apikey:{token}".encode()).decode()
    request = Request(
        url.rstrip("/") + path,
        data=json.dumps(body, ensure_ascii=False).encode() if body is not None else None,
        method=method,
        headers={"Authorization": f"Basic {authorization}", "Content-Type": "application/json"},
    )
    with urlopen(request, timeout=30) as response:
        return json.load(response)


def openproject_items(url, path):
    def api(path):
        return openproject_api(url, path)

    page = api(path)
    while True:
        yield from page["_embedded"]["elements"]
        next_page = page.get("_links", {}).get("nextByOffset", {}).get("href")
        if not next_page:
            break
        if not next_page.startswith("/api/v3/"):
            raise ValueError("Unexpected OpenProject pagination link")
        page = api(next_page)


def include_closed(path):
    return path + "?" + urlencode({"filters": json.dumps([{"status": {"operator": "*", "values": []}}])})


def build_workflow(args, source_id, source_kind="会议"):
    def api(path, body=None):
        return openproject_api(args.url, path, body)

    def items(path):
        return openproject_items(args.url, path)

    project_path = f"/api/v3/projects/{args.project}"
    marker = f"{source_kind}试点来源 {source_id}"
    collection_path = f"{project_path}/work_packages"

    def extract(state: Meeting):
        transcript = state["transcript"]
        candidates = [{"id": item["id"], "subject": item["subject"]} for item in items(collection_path)]
        ids = {task["id"] for task in candidates}
        if args.existing_task is not None and args.existing_task not in ids:
            raise ValueError("已有任务不属于所选项目")
        suggestion = (generate_minutes(transcript, candidates) if source_kind == "会议"
                      else extract_action(transcript, candidates, source_kind))
        existing = args.existing_task or suggestion["existing_task_id"]
        return {"evidence": transcript, "action": suggestion["action"],
                "existing_task_id": existing, "candidates": candidates,
                "summary": suggestion.get("summary", ""), "ai_generated": suggestion.get("ai_generated", False)}

    def review(state: Meeting):
        decision = interrupt({
            "existing_task_id": state["existing_task_id"],
            "tasks": state["candidates"],
            "evidence": state["evidence"],
            "new_action": state["action"],
            "summary": state["summary"],
            "ai_generated": state["ai_generated"],
        })
        if not decision:
            return {"confirmed": False}
        if decision is True:
            return {"confirmed": True}
        task_id = decision["existing_task_id"]
        if task_id is not None and task_id not in {task["id"] for task in state["candidates"]}:
            raise ValueError("关联任务不属于当前项目")
        action = decision["action"].strip()
        if not task_id and not action:
            raise ValueError("至少选择一个关联任务或填写新增行动")
        if len(action) > 255:
            raise ValueError("行动项不能超过 255 字")
        return {"confirmed": True, "existing_task_id": task_id, "action": action,
                "summary": decision.get("summary", state["summary"]), "assignee": decision.get("assignee")}


    def write(state: Meeting):
        if not state["confirmed"]:
            return {"result": {"status": "declined"}}

        existing_task_id = state["existing_task_id"]
        evidence = f"{marker}\n\n{state['evidence']}"
        if source_kind == "会议" and state["summary"]:
            evidence = f"{marker}\n\n会议纪要\n{state['summary']}\n\n录音转写\n{state['evidence']}"
        result = {"status": "written"}
        if existing_task_id is not None:
            task_path = f"/api/v3/work_packages/{existing_task_id}"
            if api(task_path)["_links"]["project"]["href"] != project_path:
                raise ValueError("关联任务已移出当前项目")
            activities = f"{task_path}/activities"
            comment = next(
                (row for row in items(activities) if marker in (row.get("comment") or {}).get("raw", "")), None
            )
            if comment is None:
                comment = api(f"{activities}?notify=false", {"comment": {"raw": evidence}})
            result.update(existing_task_id=existing_task_id, activity_id=comment["id"])

        if state["action"]:
            task = next(
                (row for row in items(include_closed(collection_path)) if marker in (row.get("description") or {}).get("raw", "")), None
            )
            if task is None:
                links = {"type": {"href": f"/api/v3/types/{args.task_type}"}}
                if state.get("assignee") is not None:
                    links["assignee"] = {"href": f"/api/v3/users/{state['assignee']}"}
                task = api(collection_path, {
                    "subject": state["action"],
                    "description": {"raw": evidence},
                    "_links": links,
                })
            result["new_task_id"] = task["id"]
            result["assignee"] = task.get("_links", {}).get("assignee", {}).get("title")
        return {"result": result}


    graph = StateGraph(Meeting)
    graph.add_node("extract", extract)
    graph.add_node("review", review)
    graph.add_node("write", write)
    graph.add_edge(START, "extract")
    graph.add_edge("extract", "review")
    graph.add_edge("review", "write")
    graph.add_edge("write", END)
    return graph.compile(checkpointer=InMemorySaver())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("audio", type=Path)
    parser.add_argument("--whisper-model", type=Path)
    parser.add_argument("--url", required=True)
    parser.add_argument("--project", required=True, type=int)
    parser.add_argument("--existing-task", type=int)
    parser.add_argument("--task-type", required=True, type=int)
    args = parser.parse_args()
    source_id = hashlib.sha256(args.audio.read_bytes()).hexdigest()
    graph = build_workflow(args, source_id)
    config = {"configurable": {"thread_id": source_id}}
    draft = graph.invoke({"transcript": transcribe(args.audio, args.whisper_model)}, config)
    print(json.dumps(draft["__interrupt__"][0].value, ensure_ascii=False, indent=2))
    result = graph.invoke(Command(resume=input("确认写入测试项目？[y/N] ").strip().lower() == "y"), config)
    print(json.dumps(result["result"], ensure_ascii=False))


if __name__ == "__main__":
    main()
