import assert from 'node:assert/strict';
import test from 'node:test';
import '../assets/project-agent-pilot.js';

const { seed, apply, forActor, roles, caseTasks } = globalThis.projectAgentPilot;
const { employee, tester, supervisor, outsider } = roles;
const today = '2026-11-27';
const time = '2026-11-27T10:00:00+08:00';
const run = (state, actor, type, values = {}) => apply(state, { actor, type, at: time, ...values });

test('a blocker is shared, deduplicated, reviewed, and followed by a QA handoff', () => {
  const base = seed(today);
  const values = { task: 'integration', note: '缺少测试账号', owner: supervisor, due: today };
  const opened = run(base, employee, 'report-blocker', values);
  assert.equal(opened.blockers.length, 1);
  assert.equal(run(opened, employee, 'report-blocker', values).blockers.length, 1);
  assert.equal(forActor(opened, outsider).blockers.length, 0);
  assert.throws(() => run(opened, employee, 'resolve-blocker', { id: opened.blockers[0].id, note: '已补齐' }), /权限/);
  const handed = run(opened, supervisor, 'resolve-blocker', { id: opened.blockers[0].id, note: '测试账号已补齐' });
  assert.equal(forActor(handed, tester).blockers[0].status, 'verify');
  const done = run(handed, tester, 'verify-blocker', { id: opened.blockers[0].id, note: '已完成登录验证' });
  assert.equal(done.blockers[0].status, 'resolved');
  assert.equal(done.tasks.find(task => task.id === 'qa').status, 'handoff');
  assert.equal(run(done, tester, 'accept-task', { task: 'qa' }).tasks.find(task => task.id === 'qa').status, 'active');
});

test('drafts remain private and are published once under the corrected project', () => {
  const base = seed(today);
  const rows = [{ id: 'codex-lin', project: 'proj-growth', text: '补齐接口检查项', source: 'Codex 演示记录' }];
  const draft = run(base, employee, 'save-report', { rows });
  const { reportRows } = globalThis.projectAgentPilot;
  assert.deepEqual(reportRows(base, employee, undefined, { includeSamples: false }), []);
  assert.deepEqual(reportRows(draft, employee, undefined, { includeSamples: false }).map(row => row.text), ['补齐接口检查项']);
  assert.equal(forActor(draft, supervisor).reports.length, 0);
  const delayed = apply(draft, { actor: employee, type: 'submit-report', at: '2026-11-28T10:00:00+08:00', workDate: draft.drafts[employee].workDate, rows });
  assert.equal(delayed.reports[employee].workDate, draft.drafts[employee].workDate);
  const submitted = run(draft, employee, 'submit-report', { rows });
  assert.equal(forActor(submitted, supervisor).reports[0].rows[0].project, 'proj-growth');
  assert.equal(run(submitted, employee, 'submit-report', { rows }).reports[employee].version, 1);
  assert.throws(() => run(base, employee, 'submit-report', { rows: [{ ...rows[0], project: 'another-company' }] }), /项目/);
});

test('submitted reports from separate work dates remain searchable and same-day revisions stay together', () => {
  const { personalReports, reportForDate, projectBrief } = globalThis.projectAgentPilot;
  const pilot = 'proj-agent-pilot';
  const rows = [{ id: 'same-source-id', project: pilot, text: '首日报告' }];
  const first = run(seed(today), employee, 'submit-report', { rows });
  const revised = run(first, employee, 'submit-report', { revise: true, rows: [{ ...rows[0], text: '首日更正' }] });
  const nextTime = '2026-11-28T10:00:00+08:00';
  const draft = run(revised, employee, 'save-report', { at: nextTime, rows: [{ ...rows[0], text: '次日草稿' }] });
  assert.equal(personalReports(draft, employee).length, 1);
  assert.equal(reportForDate(draft, employee, '2026-11-27'), undefined);
  const second = run(draft, employee, 'submit-report', { at: nextTime, rows: [{ ...rows[0], text: '次日报告' }] });
  const reports = personalReports(second, employee);
  assert.deepEqual(reports.map(report => [report.workDate, report.version, report.rows[0].text]), [
    ['2026-11-27', 1, '次日报告'],
    ['2026-11-26', 2, '首日更正'],
  ]);
  assert.equal(reports[1].previous[0].rows[0].text, '首日报告');
  assert.deepEqual(personalReports(second, tester), []);
  assert.equal(forActor(second, outsider).reports.length, 0);
  const weekly = projectBrief(second, supervisor, pilot, '2026-W48');
  assert.equal(weekly.reportCount, 2);
  assert.equal(new Set(weekly.sources.map(source => source.ref)).size, 2);
});

