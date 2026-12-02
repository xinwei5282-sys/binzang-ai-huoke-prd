"""Schedule dates and a preserved initial plan for pilot work packages."""

from datetime import date

from meeting_to_tasks import include_closed
from project_materials import is_material_task
from project_workflow import MARKERS, WorkflowError

BASELINE_MARKER = "AI获客 原定排期 "


class ProjectSchedule:
    def __init__(self, workflow):
        self.workflow = workflow

    def baseline(self, task_id):
        for activity in self.workflow.items(f"/work_packages/{task_id}/activities"):
            body = (activity.get("comment") or {}).get("raw", "")
            if body.startswith(BASELINE_MARKER):
                values = body.removeprefix(BASELINE_MARKER).split()
                if len(values) == 2:
                    return {"start": values[0], "end": values[1]}
        return None

    def snapshot(self, task_id, start, end):
        self.workflow.api(f"/work_packages/{task_id}/activities?notify=false", {
            "comment": {"raw": f"{BASELINE_MARKER}{start} {end}"},
        })

    def project_tasks(self, project_id):
        items = self.workflow.items(include_closed(f"/projects/{project_id}/work_packages"))
        return [item for item in items if is_material_task(item) or
                (item.get("description") or {}).get("raw", "").split("\n", 1)[0] in MARKERS.values()]

    def editable(self, item):
        return not self.workflow.matches(item, "closed") and (item.get("scheduleManually", True) or is_material_task(item))

    def state(self, project_id):
        project = self.workflow.project(project_id)
        tasks = []
        for item in self.project_tasks(project_id):
            tasks.append({
                "id": item["id"], "name": item["subject"], "version": item["lockVersion"],
                "start": item.get("startDate"), "end": item.get("dueDate"),
                "baseline": self.baseline(item["id"]),
                "editable": self.editable(item),
                "assignee": item["_links"]["assignee"].get("title"),
            })
        return {"project": self.workflow.project_info(project), "tasks": tasks}

    def move(self, body):
        actor = body.get("actor")
        project_id = body.get("project")
        if actor == "business":
            project = self.workflow.require_business_project(project_id)
        elif actor == "manager":
            project = self.workflow.project(project_id)
        else:
            raise WorkflowError("只有主管和项目创建商务可改期。", 403)
        task_id = body.get("task")
        version = body.get("version")
        if type(task_id) is not int or type(version) is not int:
            raise WorkflowError("无效的任务编号或版本。")
        try:
            start = date.fromisoformat(body.get("start")).isoformat()
            end = date.fromisoformat(body.get("end")).isoformat()
        except (TypeError, ValueError) as error:
            raise WorkflowError("请填写有效的开始和结束日期。") from error
        if start > end:
            raise WorkflowError("结束日期须在开始日期当天或之后。")
        item = next((row for row in self.project_tasks(project["id"]) if row["id"] == task_id), None)
        if not item:
            raise WorkflowError("任务不属于当前试点项目。", 403)
        if not self.editable(item):
            raise WorkflowError("当前任务的排期不可手工修改。", 409)

        previous = (item.get("startDate"), item.get("dueDate"))
        current = (start, end)
        original = self.baseline(task_id)
        if previous == current:
            if not original:
                self.snapshot(task_id, start, end)
            return self.state(project["id"])
        if item["lockVersion"] != version:
            raise WorkflowError("此任务排期刚被修改，请刷新后重试。", 409)

        if not original and all(previous):
            self.snapshot(task_id, *previous)
            original = True
            item = self.workflow.api(f"/work_packages/{task_id}")
            if (item.get("startDate"), item.get("dueDate")) != previous:
                raise WorkflowError("此任务排期刚被修改，请刷新后重试。", 409)
        changes = {"lockVersion": item["lockVersion"], "startDate": start, "dueDate": end}
        if is_material_task(item) and not item.get("scheduleManually", True):
            changes["scheduleManually"] = True
        updated = self.workflow.api(f"/work_packages/{task_id}?notify=false", changes, method="PATCH")
        if not original:
            self.snapshot(task_id, updated["startDate"], updated["dueDate"])
        return self.state(project["id"])
