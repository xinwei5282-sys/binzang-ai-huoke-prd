(() => {
  'use strict';

  const roles = {
    employee: 'acct-employee-lin',
    tester: 'acct-employee-zhou',
    supervisor: 'acct-supervisor',
    executive: 'acct-boss',
    department: 'acct-department',
    outsider: 'acct-other-supervisor',
    sales: 'acct-pilot-sales',
    business: 'acct-pilot-business',
    projectLead: 'acct-pilot-project-lead',
    product: 'acct-pilot-product',
    release: 'acct-pilot-release',
    delivery: 'acct-pilot-delivery',
  };
  const people = {
    [roles.employee]: { name: '林晓', label: '开发员工' },
    [roles.tester]: { name: '周宁', label: '测试员工' },
    [roles.supervisor]: { name: '陈宁', label: '直属主管' },
    [roles.department]: { name: '周敏', label: '部门负责人' },
    [roles.executive]: { name: '蔚然', label: '分管领导' },
    [roles.sales]: { name: '许嘉', label: '售前' },
    [roles.business]: { name: '顾文', label: '商务' },
    [roles.projectLead]: { name: '韩川', label: '项目负责人' },
    [roles.product]: { name: '宋禾', label: '产品' },
    [roles.release]: { name: '赵启', label: '上线运维' },
    [roles.delivery]: { name: '沈佳', label: '验收交付' },
  };
  const pilotId = 'proj-agent-pilot';
  const existingId = 'proj-growth';
  const journeyId = 'proj-agent-journey';
  const journeySteps = [
    ['sales', '售前', roles.sales, '确认需求与报价', '客户确认的需求、方案与报价范围', '已与客户核对核心需求，方案和报价待确认。'],
    ['business', '商务', roles.business, '确认交付范围与合同', '签署记录、交付范围及验收约定', '已初审交付范围，等售前确认最终报价。'],
    ['kickoff', '项目启动', roles.projectLead, '确认项目分工与排期', '项目计划、岗位负责人及验收条件', '已起草分工和首版排期，等待商务交接。'],
    ['product', '产品', roles.product, '确认产品方案与原型', '通过评审的产品方案、原型和需求边界', '已整理门户功能清单，准备产品评审。'],
    ['development', '开发', roles.employee, '完成接口开发与联调', '代码版本及接口联调验证', '已梳理接口字段和开发依赖，准备联调。'],
    ['test', '测试', roles.tester, '完成回归并确认提测结果', '回归记录及问题关闭清单', '已准备独立回归用例，等待接口联调条件。'],
    ['release', '上线', roles.release, '完成发布与上线验证', '发布记录、上线验证和回退方案', '已准备发布检查清单与回退步骤。'],
    ['delivery', '交付', roles.delivery, '完成客户验收与移交', '签收记录、移交和培训材料', '已准备验收模板及移交清单，等待上线验证。'],
  ].map(([id, stage, owner, title, outcome, sample], index, steps) => ({
    id: 'journey-' + id, stage, owner, title, outcome, sample,
    dependsOn: index ? 'journey-' + steps[index - 1][0] : '', requiresReview: true,
  }));
  const coreMembers = [roles.employee, roles.tester, roles.supervisor];
  const observers = [roles.department, roles.executive];
  const caseTasks = [
    { id: 'integration', title: '接口联调', owner: roles.employee, status: 'active', outcome: '提交联调记录及验证结果', requiresReview: true },
    { id: 'qa', title: '测试环境联调', owner: roles.tester, status: 'waiting', outcome: '可登录测试环境并完成接口回归', dependsOn: 'integration' },
    { id: 'qa-cases', title: '准备独立测试用例', owner: roles.tester, status: 'active', outcome: '提交可独立执行的回归用例' },
  ];
  const key = 'project-agent-pilot.v1';
  const date = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value)) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  const localDay = value => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(value || Date.now()));
  function shiftDay(day, count) {
    const calendar = new Date(day + 'T00:00:00Z');
    calendar.setUTCDate(calendar.getUTCDate() + count);
    return calendar.toISOString().slice(0, 10);
  }
  const clean = (value, limit = 500) => String(value || '').trim().slice(0, limit);
  const requireValue = (value, error) => { if (!value) throw new Error(error); return value; };
  const nextId = (state, prefix) => prefix + '-' + (++state.sequence);
  const projectFor = (state, id) => state.projects.find(project => project.id === id);
  function canAccess(state, actor, projectId) {
    if (projectId === existingId) return [roles.employee, ...observers, roles.supervisor].includes(actor);
    return Boolean(projectFor(state, projectId)?.members.includes(actor) || (observers.includes(actor) && projectFor(state, projectId)));
  }
  function nameForProject(state, id) {
    return projectFor(state, id)?.name || (id === existingId ? '极光科技增长项目' : '待确认项目');
  }

  function extendJourney(state) {
    const schedule = (task, offset) => ({
      ...task, project: journeyId, status: 'active', due: shiftDay(state.day, offset),
      baseline: shiftDay(state.day, offset), evidence: [], events: [],
    });
    if (!projectFor(state, journeyId)) {
      const members = [...new Set([roles.supervisor, ...journeySteps.map(step => step.owner)])];
      const journey = { id: journeyId, name: '企业服务门户交付（全链路示例）', owner: roles.projectLead, members, created: state.day };
      state = {
        ...state, projects: [...state.projects, journey],
        tasks: [...state.tasks, ...journeySteps.map(({ sample, ...step }, index) => schedule(step, index + 2))],
      };
    }
    if (state.tasks.some(task => task.id === 'journey-release-support')) return state;
    return { ...state, tasks: [...state.tasks, schedule({
      id: 'journey-release-support', role: '上线协作', required: false, title: '补充上线冒烟检查项', owner: roles.tester,
      outcome: '提交由测试协助整理的上线冒烟检查清单',
    }, 7)] };
  }
  const taskRole = task => task.role || (task.stage === '项目启动' ? '项目负责人' : task.stage);
  function assignedRoles(state, actor) {
    const assignments = new Map();
    state.tasks.filter(task => task.owner === actor && taskRole(task)).forEach(task => {
      if (!assignments.has(task.project)) assignments.set(task.project, new Set());
      assignments.get(task.project).add(taskRole(task));
    });
    return assignments;
  }
  function reviewerForTask(state, task) {
    const project = projectFor(state, task?.project);
    if (!project) return '';
    if (project.owner !== task.owner) return project.owner;
    return project.members.includes(roles.supervisor) && roles.supervisor !== task.owner ? roles.supervisor : '';
  }
  const canWork = (state, actor) => state.projects.some(project => project.members.includes(actor));
  const manages = (state, actor, projectId) => (actor === roles.supervisor && canAccess(state, actor, projectId)) ||
    projectFor(state, projectId)?.owner === actor;

  function isoWeekParts(value) {
    if (!date(value)) return null;
    const day = new Date(value + 'T00:00:00Z');
    const weekday = day.getUTCDay() || 7;
    day.setUTCDate(day.getUTCDate() + 4 - weekday);
    const year = day.getUTCFullYear();
    const first = new Date(Date.UTC(year, 0, 4));
    const firstWeekday = first.getUTCDay() || 7;
    first.setUTCDate(first.getUTCDate() - firstWeekday + 1);
    return { year, week: Math.floor((day - first) / 604800000) + 1 };
  }
  function briefPeriod(value = localDay()) {
    const parts = isoWeekParts(value);
    return parts ? `${parts.year}-W${String(parts.week).padStart(2, '0')}` : '';
  }
  function periodBounds(period) {
    const match = /^(\d{4})-W(\d{2})$/.exec(String(period || ''));
    if (!match) return null;
    const year = Number(match[1]), week = Number(match[2]);
    if (week < 1 || week > 53) return null;
    const jan4 = `${year}-01-04`;
    const monday = shiftDay(jan4, -(new Date(jan4 + 'T00:00:00Z').getUTCDay() || 7) + 1 + (week - 1) * 7);
    if (briefPeriod(monday) !== period) return null;
    return { start: monday, end: shiftDay(monday, 6) };
  }
  function briefSources(state, projectId, bounds) {
    const sources = [];
    submittedReports(state).forEach(report => {
      if (report.workDate < bounds.start || report.workDate > bounds.end) return;
      report.rows.filter(row => row.project === projectId).forEach(row => {
        sources.push({ type: 'report-row', ref: `report:${report.author}:${report.workDate}:v${report.version}:${row.id}`,
          title: row.text || row.attachments?.map(file => file.name).join('、') || '日报附件', eventDate: report.workDate,
          text: row.text, attachments: structuredClone(row.attachments || []) });
      });
    });
    state.meetings.filter(item => item.project === projectId && item.status === 'published').forEach(item => {
      const eventDate = localDay(item.publishedAt || item.at);
      if (eventDate >= bounds.start && eventDate <= bounds.end) sources.push({ type: 'meeting', ref: item.id,
        title: item.title, eventDate, summary: item.summary || '' });
    });
    state.blockers.filter(item => item.project === projectId).forEach(item => {
      const eventDate = localDay(item.at || item.events?.[0]?.at);
      if (eventDate >= bounds.start && eventDate <= bounds.end) {
        const task = state.tasks.find(entry => entry.id === item.task);
        sources.push({ type: 'blocker', ref: item.id, title: `${task?.title || '任务'} · ${item.note}`, eventDate, status: item.status });
      }
    });
    return sources.sort((left, right) => left.eventDate.localeCompare(right.eventDate) || left.ref.localeCompare(right.ref));
  }
  function projectBrief(state, actor, projectId, period) {
    const project = projectFor(state, projectId);
    const bounds = periodBounds(period);
    if (!project || !bounds || !canAccess(state, actor, projectId)) return null;
    const chain = state.projectBriefs?.[`${projectId}:${period}`];
    const manager = manages(state, actor, projectId);
    const visible = manager || actor === roles.department && chain?.entries.some(entry => entry.role === 'supervisor') ||
      actor === roles.executive && chain?.entries.some(entry => entry.role === 'department');
    if (!visible) return null;
    const stage = chain?.stage || 'supervisor';
    const latestSnapshot = [...(chain?.entries || [])].reverse().find(entry => entry.snapshot)?.snapshot;
    const sources = structuredClone(manager && stage === 'supervisor'
      ? briefSources(state, projectId, bounds) : latestSnapshot?.sources || []);
    const canAdvance = stage === 'supervisor' ? manager : stage === 'department' ? actor === roles.department :
      stage === 'executive' ? actor === roles.executive : false;
    return { project: { id: project.id, name: project.name }, period, reportCount: reportCount(sources),
      meetingCount: sources.filter(item => item.type === 'meeting').length, blockerCount: sources.filter(item => item.type === 'blocker').length,
      sources, entries: structuredClone(chain?.entries || []), stage, canAdvance };
  }

  const reportCount = sources => new Set(sources.filter(item => item.type === 'report-row')
    .map(item => item.ref.split(':')[1] + ':' + item.eventDate)).size;

  function deliverableOptions(task) {
    if (task?.stage === '售前') return { deck: '客户方案 PPT 大纲', quote: '报价草稿', script: '客户沟通话术' };
    if (task?.stage === '商务') return { contract: '合同与交付范围草稿' };
    return {};
  }
  function taskDeliverables(state, actor, projectId) {
    const project = projectFor(state, projectId);
    if (!project || !canAccess(state, actor, projectId)) return [];
    return (state.deliverables || []).filter(item => {
      if (item.project !== projectId) return false;
      const task = state.tasks.find(entry => entry.id === item.task && entry.project === projectId);
      if (!task) return false;
      if (task.owner === actor || manages(state, actor, projectId)) return true;
      if (observers.includes(actor)) return item.status === 'reviewed';
      return false;
    }).map(item => structuredClone(item));
  }
  function deliverableTemplate(project, task, type, title) {
    const requirement = task.outcome || '请补充本任务的交付要求';
    const headers = {
      deck: ['目标与客户背景', '需求与范围', '建议方案', '实施安排', '待客户确认事项'],
      quote: ['报价范围', '产品或服务项', '数量与计价单位', '价格与税费', '有效期与商务条件'],
      script: ['沟通目标', '开场与背景', '需求核对问题', '方案说明要点', '下一步确认'],
      contract: ['合同主体', '交付范围', '时间计划', '验收标准', '付款与费用约定', '双方待确认事项'],
    }[type] || [];
    const disclaimer = type === 'quote' ? '金额、税费与商务条件：待核实并由授权人员填写。' :
      type === 'contract' ? '合同主体、法律条款及审批状态：待法务/授权人员确认。' :
      '客户结论与承诺：待项目团队核实并确认。';
    return [title, `项目：${project.name}`, `关联任务：${task.title}`, `交付要求：${requirement}`, '',
      ...headers.flatMap(header => [`## ${header}`, '待补充：请依据已确认材料填写。']), '', disclaimer].join('\n');
  }

  function seed(day = localDay()) {
    return extendJourney({
      active: false, sequence: 0, day,
      projects: [{ id: pilotId, name: '运营门户试点', owner: roles.supervisor, members: [...coreMembers], created: day }],
      tasks: caseTasks.map((task, index) => ({
        ...task, project: pilotId, due: shiftDay(day, index + 1), baseline: shiftDay(day, index + 1), evidence: [], events: [],
      })),
      blockers: [], meetings: [], reports: {}, drafts: {}, deliverables: [], feed: [], brief: null,
    });
  }

  const blockerLabel = item => ({ open: !item.owner ? '待分派' : item.escalated ? '待主管协调' : '处理中', verify: '待复核', resolved: '已解决' })[item.status];
  const taskLabel = task => ({ active: '进行中', preparing: '并行准备', waiting: '等待前置', handoff: '待接手',
    review: '待确认', blocked: '有卡点', done: '已完成' })[task.status];
  const isDue = (blocker, day) => blocker.status === 'open' && (!blocker.owner || blocker.escalated || blocker.due < day);
  const reportWorkDate = at => shiftDay(localDay(at), -1);
  function reportForDate(state, actor, workDate) {
    if (!date(workDate)) return;
    const latest = state.reports[actor];
    return latest?.workDate === workDate ? latest : state.reportHistory?.[actor]?.[workDate];
  }
  function reportsByAuthor(state, actor) {
    return [state.reports[actor], ...Object.values(state.reportHistory?.[actor] || {})].filter(Boolean);
  }
  function personalReports(state, actor) {
    const visibleRows = rows => rows.filter(row => canAccess(state, actor, row.project));
    return reportsByAuthor(state, actor).sort((left, right) => right.workDate.localeCompare(left.workDate))
      .map(report => ({ ...report, rows: visibleRows(report.rows), previous: (report.previous || [])
        .map(version => ({ ...version, rows: visibleRows(version.rows) })).filter(version => version.rows.length) }))
      .filter(report => report.rows.length || report.previous.length);
  }
  function submittedReports(state) {
    const authors = new Set([...Object.keys(state.reports), ...Object.keys(state.reportHistory || {})]);
    return [...authors].flatMap(actor => reportsByAuthor(state, actor))
      .sort((left, right) => right.workDate.localeCompare(left.workDate));
  }

  function forActor(state, actor, at) {
    const allowed = id => canAccess(state, actor, id);
    const supervisor = actor === roles.supervisor;
    const leader = observers.includes(actor);
    const day = localDay(at);
    const ownProject = id => manages(state, actor, id);
    const tasks = state.tasks.filter(task => allowed(task.project) && (ownProject(task.project) || leader || task.owner === actor));
    const blockers = state.blockers.filter(item => allowed(item.project) && (
      ownProject(item.project) || leader || [item.reporter, item.owner, item.verifier].includes(actor)
    ));
    const reports = submittedReports(state)
      .map(({ previous, ...entry }) => ({ ...entry, rows: entry.rows.filter(row =>
        allowed(row.project) && (ownProject(row.project) || leader || entry.author === actor)) })).filter(entry => entry.rows.length);
    return {
      tasks, blockers, reports,
      meetings: state.meetings.filter(item => projectFor(state, item.project)?.members.includes(actor) &&
        (item.status === 'published' || item.author === actor)),
      queue: blockers.filter(item => (ownProject(item.project)
        ? isDue(item, day) || item.owner === actor && item.status === 'open'
        : leader ? isDue(item, day) : item.owner === actor && item.status === 'open') ||
        item.verifier === actor && item.status === 'verify'),
      projects: state.projects.filter(project => allowed(project.id)),
      brief: (supervisor || leader) ? state.brief : null,
    };
  }

  function taskProgressStatus(state, task) {
    if (state.blockers.some(item => item.task === task.id && item.status !== 'resolved')) return 'blocked';
    if (task.stage && task.status === 'active' && task.dependsOn &&
      state.tasks.find(item => item.id === task.dependsOn)?.status !== 'done') return 'preparing';
    return task.status;
  }

  function projectProgress(state, actor, id) {
    const project = projectFor(state, id);
    if (!project || !canAccess(state, actor, id)) return null;
    const blockers = state.blockers.filter(item => item.project === id && item.status !== 'resolved');
    const required = state.tasks.filter(task => task.project === id && task.required !== false);
    const stages = id === journeyId ? required.filter(task => task.stage).map(task =>
      ({ name: task.stage, status: taskProgressStatus(state, task) })) : [];
    const planned = stages.length ? stages : required;
    return { ...project, stages, unit: stages.length ? '阶段' : '任务', total: planned.length,
      completed: planned.filter(item => item.status === 'done').length, blocked: blockers.length > 0 };
  }

  function mobileWork(state, view, actor) {
    const byDue = (left, right) => (left.due || '9999-12-31').localeCompare(right.due || '9999-12-31');
    const owned = view.tasks.filter(task => task.owner === actor && task.status !== 'done').sort(byDue);
    const reviews = view.tasks.filter(task => task.status === 'review' && reviewerForTask(state, task) === actor).sort(byDue);
    const handoffs = owned.filter(task => task.status === 'handoff');
    const blockers = view.queue.filter(item => item.owner === actor || item.verifier === actor ||
      (!item.owner && manages(state, actor, item.project)));
    const actions = [
      ...blockers.sort(byDue)
        .map(item => ({ kind: 'blocker', item })),
      ...reviews.map(item => ({ kind: 'review', item })),
      ...handoffs.map(item => ({ kind: 'handoff', item })),
    ];
    const blocked = new Set(view.blockers.filter(item => item.status !== 'resolved').map(item => item.task));
    const next = owned.find(task => task.status === 'active' && !blocked.has(task.id));
    const focus = actions.shift() || (next ? { kind: 'task', item: next } : null);
    const tasks = owned.filter(task => task !== focus?.item && !handoffs.includes(task) && !reviews.includes(task));
    return { focus, actions, tasks };
  }

  const collectedReportCase = {
    id: 'collected-portal-progress', project: pilotId, task: 'integration',
    text: '今日进展\n已整理门户接口字段，补充请求校验及联调用例。\n\n待确认\n测试账号尚未开通，权限场景待复测。\n\n下一步\n账号开通后复测权限，并回填联调结果。',
    source: '自动采集 · 演示',
    details: '采集来源：Codex 工作记录（原型演示）。关联任务：接口联调。',
  };

  function reportRows(state, actor, workDate = shiftDay(state.day, -1), { includeSamples = true, includeCollectedCase = false } = {}) {
    if (!canWork(state, actor)) return [];
    const firstDemoDate = shiftDay(state.day, -1);
    const saved = state.drafts[actor];
    const draft = (saved?.workDate || firstDemoDate) === workDate ? saved : null;
    const rows = draft ? structuredClone(draft.rows.filter(row => canAccess(state, actor, row.project))) : [];
    const earlierRows = reportsByAuthor(state, actor).filter(report => report.workDate < workDate).flatMap(report => report.rows);
    const known = new Set([...(draft?.seen || []), ...earlierRows.map(row => row.id)]);
    rows.forEach(row => known.add(row.id));
    if (includeSamples && !draft && workDate === firstDemoDate && actor === roles.employee) rows.push({
      id: 'codex-lin', project: pilotId, task: 'integration',
      text: '已补充接口请求校验及联调用例，待在测试环境验证。',
      source: 'Codex 演示记录', details: '项目工作区样例 · API-42 · 增加鉴权检查及联调用例。测试环境验证结果尚未提交。',
    });
    if (includeSamples && !draft && workDate === firstDemoDate) journeySteps.filter(step => step.owner === actor).forEach(step => rows.push({
      id: 'report-' + step.id, project: journeyId, task: step.id,
      text: step.sample, source: '全链路演示记录', details: step.title,
    }));
    if (includeCollectedCase && !draft && actor === roles.employee &&
      canAccess(state, actor, pilotId) && !reportForDate(state, actor, workDate)) {
      rows.push({ ...collectedReportCase });
    }
    const projectRows = state.feed.filter(entry => entry.actor === actor && canAccess(state, actor, entry.project) &&
      (workDate === firstDemoDate || localDay(entry.at) >= workDate));
    projectRows.forEach(entry => {
      if (!known.has(entry.id)) rows.push({
        id: entry.id, project: entry.project, task: entry.task, text: entry.text,
        source: entry.source, details: entry.details || '',
      });
    });
    return rows;
  }

  function reportAttachments(input) {
    if (!Array.isArray(input)) return [];
    const valid = input.flatMap(file => {
      const id = clean(file?.id, 80), name = clean(file?.name, 240);
      if (!id.startsWith('report-file-') || !name || !Number.isSafeInteger(file?.size) || file.size < 0) return [];
      return [[id, { id, name, type: clean(file.type, 100), size: file.size }]];
    });
    return [...new Map(valid).values()];
  }

  function apply(previous, action, projectCreation) {
    const actor = action.actor;
    requireValue(people[actor], '当前账号无操作权限');
    const state = structuredClone(extendJourney(previous));
    const at = action.at || new Date().toISOString();
    const day = localDay(at);
    const note = clean(action.note);
    const manager = actor === roles.supervisor;
    const task = state.tasks.find(item => item.id === action.task);
    const blocker = state.blockers.find(item => item.id === action.id && canAccess(state, actor, item.project));
    const meeting = state.meetings.find(item => item.id === action.id && item.author === actor &&
      projectFor(state, item.project)?.members.includes(actor));
    const log = (item, text) => (item.events ||= []).push({ actor, text, at });
    const enableHandoff = (taskId, completed = false) => {
      state.tasks.filter(item => item.dependsOn === taskId && (item.stage ? completed && item.status === 'active' : item.status === 'waiting'))
        .forEach(item => { item.status = 'handoff'; log(item, '已具备接手条件'); });
    };
    const feed = (data, text, source, details) => state.feed.push({
      id: nextId(state, 'update'), actor, text, source, details, project: data.project, task: data.task || data.id, at,
    });
    const blockTask = () => state.tasks.find(item => item.id === blocker.task);
    const ownTask = () => requireValue(task && task.owner === actor && canAccess(state, actor, task.project), '当前账号没有任务操作权限');
    const mustManage = () => requireValue(manager, '当前账号没有主管操作权限');

    switch (action.type) {
      case 'activate':
        state.active = true;
        break;
      case 'create-project': {
        requireValue(projectCreation?.allowed ?? manager, '当前账号没有创建项目权限');
        const assignableMembers = projectCreation?.members || coreMembers;
        const name = requireValue(clean(action.name, 70), '请填写项目名称');
        const owner = requireValue(assignableMembers.find(id => id === action.owner), '请选择项目负责人');
        const firstTask = requireValue(clean(action.title, 70), '请填写首个任务');
        const taskOwner = requireValue(assignableMembers.find(id => id === action.taskOwner), '请选择任务负责人');
        const due = requireValue(date(action.due) && action.due >= day && action.due, '请选择有效截止日期');
        const outcome = requireValue(clean(action.outcome), '请填写交付结果');
        const id = nextId(state, 'proj-agent');
        state.projects.push({ id, name, owner, createdBy: actor, members: projectCreation ? [...new Set([actor, owner, taskOwner])] : [...coreMembers], created: day });
        state.tasks.push({ id: nextId(state, 'task'), title: firstTask, owner: taskOwner, outcome, due, baseline: due, project: id, status: 'active', evidence: [], events: [] });
        break;
      }
      case 'task-update':
      case 'submit-result':
        ownTask();
        requireValue(note, '请填写内容');
        requireValue(task.status === 'active', '该任务当前无法提交');
        if (action.type === 'submit-result') {
          requireValue(!state.blockers.some(item => item.task === task.id && item.status !== 'resolved'), '请先解决开放的卡点');
          requireValue(!task.stage || !task.dependsOn || state.tasks.some(item => item.id === task.dependsOn && item.status === 'done'),
            '需要前置任务验收通过才能提交本阶段结果');
          task.status = task.requiresReview ? 'review' : 'done';
          if (task.status === 'done') enableHandoff(task.id, true);
        }
        log(task, note);
        feed(task, task.title + ' · ' + note, '待办记录');
        break;
      case 'schedule-task': {
        requireValue(task && canAccess(state, actor, task.project) && manages(state, actor, task.project), '当前账号没有项目排期权限');
        requireValue(task.status !== 'done', '已完成任务不能调整排期');
        requireValue(date(action.start) && date(action.due), '请选择有效开始和截止日期');
        requireValue(action.start <= action.due, '开始日期不能晚于截止日期');
        if (task.start === action.start && task.due === action.due) return previous;
        const priorStart = date(task.start) ? task.start : projectFor(state, task.project).created;
        const priorDue = date(task.due) ? task.due : '未设置';
        task.start = action.start;
        task.due = action.due;
        log(task, note || `调整排期：${priorStart} 至 ${priorDue} → ${action.start} 至 ${action.due}`);
        break;
      }
      case 'review-task':
        requireValue(task && canAccess(state, actor, task.project) && reviewerForTask(state, task) === actor, '只有指定确认人有验收权限');
        requireValue(task.status === 'review', '当前任务无须确认');
        requireValue(note && ['accept', 'return'].includes(action.decision), '请选择验收结果并说明依据');
        task.status = action.decision === 'accept' ? 'done' : 'active';
        log(task, (action.decision === 'accept' ? '验收通过 · ' : '退回补充 · ') + note);
        if (task.status === 'done') enableHandoff(task.id, true);
        break;
      case 'draft-task-deliverable': {
        requireValue(task && canAccess(state, actor, task.project) && (task.owner === actor || manages(state, actor, task.project)), '当前账号没有任务物料权限');
        requireValue(['active', 'handoff'].includes(task.status), '任务状态不允许建立物料草稿');
        const options = deliverableOptions(task);
        const type = requireValue(options[action.deliverableType] && action.deliverableType, '该任务没有此类交付物');
        state.deliverables ||= [];
        const title = options[type];
        const text = deliverableTemplate(projectFor(state, task.project), task, type, title);
        const latest = state.deliverables.filter(item => item.task === task.id && item.type === type)
          .sort((left, right) => right.version - left.version)[0];
        if (latest?.status === 'draft' && latest.text === text) return previous;
        const version = Math.max(0, ...state.deliverables.filter(item => item.task === task.id && item.type === type).map(item => item.version)) + 1;
        state.deliverables.push({ id: nextId(state, 'deliverable'), project: task.project, task: task.id, type, title,
          version, status: 'draft', text, createdAt: at, createdBy: actor });
        break;
      }
      case 'review-task-deliverable': {
        const item = (state.deliverables || []).find(entry => entry.id === action.id);
        const itemTask = state.tasks.find(entry => entry.id === item?.task && entry.project === item?.project);
        requireValue(item && itemTask && canAccess(state, actor, item.project) &&
          (reviewerForTask(state, itemTask) === actor || manages(state, actor, item.project)), '当前账号没有物料审阅权限');
        if (item.status === 'reviewed') return previous;
        requireValue(item.status === 'draft', '该物料不是待审阅草稿');
        item.status = 'reviewed';
        item.reviewedAt = at;
        item.reviewedBy = actor;
        item.reviewNote = note;
        break;
      }
      case 'report-blocker': {
        ownTask();
        requireValue(note, '请说明卡在哪里');
        requireValue(task.status === 'active', '该任务当前无法报告卡点');
        requireValue(!action.owner || projectFor(state, task.project).members.includes(action.owner), '处理人不在项目范围');
        requireValue(date(action.due) && action.due >= day, '请选择有效处理期限');
        const duplicate = state.blockers.find(item => item.task === task.id && item.status !== 'resolved' && item.note === note);
        if (duplicate) return previous;
        const dependency = state.tasks.find(item => item.dependsOn === task.id);
        const newBlocker = {
          id: nextId(state, 'blocker'), task: task.id, project: task.project, reporter: actor, owner: action.owner || '',
          verifier: dependency?.owner || projectFor(state, task.project).owner,
          note, due: action.due, evidence: clean(action.evidence), status: 'open', escalated: false,
        };
        log(newBlocker, newBlocker.owner ? '已分配处理人' : '已转项目负责人分派');
        state.blockers.push(newBlocker);
        feed(task, task.title + ' · 卡点：' + note, '待办记录', clean(action.evidence));
        break;
      }
      case 'manage-blocker': {
        requireValue(blocker && manages(state, actor, blocker.project), '当前账号没有协调权限');
        requireValue(blocker?.status === 'open', '当前卡点无法调整');
        requireValue(projectFor(state, blocker.project).members.includes(action.owner), '请选择项目内处理人');
        requireValue(date(action.due) && action.due >= day, '请选择有效处理期限');
        const affected = blockTask();
        const start = affected.start || projectFor(state, affected.project).created;
        requireValue(!action.taskDue || date(action.taskDue) && action.taskDue >= day && action.taskDue >= start,
          '任务截止不能早于今天或计划开始日期');
        requireValue(note, '请记录分派或调整原因');
        Object.assign(blocker, { owner: action.owner, due: action.due, escalated: false });
        if (action.taskDue && affected.due !== action.taskDue) {
          log(affected, `调整截止：${affected.due} → ${action.taskDue} · ${note}`);
          affected.due = action.taskDue;
        }
        log(blocker, note);
        break;
      }
      case 'simulate-overdue':
        requireValue(blocker && manages(state, actor, blocker.project), '当前账号没有协调权限');
        requireValue(blocker?.status === 'open', '当前卡点无法升级');
        if (blocker.escalated) return previous;
        blocker.escalated = true;
        log(blocker, '已模拟处理超期并升级给直属主管');
        break;
      case 'resolve-blocker':
        requireValue(blocker?.status === 'open' && blocker.owner === actor, '只有当前处理人有权限提交处理结果');
        requireValue(note, '请填写处理结果');
        Object.assign(blocker, { status: 'verify', resolution: note });
        log(blocker, '提交复核 · ' + note);
        break;
      case 'reject-resolution':
      case 'verify-blocker': {
        requireValue(blocker?.status === 'verify' && blocker.verifier === actor, '只有指定复核人有权限处理');
        requireValue(note, '请填写复核结果');
        if (action.type === 'reject-resolution') {
          blocker.status = 'open';
          log(blocker, '复核退回 · ' + note);
          break;
        }
        blocker.status = 'resolved';
        log(blocker, '复核通过 · ' + note);
        const remaining = state.blockers.some(item => item.task === blocker.task && item.status !== 'resolved');
        if (!remaining) enableHandoff(blocker.task);
        feed(blockTask(), blockTask().title + ' · 卡点已解除：' + note, '处理记录');
        break;
      }
      case 'accept-task':
        ownTask();
        requireValue(task.status === 'handoff', '该任务当前无需接手');
        task.status = 'active';
        log(task, '已确认接手');
        feed(task, task.title + ' · 已确认接手', '待办记录');
        break;
      case 'save-report':
      case 'submit-report': {
        requireValue(canWork(state, actor), '当前账号没有日报权限');
        const currentWorkDate = reportWorkDate(at);
        const savedDate = state.drafts[actor]?.workDate;
        const workDate = date(savedDate) && action.workDate === savedDate && savedDate <= currentWorkDate ? savedDate : currentWorkDate;
        requireValue(!action.workDate || action.workDate === workDate, '日报日期已变化，请返回日报页重新确认');
        const prior = reportForDate(state, actor, workDate);
        if (prior && !action.revise) return previous;
        if (action.revise) requireValue(prior, '这一天尚未提交日报，请返回后提交');
        const rows = Array.isArray(action.rows) ? action.rows.slice(0, 35).map((row, index) => {
          requireValue(canAccess(state, actor, row.project), '请确认每条日报的项目归属');
          const linked = state.tasks.find(item => item.id === row.task && item.project === row.project);
          const attachments = reportAttachments(row.attachments);
          return {
            id: clean(row.id, 80) || 'manual-' + index, project: row.project, task: linked?.id || '',
            text: clean(row.text), source: clean(row.source, 50) || '人工补充', details: clean(row.details),
            ...(attachments.length ? { attachments } : {}),
          };
        }) : [];
        if (action.type === 'save-report') {
          state.drafts[actor] = { workDate, rows, seen: state.feed.filter(item => item.actor === actor).map(item => item.id) };
          break;
        }
        requireValue(rows.length && rows.every(row => row.text || row.attachments?.length), '请为每条进展填写文字或附件后再提交');
        if (prior && JSON.stringify(prior.rows) === JSON.stringify(rows)) return previous;
        const submitted = { author: actor, at, workDate, version: (prior?.version || 0) + 1, rows,
          previous: prior ? [...(prior.previous || []), { version: prior.version, rows: prior.rows, at: prior.at }] : [] };
        const latest = state.reports[actor];
        if (latest && latest.workDate !== workDate) {
          const history = ((state.reportHistory ||= {})[actor] ||= {});
          if (latest.workDate < workDate) {
            history[latest.workDate] = latest;
            state.reports[actor] = submitted;
          } else {
            history[workDate] = submitted;
          }
        } else {
          state.reports[actor] = submitted;
        }
        delete state.drafts[actor];
        break;
      }
      case 'save-recording': {
        requireValue(canWork(state, actor), '当前账号没有录音权限');
        const project = action.project || pilotId;
        requireValue(projectFor(state, project)?.members.includes(actor), '请选择你参与的项目');
        const title = requireValue(clean(action.title, 70), '请填写会议名称');
        state.meetings.unshift({ id: nextId(state, 'recording'), project, title, author: actor, at,
          seconds: Math.max(1, Number(action.seconds) || 1), status: action.fail ? 'failed' : 'draft', audio: clean(action.audio, 125), audioKey: clean(action.audioKey, 80) });
        break;
      }
      case 'retry-recording':
        requireValue(meeting?.status === 'failed', '当前录音无须重试');
        meeting.status = 'draft';
        break;
      case 'publish-meeting': {
        requireValue(meeting, '当前账号没有发布权限');
        if (meeting.status === 'published') return previous;
        requireValue(meeting.status === 'draft', '请先完成转写');
        const summary = requireValue(clean(action.summary), '请补充会议纪要');
        const title = clean(action.action, 70);
        Object.assign(meeting, { status: 'published', publishedAt: at, summary });
        if (!title) break;
        const owner = requireValue(projectFor(state, meeting.project).members.find(id => id === action.owner), '请选择行动项负责人');
        requireValue(date(action.due) && action.due >= day, '请选择有效截止日期');
        const linked = action.task ? requireValue(task?.project === meeting.project, '请选择当前项目的任务') && task : null;
        if (linked) requireValue(linked.owner === owner, '请选择与已有任务一致的负责人');
        const target = linked || {
          id: nextId(state, 'meeting-task'), project: meeting.project, title, owner, due: action.due, baseline: action.due,
          outcome: title, status: 'active', events: [], evidence: [],
        };
        if (!linked) state.tasks.push(target);
        target.evidence.push({ id: meeting.id, title: meeting.title, time: '00:00' });
        Object.assign(meeting, { action: title, task: target.id, owner, due: action.due });
        state.feed.push({ id: nextId(state, 'update'), actor: owner, project: meeting.project, task: target.id,
          text: '会议确认 · ' + title, source: '会议纪要', details: meeting.title + ' · 00:00', at });
        break;
      }
      case 'send-brief':
        mustManage();
        requireValue(note, '请先填写需要上报的事项');
        state.brief = { note, at, blockers: forActor(state, actor, at).queue.length, reports: Object.keys(state.reports).length };
        break;
      case 'publish-project-brief': {
        const projectId = action.project;
        const project = projectFor(state, projectId);
        const bounds = periodBounds(action.period);
        requireValue(project && bounds && canAccess(state, actor, projectId), '项目或汇报周期无效');
        const briefKey = `${projectId}:${action.period}`;
        const chain = state.projectBriefs?.[briefKey] || { project: projectId, period: action.period, stage: 'supervisor', entries: [] };
        const append = (role, snapshot, extra = {}) => chain.entries.push({ role, actor, at, note, ...extra,
          ...(snapshot ? { snapshot: structuredClone(snapshot) } : {}) });
        if (manages(state, actor, projectId)) {
          requireValue(chain.stage === 'supervisor', '当前汇报尚未退回主管，不能重复上报');
          requireValue(note, '请填写本期汇报说明');
          const sources = briefSources(state, projectId, bounds);
          const snapshot = { sources, reportCount: reportCount(sources),
            meetingCount: sources.filter(item => item.type === 'meeting').length, blockerCount: sources.filter(item => item.type === 'blocker').length };
          append('supervisor', snapshot);
          chain.stage = 'department';
        } else if (actor === roles.department) {
          requireValue(chain.stage === 'department', '主管尚未上送本期汇报');
          requireValue(note, '请填写部门建议');
          append('department');
          chain.stage = 'executive';
        } else if (actor === roles.executive) {
          requireValue(chain.stage === 'executive', '部门尚未提交本期建议');
          requireValue(['approve', 'adjust', 'return'].includes(action.decision) && note, '请选择领导处理意见并填写说明');
          append('executive', null, { decision: action.decision });
          chain.stage = action.decision === 'return' ? 'supervisor' : 'complete';
        } else {
          throw new Error('当前账号没有本期汇报权限');
        }
        state.projectBriefs ||= {};
        state.projectBriefs[briefKey] = chain;
        break;
      }
      default:
        throw new Error('未知演示操作');
    }
    return state;
  }

  globalThis.projectAgentPilot = {
    roles, people, pilotId, existingId, journeyId, journeySteps, caseTasks, key, seed, extendJourney, apply, forActor, projectBrief, briefPeriod, deliverableOptions, taskDeliverables, reportRows, canAccess, manages, nameForProject, blockerLabel, taskLabel,
    localDay, shiftDay, taskRole, assignedRoles, reviewerForTask, mobileWork, projectProgress, taskProgressStatus,
    reportWorkDate, reportForDate, personalReports, collectedReportCase,
  };
})();