test('confirmed meeting actions use the existing task or create one action per meeting', () => {
  const base = seed(today);
  const uploaded = run(base, supervisor, 'save-recording', { title: '项目例会', seconds: 32, fail: true });
  const id = uploaded.meetings[0].id;
  assert.equal(uploaded.meetings[0].status, 'failed');
  const ready = run(uploaded, supervisor, 'retry-recording', { id });
  const existing = { id, summary: '补账号后开始测试', action: '准备联调', owner: employee, due: today, task: 'integration' };
  const first = run(ready, supervisor, 'publish-meeting', existing);
  assert.equal(first.tasks.filter(task => task.project === 'proj-agent-pilot').length, caseTasks.length);
  assert.equal(first.tasks.find(task => task.id === 'integration').evidence.length, 1);
  const second = run(first, supervisor, 'publish-meeting', existing);
  assert.equal(second.tasks.find(task => task.id === 'integration').evidence.length, 1);
  const newMeeting = run(second, supervisor, 'save-recording', { title: '下一次例会', seconds: 32 });
  const created = run(newMeeting, supervisor, 'publish-meeting', { ...existing, task: '', id: newMeeting.meetings[0].id });
  assert.equal(created.tasks.filter(task => task.project === 'proj-agent-pilot').length, caseTasks.length + 1);
  assert.equal(forActor(created, employee).meetings.length, 2);
});

test('confirmed minutes can archive the original recording without generating a task', () => {
  const { pilotId, journeyId, projectBrief } = globalThis.projectAgentPilot;
  const pending = run(seed(today), supervisor, 'save-recording', { project: pilotId,
    title: '联调进展同步', audio: '联调进展.wav', audioKey: 'test-recording', fail: true });
  const id = pending.meetings[0].id;
  const contents = { id, summary: '同步联调验证进展，继续沿用已有任务安排。' };
  assert.throws(() => run(pending, supervisor, 'publish-meeting', contents), /转写/);
  const ready = run(pending, supervisor, 'retry-recording', { id });
  assert.equal(forActor(ready, employee).meetings.length, 0);
  assert.throws(() => run(ready, employee, 'publish-meeting', contents), /权限/);
  const archived = run(ready, supervisor, 'publish-meeting', contents);
  assert.equal(archived.tasks.length, ready.tasks.length);
  assert.equal(archived.feed.length, ready.feed.length);
  assert.deepEqual(forActor(archived, employee).meetings.map(({ project, audioKey, summary }) => [project, audioKey, summary]),
    [[pilotId, 'test-recording', contents.summary]]);
  assert.equal(forActor(archived, outsider).meetings.length, 0);
  assert.equal(forActor(archived, roles.executive).meetings.length, 0);
  assert.equal(projectBrief(archived, supervisor, pilotId, '2026-W48').sources.some(source => source.ref === id), true);
  assert.equal(projectBrief(archived, supervisor, journeyId, '2026-W48').sources.some(source => source.ref === id), false);
  assert.equal(run(archived, supervisor, 'publish-meeting', contents), archived);
});

test('the supervisor can assign, reschedule, and escalate one tracked item', () => {
  let state = run(seed(today), employee, 'report-blocker', { task: 'integration', note: '缺附件', due: today });
  const id = state.blockers[0].id;
  assert.equal(forActor(state, supervisor, time).queue.length, 1);
  state = run(state, supervisor, 'manage-blocker', { id, owner: employee, due: '2026-11-30', taskDue: '2026-12-01', note: '为联调留出时间' });
  assert.equal(state.tasks.find(task => task.id === 'integration').due, '2026-12-01');
  assert.equal(forActor(state, supervisor, time).queue.length, 0);
  state = run(state, supervisor, 'simulate-overdue', { id });
  assert.equal(forActor(state, supervisor, time).queue[0].id, id);
});

test('project managers can reschedule active tasks once without changing baseline or completed work', () => {
  const base = seed(today);
  const task = base.tasks.find(item => item.id === 'integration');
  const baseline = task.baseline;
  const moved = run(base, supervisor, 'schedule-task', {
    task: task.id, start: '2026-11-29', due: '2026-12-02',
  });
  const updated = moved.tasks.find(item => item.id === task.id);
  assert.equal(updated.start, '2026-11-29');
  assert.equal(updated.due, '2026-12-02');
  assert.equal(updated.baseline, baseline);
  assert.match(updated.events.at(-1).text, /2026-11-27.*2026-11-29 至 2026-12-02/);

  const noted = run(moved, supervisor, 'schedule-task', {
    task: task.id, start: '2026-11-30', due: '2026-12-03', note: '客户窗口调整',
  });
  assert.equal(noted.tasks.find(item => item.id === task.id).events.at(-1).text, '客户窗口调整');
  const repeated = run(noted, supervisor, 'schedule-task', {
    task: task.id, start: '2026-11-30', due: '2026-12-03', note: '客户窗口调整',
  });
  assert.equal(repeated, noted);
  assert.throws(() => run(base, employee, 'schedule-task', {
    task: task.id, start: '2026-11-29', due: '2026-12-02',
  }), /排期权限/);
  assert.throws(() => run(base, supervisor, 'schedule-task', {
    task: task.id, start: '2026-02-30', due: '2026-12-02',
  }), /有效/);
  assert.throws(() => run(base, supervisor, 'schedule-task', {
    task: task.id, start: '2026-12-03', due: '2026-12-02',
  }), /开始日期/);
  const completed = run(run(base, employee, 'submit-result', { task: task.id, note: '联调已提交' }), supervisor,
    'review-task', { task: task.id, decision: 'accept', note: '验收通过' });
  assert.throws(() => run(completed, supervisor, 'schedule-task', {
    task: task.id, start: '2026-11-29', due: '2026-12-02',
  }), /已完成/);
});

test('project briefs snapshot only in-period submitted project sources through the review chain', () => {
  const { projectBrief, briefPeriod, pilotId, journeyId } = globalThis.projectAgentPilot;
  const period = briefPeriod(today);
  let state = seed(today);
  assert.equal(period, '2026-W48');
  assert.equal(projectBrief(state, roles.department, pilotId, period), null);
  assert.equal(projectBrief(state, roles.executive, pilotId, period), null);
  assert.equal(projectBrief(state, employee, 'not-a-project', period), null);
  assert.equal(projectBrief(state, supervisor, pilotId, '2026-W54'), null);
  state = run(state, employee, 'save-report', { rows: [
    { id: 'draft-pilot', project: pilotId, task: 'integration', text: '草稿不应进入上报' },
  ] });
  assert.equal(projectBrief(state, supervisor, pilotId, period).reportCount, 0);
  state = run(state, employee, 'submit-report', { rows: [
    { id: 'pilot-week', project: pilotId, task: 'integration', text: '本周已完成接口联调' },
    { id: 'other-project', project: journeyId, task: 'journey-development', text: '其他项目内容不得混入' },
  ] });
  state = run(state, employee, 'report-blocker', { task: 'integration', note: '测试凭证待补', owner: supervisor, due: today });
  state = run(state, supervisor, 'save-recording', { project: pilotId, title: '本周项目例会', seconds: 15 });
  const meetingId = state.meetings[0].id;
  state = run(state, supervisor, 'publish-meeting', { id: meetingId, summary: '确认联调安排', action: '补齐凭证', owner: employee, due: today });
  const beforeUpload = projectBrief(state, supervisor, pilotId, period);
  assert.deepEqual([beforeUpload.reportCount, beforeUpload.meetingCount, beforeUpload.blockerCount], [1, 1, 1]);
  assert.ok(beforeUpload.sources.every(source => source.ref && source.title && source.eventDate));
  assert.equal(beforeUpload.sources.some(source => /草稿|其他项目/.test(source.title)), false);

  assert.throws(() => run(state, roles.department, 'publish-project-brief', {
    project: pilotId, period, note: '先于主管上报',
  }), /主管尚未上送/);
  assert.throws(() => run(state, employee, 'publish-project-brief', { project: pilotId, period, note: '越权' }), /汇报权限/);
  state = run(state, supervisor, 'publish-project-brief', { project: pilotId, period, note: '主管确认本期进展' });
  const submitted = projectBrief(state, roles.department, pilotId, period);
  assert.equal(submitted.stage, 'department');
  assert.equal(submitted.canAdvance, true);
  assert.deepEqual([submitted.reportCount, submitted.meetingCount, submitted.blockerCount], [1, 1, 1]);
  assert.equal(projectBrief(state, roles.executive, pilotId, period), null);

  state = run(state, employee, 'submit-report', { revise: true, rows: [
    { id: 'pilot-new', project: pilotId, task: 'integration', text: '上送后新增的日报不改写快照' },
  ] });
  assert.equal(projectBrief(state, roles.department, pilotId, period).reportCount, 1);
  state = run(state, roles.department, 'publish-project-brief', { project: pilotId, period, note: '建议继续按期推进' });
  assert.equal(projectBrief(state, roles.executive, pilotId, period).stage, 'executive');
  state = run(state, roles.executive, 'publish-project-brief', { project: pilotId, period, decision: 'return', note: '请补充风险应对措施' });
  assert.equal(projectBrief(state, supervisor, pilotId, period).stage, 'supervisor');
  const entryCountAfterReturn = projectBrief(state, supervisor, pilotId, period).entries.length;
  assert.equal(entryCountAfterReturn, 3);
  assert.throws(() => run(state, roles.executive, 'publish-project-brief', { project: pilotId, period, decision: 'approve', note: '越级重提' }), /部门尚未提交/);
  state = run(state, supervisor, 'publish-project-brief', { project: pilotId, period, note: '已补充风险措施，重新上报' });
  assert.equal(projectBrief(state, supervisor, pilotId, period).entries.length, 4);
  state = run(state, roles.department, 'publish-project-brief', { project: pilotId, period, note: '建议继续推进' });
  state = run(state, roles.executive, 'publish-project-brief', { project: pilotId, period, decision: 'adjust', note: '按建议调整资源后推进' });
  const completed = projectBrief(state, roles.executive, pilotId, period);
  assert.equal(completed.stage, 'complete');
  assert.equal(completed.canAdvance, false);
  assert.equal(completed.entries.at(-1).decision, 'adjust');
  assert.equal(completed.entries.filter(entry => entry.role === 'supervisor').length, 2);
  const frozen = projectBrief(state, supervisor, pilotId, period);
  assert.equal(frozen.entries[0].snapshot.sources.some(source => source.title.includes('新增的日报')), false);
  assert.equal(projectBrief(state, supervisor, pilotId, '2026-W47').sources.length, 0);
  assert.equal(run(state, supervisor, 'send-brief', { note: '兼容旧窗口' }).brief.note, '兼容旧窗口');
});

test('a manager who is also the designated blocker reviewer gets the verify item in queue', () => {
  const { journeyId } = globalThis.projectAgentPilot;
  let state = seed(today);
  state.projects.find(project => project.id === journeyId).owner = tester;
  state = run(state, employee, 'report-blocker', {
    task: 'journey-development', note: '联调环境不可用', owner: supervisor, due: today,
  });
  const blocker = state.blockers.find(item => item.task === 'journey-development');
  assert.equal(blocker.verifier, tester);
  state = run(state, supervisor, 'resolve-blocker', { id: blocker.id, note: '环境已恢复' });
  assert.equal(forActor(state, tester).queue.some(item => item.id === blocker.id), true);
  assert.equal(forActor(state, roles.department).queue.length, 0);
  state = run(state, tester, 'verify-blocker', { id: blocker.id, note: '验证通过' });
  assert.equal(state.blockers.find(item => item.id === blocker.id).status, 'resolved');
});

test('sales and business deliverables keep versioned local drafts separate from formal approval', () => {
  const { deliverableOptions, taskDeliverables, journeyId } = globalThis.projectAgentPilot;
  let state = seed(today);
  const salesTask = state.tasks.find(task => task.id === 'journey-sales');
  const businessTask = state.tasks.find(task => task.id === 'journey-business');
  assert.deepEqual(deliverableOptions(salesTask), {
    deck: '客户方案 PPT 大纲', quote: '报价草稿', script: '客户沟通话术',
  });
  assert.deepEqual(deliverableOptions(businessTask), { contract: '合同与交付范围草稿' });
  assert.deepEqual(deliverableOptions(state.tasks.find(task => task.id === 'journey-development')), {});

  state = run(state, roles.sales, 'draft-task-deliverable', { task: salesTask.id, deliverableType: 'quote' });
  const first = state.deliverables[0];
  assert.deepEqual(Object.keys(first).filter(key => ['id', 'project', 'task', 'type', 'title', 'version', 'status', 'text', 'createdAt', 'createdBy'].includes(key)).sort(),
    ['createdAt', 'createdBy', 'id', 'project', 'status', 'task', 'text', 'title', 'type', 'version'].sort());
  assert.equal(first.version, 1);
  assert.equal(first.status, 'draft');
  assert.match(first.text, /企业服务门户交付/);
  assert.match(first.text, /确认需求与报价/);
  assert.match(first.text, /金额、税费与商务条件：待核实/);
  assert.equal(taskDeliverables(state, roles.sales, journeyId).length, 1);
  assert.equal(taskDeliverables(state, roles.projectLead, journeyId).length, 1);
  assert.equal(taskDeliverables(state, roles.department, journeyId).length, 0);
  assert.equal(taskDeliverables(state, roles.executive, journeyId).length, 0);
  assert.equal(taskDeliverables(state, roles.employee, journeyId).length, 0);
  assert.equal(run(state, roles.sales, 'draft-task-deliverable', { task: salesTask.id, deliverableType: 'quote' }), state);
  assert.throws(() => run(state, roles.business, 'draft-task-deliverable', { task: salesTask.id, deliverableType: 'quote' }), /物料权限/);
  assert.throws(() => run(state, roles.sales, 'draft-task-deliverable', { task: salesTask.id, deliverableType: 'contract' }), /此类交付物/);

  const taskStatus = state.tasks.find(task => task.id === salesTask.id).status;
  state = run(state, roles.projectLead, 'review-task-deliverable', { id: first.id, note: '结构待商务复核' });
  assert.equal(state.deliverables[0].status, 'reviewed');
  assert.equal(state.deliverables[0].reviewedBy, roles.projectLead);
  assert.equal(state.tasks.find(task => task.id === salesTask.id).status, taskStatus);
  assert.equal(taskDeliverables(state, roles.department, journeyId).length, 1);
  assert.equal(taskDeliverables(state, roles.executive, journeyId).length, 1);
  assert.equal(run(state, roles.projectLead, 'review-task-deliverable', { id: first.id }), state);
  state = run(state, roles.sales, 'draft-task-deliverable', { task: salesTask.id, deliverableType: 'quote' });
  assert.equal(state.deliverables.length, 2);
  assert.equal(state.deliverables[1].version, 2);
  assert.equal(taskDeliverables(state, roles.department, journeyId).length, 1);
  assert.equal(taskDeliverables(state, roles.projectLead, journeyId).length, 2);

  state = run(state, roles.business, 'draft-task-deliverable', { task: businessTask.id, deliverableType: 'contract' });
  assert.match(state.deliverables.at(-1).text, /主体、法律条款及审批状态：待法务\/授权人员确认/);
  assert.equal(state.deliverables.at(-1).createdBy, roles.business);
});

test('the integration result waits for the project reviewer', () => {
  const submitted = run(seed(today), employee, 'submit-result', { task: 'integration', note: '已上交联调记录' });
  assert.equal(submitted.tasks[0].status, 'review');
  assert.throws(() => run(submitted, tester, 'review-task', { task: 'integration', decision: 'accept', note: '通过' }), /权限/);
  const approved = run(submitted, supervisor, 'review-task', { task: 'integration', decision: 'accept', note: '验收依据齐备' });
  assert.equal(approved.tasks[0].status, 'done');
  assert.equal(approved.tasks.find(task => task.id === 'qa').status, 'handoff');
});

test('the full journey adds role-specific tasks and preserves saved pilot reports', () => {
  const saved = run(seed(today), employee, 'save-report', {
    rows: [{ id: 'saved', project: 'proj-agent-pilot', text: '先前保存的进展' }],
  });
  saved.projects = saved.projects.filter(item => item.id === 'proj-agent-pilot');
  saved.tasks = saved.tasks.filter(item => item.project === 'proj-agent-pilot');
  const { extendJourney, journeyId, journeySteps, reportRows } = globalThis.projectAgentPilot;
  const upgraded = extendJourney(saved);
  assert.equal(extendJourney(upgraded), upgraded);
  assert.equal(upgraded.tasks.filter(task => task.project === journeyId && task.stage).length, 8);
  assert.equal(reportRows(upgraded, employee)[0].text, '先前保存的进展');
  for (const stage of journeySteps) {
    assert.equal(forActor(upgraded, stage.owner).tasks.some(task => task.id === stage.id), true, stage.stage);
    assert.equal(reportRows(upgraded, stage.owner).some(row => row.project === journeyId), stage.owner !== employee, stage.stage);
  }
  assert.equal(globalThis.projectAgentPilot.people[roles.business].label, '商务');
  assert.equal(forActor(upgraded, outsider).projects.length, 0);
  assert.equal(forActor(upgraded, roles.business).projects.some(project => project.id === 'proj-agent-pilot'), false);
});

test('one submitted report separates multiple projects and rejects out-of-scope rows', () => {
  const { journeyId } = globalThis.projectAgentPilot;
  const base = seed(today);
  const rows = [
    { id: 'a', project: 'proj-agent-pilot', text: '门户联调进行中' },
    { id: 'b', project: journeyId, text: '交付项目已确认接口字段' },
    { id: 'c', project: journeyId, text: '交付项目补齐测试数据' },
  ];
  const saved = run(base, employee, 'save-report', { rows });
  assert.deepEqual(globalThis.projectAgentPilot.reportRows(saved, employee).map(row => row.project), ['proj-agent-pilot', journeyId, journeyId]);
  const formal = run(saved, employee, 'submit-report', { rows });
  assert.equal(forActor(formal, roles.projectLead).reports[0].rows.length, 2);
  assert.equal(forActor(formal, supervisor).reports[0].rows.length, 3);
  assert.throws(() => run(base, roles.business, 'submit-report', { rows }), /项目/);
});

test('business can prepare in parallel and submit after presales hands off', () => {
  const base = seed(today);
  const business = 'journey-business';
  assert.throws(() => run(base, roles.business, 'submit-result', { task: business, note: '已确认交付范围' }), /前置/);
  let state = run(base, roles.business, 'task-update', { task: business, note: '已完成合同初审' });
  state = run(state, roles.sales, 'submit-result', { task: 'journey-sales', note: '已确认方案和报价' });
  state = run(state, roles.projectLead, 'review-task', { task: 'journey-sales', note: '商务可以接入', decision: 'accept' });
  assert.equal(state.tasks.find(task => task.id === business).status, 'handoff');
  state = run(state, roles.business, 'accept-task', { task: business });
  state = run(state, roles.business, 'submit-result', { task: business, note: '合同交付范围和验收约定已确认' });
  assert.equal(state.tasks.find(task => task.id === business).status, 'review');
});

test('a progress entry may be submitted with attachments alone within its project', () => {
  const file = { id: 'report-file-example', name: '联调截图.png', type: 'image/png', size: 128 };
  const rows = [{ id: 'attachment-row', project: 'proj-agent-pilot', text: '', attachments: [file, file] }];
  const saved = run(seed(today), employee, 'save-report', { rows });
  assert.deepEqual(globalThis.projectAgentPilot.reportRows(saved, employee)[0].attachments, [file]);
  const submitted = run(saved, employee, 'submit-report', { rows });
  assert.deepEqual(forActor(submitted, supervisor).reports[0].rows[0].attachments, [file]);
  assert.equal(forActor(submitted, roles.business).reports.length, 0);
  assert.throws(() => run(saved, employee, 'submit-report', { rows: [{ ...rows[0], attachments: [] }] }), /文字或附件/);
});

test('one employee can carry multiple roles and a project owner cannot review their own delivery', () => {
  const { assignedRoles, reviewerForTask, journeyId } = globalThis.projectAgentPilot;
  let state = seed(today);
  const testAndRelease = assignedRoles(state, tester).get(journeyId);
  assert.deepEqual([...testAndRelease].sort(), ['上线协作', '测试']);
  for (const [id, actor] of [['journey-sales', roles.sales], ['journey-business', roles.business]]) {
    if (id === 'journey-business') state = run(state, actor, 'accept-task', { task: id });
    state = run(state, actor, 'submit-result', { task: id, note: '已提交交付依据' });
    state = run(state, roles.projectLead, 'review-task', { task: id, note: '确认交付', decision: 'accept' });
  }
  state = run(state, roles.projectLead, 'accept-task', { task: 'journey-kickoff' });
  state = run(state, roles.projectLead, 'submit-result', { task: 'journey-kickoff', note: '已提交立项分工' });
  const task = state.tasks.find(item => item.id === 'journey-kickoff');
  assert.equal(reviewerForTask(state, task), supervisor);
  assert.throws(() => run(state, roles.projectLead, 'review-task', { task: task.id, decision: 'accept', note: '确认' }), /权限/);
  assert.equal(run(state, supervisor, 'review-task', { task: task.id, decision: 'accept', note: '主管确认' })
    .tasks.find(item => item.id === task.id).status, 'done');
});

test('the eight primary stages can hand off through verified delivery', () => {
  const { journeySteps, reviewerForTask } = globalThis.projectAgentPilot;
  let state = seed(today);
  for (const [index, task] of journeySteps.entries()) {
    if (index) state = run(state, task.owner, 'accept-task', { task: task.id });
    state = run(state, task.owner, 'submit-result', { task: task.id, note: task.outcome });
    const reviewer = reviewerForTask(state, state.tasks.find(item => item.id === task.id));
    assert.notEqual(reviewer, task.owner);
    state = run(state, reviewer, 'review-task', { task: task.id, decision: 'accept', note: '已核对交付资料' });
  }
  assert.ok(journeySteps.every(step => state.tasks.find(item => item.id === step.id).status === 'done'));
});

test('the mobile work list puts actionable blockers first and keeps every other item visible once', () => {
  const { mobileWork } = globalThis.projectAgentPilot;
  const list = (state, actor) => mobileWork(state, forActor(state, actor, time), actor);
  const initial = seed(today);
  const employeeWork = list(initial, employee);
  assert.equal(employeeWork.focus.item.id, 'integration');
  assert.equal(employeeWork.tasks.some(task => task.id === 'integration'), false);
  assert.equal(employeeWork.tasks.some(task => task.id === 'journey-development'), true);

  const state = run(initial, employee, 'report-blocker', { task: 'integration', note: '缺测试账号', due: today });
  const work = list(state, supervisor);
  assert.equal(work.focus.kind, 'blocker');
  assert.equal(work.focus.item.note, '缺测试账号');
  assert.equal(work.actions.some(entry => entry.item.id === work.focus.item.id), false);
  assert.equal(list(state, employee).focus.item.id, 'journey-development');

  const submitted = run(initial, employee, 'submit-result', { task: 'integration', note: '联调记录已提交' });
  assert.equal(list(submitted, supervisor).focus.kind, 'review');
  const handedOff = run(submitted, supervisor, 'review-task', { task: 'integration', decision: 'accept', note: '已通过' });
  assert.equal(list(handedOff, tester).focus.kind, 'handoff');
});

test('project progress reflects confirmed results and only returns projects the account can see', () => {
  const { projectProgress, pilotId, journeyId } = globalThis.projectAgentPilot;
  const initial = seed(today);
  const started = projectProgress(initial, employee, pilotId);
  assert.deepEqual([started.completed, started.total, started.unit], [0, 3, '任务']);
  const journey = projectProgress(initial, tester, journeyId);
  assert.deepEqual([journey.completed, journey.total, journey.unit], [0, 8, '阶段']);
  assert.equal(journey.stages[0].name, '售前');
  assert.equal(journey.stages[1].status, 'preparing');
  assert.equal(projectProgress(initial, roles.sales, pilotId), null);
  assert.equal(projectProgress(initial, outsider, journeyId), null);

  const blocked = run(initial, employee, 'report-blocker', { task: 'integration', note: '缺测试账号', due: today });
  assert.equal(projectProgress(blocked, supervisor, pilotId).blocked, true);
  const submitted = run(initial, employee, 'submit-result', { task: 'integration', note: '联调记录已提交' });
  assert.equal(projectProgress(submitted, employee, pilotId).completed, 0);
  const accepted = run(submitted, supervisor, 'review-task', { task: 'integration', decision: 'accept', note: '已通过' });
  assert.deepEqual([projectProgress(accepted, employee, pilotId).completed, projectProgress(accepted, supervisor, pilotId).completed], [1, 1]);
});
