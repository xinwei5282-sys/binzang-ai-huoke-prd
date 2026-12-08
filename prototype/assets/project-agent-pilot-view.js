(() => {
  'use strict';

  const demo = globalThis.projectAgentPilot;
  const caseOnly = globalThis.projectAgentMeetingCaseOnly === true;
  const staticPreview = Boolean(globalThis.projectAgentStaticRequest);
  const previewRequest = (path, options) => staticPreview && !options?.method ? globalThis.projectAgentStaticRequest(path) : fetch(path, options);
  const { roles, people, pilotId, existingId } = demo;
  const icons = {
    tasks: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
    report: '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7"/>',
    record: '<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6"/>',
    project: '<path d="M3 7h7l2 2h9v10H3zM3 7V5h7l2 2h8"/>',
    next: '<path d="m9 6 6 6-6 6"/>',
    back: '<path d="m15 6-6 6 6 6"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
  };
  const icon = name => '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">' + icons[name] + '</svg>';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const person = id => people[id]?.name || '待分派';
  const shortDate = value => value ? value.slice(5).replace('-', ' 月 ') + ' 日' : '待确认';
  const fullDate = value => value.slice(0, 4) + ' 年 ' + shortDate(value);
  const stamp = value => value ? new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Shanghai' }).format(new Date(value)) : '';
  const stateRoot = () => document.querySelector('#projectAgentMobile');
  const day = () => demo.localDay();
  const btn = (text, action, id = '', primary = false) => '<button type="button" class="btn' + (primary ? ' pri' : '') + '" data-pa="' + action + '"' + (id ? ' data-ref="' + escape(id) + '"' : '') + '>' + text + '</button>';
  const chip = (text, kind = 'neutral') => '<span class="pa-chip pa-' + kind + '">' + escape(text) + '</span>';
  const input = (label, name, value = '', type = 'text', required = true, min = '') => '<label class="pa-field"><span>' + label + '</span><input class="inp" name="' + name + '" type="' + type + '" value="' + escape(value) + '"' + (required ? ' required' : '') + (min ? ' min="' + min + '"' : '') + '></label>';
  const area = (label, name, value = '', placeholder = '', required = true) => '<label class="pa-field"><span>' + label + '</span><textarea class="inp" name="' + name + '" placeholder="' + escape(placeholder) + '" rows="3" maxlength="500"' + (required ? ' required' : '') + '>' + escape(value) + '</textarea></label>';
  const select = (label, name, options, value, required = true) => '<label class="pa-field"><span>' + label + '</span><select class="inp" name="' + name + '"' + (required ? ' required' : '') + '>' + Object.entries(options).map(([id, title]) =>
    '<option value="' + escape(id) + '"' + (id === value ? ' selected' : '') + '>' + escape(title) + '</option>').join('') + '</select></label>';
  const empty = title => '<div class="pa-empty"><strong>' + escape(title) + '</strong></div>';
  const submitButton = title => '<button class="btn pri" type="submit">' + title + '</button>';
  const footer = (title, secondary = '') => '<div class="pa-actions">' + secondary + submitButton(title) + '</div>';
  const form = (action, ref, content) => '<form class="pa-form" data-pa-form="' + action + '" data-ref="' + escape(ref || '') + '">' +
    content + (action === 'submit-report' ? '' : '<p class="pa-form-error" data-pa-error role="alert" hidden></p>') + '</form>';
  const projectOptions = (state, actor, includeLegacy = false) => Object.fromEntries([
    ...state.projects.filter(project => demo.canAccess(state, actor, project.id)).map(project => [project.id, project.name]),
    ...(includeLegacy && demo.canAccess(state, actor, existingId) ? [[existingId, demo.nameForProject(state, existingId)]] : []),
  ]);
  const memberOptions = (state, project) => Object.fromEntries((state.projects.find(item => item.id === project)?.members || []).map(id => [id, person(id)]));
  const taskBy = (state, id) => state.tasks.find(task => task.id === id);
  const openBlockers = (state, id) => state.blockers.filter(item => item.task === id && item.status !== 'resolved');
  const projectTitle = (state, id) => demo.nameForProject(state, id);

  let bridge;
  let mobile = false;
  let actor = roles.employee;
  let reportPeriod = '';
  const briefDrafts = new Map();
  let panel = 'tasks';
  let ref = '';
  let back = null;
  let projectTab = 'overview';
  let reportEditing = '';
  let reportInvalid = '';
  let reportEdits = null;
  let reportEditDate = '';
  let reportHistoryDate = '';
  let reportRevision = false;
  let reportProjectPicker = false;
  let notices = '';
  let desktopDetail = null;
  let memoryState;
  let recording = null;
  let ticker = null;
  let audioUrl = '';
  let attachmentUrl = '';
  let writingAttachments = 0;
  const sampleAudio = 'assets/demo/project-agent-meeting-sample.mp3';

  function localRecord(storeName, key, file) {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('project-agent-pilot-audio', 2);
      request.onupgradeneeded = () => {
        const database = request.result;
        for (const name of ['recordings', 'report-files']) {
          if (!database.objectStoreNames.contains(name)) database.createObjectStore(name);
        }
      };
      request.onerror = () => reject(new Error('无法读取本地文件'));
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction(storeName, file ? 'readwrite' : 'readonly');
        const store = transaction.objectStore(storeName);
        const operation = file ? store.put(file, key) : store.get(key);
        transaction.oncomplete = () => { database.close(); resolve(operation.result); };
        transaction.onabort = transaction.onerror = () => { database.close(); reject(new Error('无法保存或读取本地文件')); };
      };
    });
  }

  async function loadPlayer(scope) {
    const player = scope.querySelector('[data-pa-player]');
    if (!player?.dataset.audioKey) return;
    try {
      const file = await localRecord('recordings', player.dataset.audioKey);
      if (!player.isConnected || (scope instanceof HTMLDialogElement && !scope.open)) return;
      if (!file) throw new Error('本地录音不可用');
      audioUrl = URL.createObjectURL(file);
      player.src = audioUrl;
    } catch {
      if (!player.isConnected) return;
      const source = player.closest('.pa-source-audio');
      source.querySelector('[data-pa="play-evidence"]')?.remove();
      player.replaceWith('当前浏览器找不到原录音，会议纪要仍可查看。');
    }
  }

  const grants = window.projectGrant;
  const hasFeature = key => grants.allows(grants.pilot, key);
  function requireFeature(key) {
    if (!hasFeature(key)) throw new Error('本企业未开通' + grants.catalog.find(([id]) => id === key)[1] + '。');
  }
  function requireOperation(action, values = {}) {
    requireFeature('base');
    if (['start-record','upload-record','finish-record','save-recording','retry-recording','publish-meeting'].includes(action)) requireFeature('extract');
    if (action === 'publish-meeting' && String(values.action || '').trim()) requireFeature('write');
  }
  function assistantTools(account) {
    const info = [];
    const view = demo.forActor(read(), account);
    if (hasFeature('analysis')) {
      const late = view.tasks.filter(task => task.due && task.due < day() && task.status !== 'done');
      info.push('<details><summary>项目经营分析</summary><p>当前可见任务 ' + view.tasks.length + ' 项，已完成 ' +
        view.tasks.filter(task=>task.status==='done').length + ' 项，逾期未完成 ' + late.length + ' 项。</p></details>');
    }
    if (hasFeature('report')) {
      const own = view.tasks.filter(task=>task.owner===account);
      info.push('<details><summary>日报辅助 · 查看草稿</summary><p>' + (own.length ? own.slice(0,4).map(task =>
        escape(task.title) + '（' + (task.status==='done'?'已完成':'待跟进') + '）').join('、') : '当前账号没有可用于整理日报的任务。') + '</p></details>');
    }
    return info.length ? '<div class="pa-granted-tools">' + info.join('') + '</div>' : '';
  }
  window.addEventListener('storage', event => {
    if ((event.key===null || event.key===grants.prefix+grants.pilot) && new URLSearchParams(location.search).get('review')?.startsWith('project-agent-')) location.reload();
  });

  function read() {
    const raw = localStorage.getItem(demo.key);
    if (raw) {
      try { return demo.extendJourney(JSON.parse(raw)); } catch { /* Invalid demo store can be reseeded. */ }
    }
    return memoryState ||= demo.seed();
  }
  function act(type, values = {}, account = mobile ? actor : bridge.account()) {
    requireOperation(type, values);
    const projectCreation = type === 'create-project' && bridge?.canCreateProject ?
      { allowed: bridge.canCreateProject(account), members: bridge.projectCreationMembers() } : undefined;
    const state = demo.apply(read(), { actor: account, type, ...values }, projectCreation);
    localStorage.setItem(demo.key, JSON.stringify(state));
    bridge?.sync?.(state);
    return state;
  }
  function row(title, secondary, action, id, end = '') {
    return '<button type="button" class="pa-row" data-pa="' + action + '" data-ref="' + escape(id) + '"><span><b>' + escape(title) +
      '</b><span class="pa-muted">' + escape(secondary) + '</span></span><span class="pa-row-end">' + end + icon('next') + '</span></button>';
  }
  function section(title, body, sub = '') {
    return '<section class="pa-section"><header class="pa-section-head"><h2>' + title + '</h2>' + sub + '</header>' + body + '</section>';
  }
  function heading(title, subtitle, inner = false, action = '') {
    return '<header class="pa-page-head">' + (inner ? '<button type="button" class="pa-back btn gho" data-pa="back" aria-label="返回">' + icon('back') + '</button>' : '') +
      '<div><h1 tabindex="-1" data-pa-heading>' + title + '</h1>' + (subtitle ? '<p>' + subtitle + '</p>' : '') + '</div>' + action + '</header>';
  }
  function referenceArt(name) {
    return '<img class="pa-ref-art pa-ref-art-' + name + '" src="assets/demo/meeting-workbench/' + name + '.png" alt="">';
  }

  function referenceStats(items) {
    return '<dl class="pa-ref-stats" style="--pa-stat-count:' + items.length + '">' + items.map(([label, value, symbol, tone]) =>
      '<div class="pa-ref-stat pa-ref-' + (tone || 'violet') + '">' +
      (symbol ? '<span class="pa-ref-stat-icon">' + icon(symbol) + '</span>' : '') +
      '<dt>' + escape(label) + '</dt><dd>' + escape(value) + '</dd></div>').join('') + '</dl>';
  }

  function referenceHeading(title, subtitle, art, action = '') {
    return '<div class="pa-ref-heading">' + heading(title, subtitle, false, action) + (art ? referenceArt(art) : '') + '</div>';
  }

  function switchPanel(next, id = '', nested = false, tab = 'overview') {
    if (panel === 'report' && reportEdits) reportEdits = digestRows(stateRoot());
    if (nested) {
      const trigger = document.activeElement?.closest('[data-pa]');
      back = { panel, ref, back, projectTab, scroll: window.scrollY, trigger: trigger?.dataset.pa, triggerRef: trigger?.dataset.ref };
    }
    else back = null;
    panel = next;
    ref = id;
    projectTab = tab;
    renderMobile();
    stateRoot().querySelector('[data-pa-heading]')?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  const supervisor = account => account === roles.supervisor;
  const manager = account => supervisor(account) || account === roles.projectLead;
  const leader = account => [roles.department, roles.executive].includes(account);
  const workflowActor = account => caseOnly && account === roles.executive ? 'leader' : manager(account) ? 'manager' : account === roles.business ? 'business' :
    account === roles.sales ? 'presales' : account === roles.product ? 'product' : account === roles.tester ? 'qa' : 'staff';
  const hasMultipleRoles = assignments => new Set([...assignments.values()].flatMap(roles => [...roles])).size > 1;

  function taskRow(state, task, inProject = false) {
    const progress = demo.taskProgressStatus(state, task);
    const blocked = progress === 'blocked';
    const overdue = task.due && task.due < day() && !['done', 'waiting'].includes(task.status);
    const showRole = manager(actor) || leader(actor) || demo.assignedRoles(state, actor).get(task.project)?.size > 1;
    const role = showRole ? demo.taskRole(task) : '';
    const context = !inProject ? projectTitle(state, task.project) : '';
    const status = overdue && progress === 'active' ? '已超期' :
      (inProject || progress !== 'active') ? demo.taskLabel({ status: progress }) : '';
    const tone = blocked || overdue ? 'warn' : task.status === 'done' ? 'ok' : 'neutral';
    return '<button type="button" class="pa-row pa-task-row" data-pa="task" data-ref="' + escape(task.id) +
      '"><span><b>' + escape(task.title) + '</b>' +
      (role ? '<span class="pa-task-role">' + escape(role) + '</span>' : '') +
      '</span><span class="pa-row-end"><span class="pa-task-due">' +
      (task.due ? '<time datetime="' + escape(task.due) + '" aria-label="' + escape(shortDate(task.due) + ' 截止') + '">' +
        escape(shortDate(task.due).replaceAll(' ', '')) + '</time>' : '') +
      (status ? chip(status, tone) : '') + '</span>' + icon('next') + '</span>' +
      (context ? '<span class="pa-task-project">' + escape(context) + '</span>' : '') + '</button>';
  }
  function blockerRow(state, item, desktop = false) {
    const task = taskBy(state, item.task);
    const handler = item.status === 'verify' ? person(item.verifier) + '复核' : item.owner && person(item.owner) + '处理';
    const context = [projectTitle(state, item.project), task?.title, handler, shortDate(item.due)].filter(Boolean);
    return row(item.note, context.join(' · '), desktop ? 'desk-blocker' : 'blocker', item.id,
      chip(demo.blockerLabel(item), item.status === 'resolved' ? 'ok' : 'warn'));
  }

  function workFocus(state, focus) {
    if (!focus || focus.kind === 'task') return '';
    const { item, kind } = focus;
    const blocker = kind === 'blocker';
    const context = [projectTitle(state, item.project), blocker ? taskBy(state, item.task)?.title : demo.taskRole(item)]
      .filter(Boolean).join(' · ');
    const status = blocker ? demo.blockerLabel(item) : demo.taskLabel(item);
    const action = blocker ? (!item.owner ? '去分派' : item.status === 'verify' ? '去复核' : '查看卡点') :
      kind === 'review' ? '查看交付' : '查看交接';
    return '<section class="pa-work-focus"><div><header class="pa-focus-head">' +
      chip(status, blocker ? 'warn' : 'neutral') + '</header><h2>' + escape(blocker ? item.note : item.title) + '</h2>' +
      '<p class="pa-focus-context">' + escape(context) + '</p></div>' +
      btn(action, blocker ? 'blocker' : 'task', item.id, true) + '</section>';
  }

  function projectProgressRows(state, view) {
    const projects = view.projects.map(project => demo.projectProgress(state, actor, project.id));
    const existing = bridge.existingProgress(state, actor);
    if (existing) projects.push(existing);
    return projects.map(project =>
      '<button type="button" class="pa-row pa-project-progress-row" data-pa="mobile-project" data-ref="' +
        escape(project.id) + '"><span><b>' + escape(project.name) + '</b>' + progressLine(project) +
        '</span><span class="pa-row-end">' + progressStatus(project) + icon('next') + '</span></button>'
    ).join('');
  }

  function progressStatus(project) {
    if (project.status) return chip(project.status, 'warn');
    if (project.blocked) return chip('有卡点', 'warn');
    if (!project.total) return '';
    return project.completed === project.total ? chip('已完成', 'ok') : chip('进行中');
  }

  function progressLine(project) {
    if (!project.total) return '<span class="pa-muted">暂无进度记录</span>';
    const stage = project.stages.find(item => item.status !== 'done');
    return '<span class="pa-muted">已完成 ' + project.completed + '/' + project.total + ' ' + project.unit +
      (stage ? ' <span class="pa-progress-current">· ' + escape(stage.name) + '待完成</span>' : '') + '</span>' +
      '<progress class="pa-project-meter" aria-hidden="true" value="' + project.completed + '" max="' + project.total + '"></progress>';
  }

  function mobileMeetingTaskRows(projectOnly = false) {
    const tasks = bridge.mobileMeetingTasks?.(actor).filter(task => !projectOnly || task.projectId) || [];
    if (!tasks.length) return '';
    return section(projectOnly ? '本机项目待办' : '会议待办', tasks.map(task => '<button type="button" class="pa-row" data-act="open-work-task-detail" data-task-id="' +
      escape(task.id) + '"><span><b>' + escape(task.title) + '</b><span class="pa-muted">' +
      escape([task.projectName || '独立事项', task.dueAt ? '截止 ' + task.dueAt : ''].filter(Boolean).join(' · ')) +
      '</span></span>' + icon('next') + '</button>').join(''));
  }

  function unassignedMeetingActions(meeting) {
    return meeting.actionItems.filter(item => !item.confirmed).length;
  }

  function taskHome(state, view) {
    if (caseOnly) return referenceHeading(manager(actor) ? '待处理' : leader(actor) ? '待办' : '我的待办',
      '聚焦关键任务，高效推进项目', '') + mobileMeetingTaskRows() + '<div data-pa-meeting-tasks></div>';

    const { focus, actions, tasks } = demo.mobileWork(state, view, actor);
    const actionRows = actions.map(({ kind, item }) => kind === 'blocker' ? blockerRow(state, item) : taskRow(state, item)).join('');
    const related = view.blockers.filter(item => [item.reporter, item.owner, item.verifier].includes(actor));
    const actionable = view.queue.filter(item => item.owner === actor || item.verifier === actor ||
      (!item.owner && demo.manages(state, actor, item.project)));
    const open = related.filter(item => !actionable.includes(item) && item.status !== 'resolved');
    const past = related.filter(item => item.status === 'resolved');
    const personal = (focus?.kind === 'task' ? [focus.item, ...tasks] : tasks);
    const ready = personal.filter(task => task.status === 'active' && !openBlockers(state, task.id).length);
    const waiting = personal.filter(task => !ready.includes(task));
    const renderTasks = list => list.map(task => taskRow(state, task)).join('');
    const live = liveReportEnabled();
    const today = day();
    const weekday = new Intl.DateTimeFormat('zh-CN', { weekday: 'long', timeZone: 'Asia/Shanghai' })
      .format(new Date(today + 'T12:00:00+08:00'));
    const personalCount = actions.length + ready.length + Number(!!focus && focus.kind !== 'task');
    const hero = '<header class="pa-inbox-hero"><div class="pa-inbox-date"><time datetime="' + today + '">' +
      shortDate(today) + ' · ' + weekday + '</time></div><h1 tabindex="-1" data-pa-heading>' +
      (manager(actor) ? '待处理' : '我的待办') + '</h1>' +
      '<dl class="pa-inbox-stats">' +
      (live ? '<div><dt>分派给我</dt><dd data-pa-count="assigned">–</dd></div>' : '') +
      (!live || personalCount ? '<div><dt>项目待办</dt><dd>' + personalCount + '</dd></div>' : '') +
      (live ? '<div><dt>会议待办</dt><dd data-pa-count="meeting">–</dd></div>' :
        '<div><dt>正在跟进</dt><dd>' + open.length + '</dd></div>') + '</dl></header>';
    return hero + '<div class="pa-work-home">' + mobileMeetingTaskRows() +
      workFocus(state, focus) +
      (actionRows || ready.length ? section('待处理任务', actionRows + renderTasks(ready)) : !focus ? '<p class="pa-empty pa-work-empty">暂无待处理任务</p>' : '') +
      (live ? '<div data-pa-personal-native' + (!personalCount ? ' data-pa-feature-assigned' : '') + '></div><div data-pa-meeting-tasks></div>' : '') +
      (waiting.length ? section('等待推进', renderTasks(waiting)) : '') +
      (open.length ? section('正在跟进', open.map(item => blockerRow(state, item)).join('')) : '') +
      (past.length ? '<details class="pa-resolved"><summary>已解决卡点 · ' + past.length + '</summary>' +
        past.map(item => blockerRow(state, item)).join('') + '</details>' : '') + '</div>';
  }

  function trace(events) {
    return events?.length ? '<ol class="pa-timeline">' + [...events].reverse().map(event =>
      '<li><b>' + escape(event.text) + '</b><small>' + escape(person(event.actor)) + ' · ' + stamp(event.at) + '</small></li>').join('') + '</ol>' :
      empty('暂无处理记录');
  }

  function taskDetail(state, view) {
    const task = view.tasks.find(item => item.id === ref);
    if (!task) return heading('任务不可用', '该任务已移除或超出当前账号范围。', true);
    return heading(escape(task.title), escape(projectTitle(state, task.project)), true) + taskContent(state, task, view, actor);
  }

  function taskContent(state, task, view, account, desktop = false) {
    const blocks = view.blockers.filter(item => item.task === task.id);
    const progress = demo.taskProgressStatus(state, task);
    const canReview = task.status === 'review' && demo.reviewerForTask(state, task) === account;
    const role = demo.taskRole(task);
    const actions = canReview ? btn('核对任务结果', 'review-task', task.id, true) : task.owner === account ? (
      task.status === 'handoff' ? btn('确认接手', 'accept-task', task.id, true) :
      task.status === 'active' ? btn('报告卡点', 'report-blocker', task.id, true) +
        btn('反馈进展', 'task-update', task.id) +
        (desktop || progress === 'active' ? btn('提交结果', 'submit-result', task.id) : '') : ''
    ) : '';
    const canSchedule = desktop && task.status !== 'done' && demo.manages(state, account, task.project);
    const dependency = taskBy(state, task.dependsOn);
    const start = task.start || state.projects.find(project => project.id === task.project)?.created;
    return section('任务信息', (role || dependency ? '<p class="pa-paragraph">' +
        [role && '负责角色 · ' + escape(role), dependency && '前置确认 · ' + escape(dependency.title)].filter(Boolean).join('　') + '</p>' : '') +
      '<dl class="pa-grid"><div><dt>负责人</dt><dd>' + escape(person(task.owner)) + '</dd></div><div><dt>计划开始</dt><dd>' +
      shortDate(start) + '</dd></div><div><dt>当前截止</dt><dd>' + shortDate(task.due) + '</dd></div><div><dt>预期成果</dt><dd>' + escape(task.outcome) + '</dd></div></dl>',
        chip(demo.taskLabel({ status: progress }), progress === 'blocked' ? 'warn' : 'neutral')) +
      (actions || canSchedule ? '<div class="pa-actions pa-task-actions">' + actions +
        (canSchedule ? btn('改排期', 'schedule-task', task.id, !actions) : '') + '</div>' : '') +
      (blocks.length ? section('相关卡点', blocks.map(item => blockerRow(state, item, desktop)).join('')) : '') +
      (task.status === 'review' ? section('待确认交付', '<p class="pa-paragraph">确认人 · ' +
        escape(person(demo.reviewerForTask(state, task))) + '</p>') : '') +
      (task.evidence?.length ? section('会议依据', task.evidence.map(item => desktop
        ? '<div class="pa-evidence"><b>' + escape(item.title) + '</b><small> · ' + escape(item.time) + '</small></div>'
        : row(item.title, '会议纪要 · ' + item.time, 'recording-detail', item.id)).join('')) : '') +
      (desktop ? taskDeliverableSection(state, task, account) : '') +
      section('最近进展', trace(task.events));
  }

  function taskDeliverableSection(state, task, account) {
    const drafts = demo.taskDeliverables(state, account, task.project).filter(item => item.task === task.id);
    const canDraft = ['active', 'handoff'].includes(task.status) &&
      (task.owner === account || demo.manages(state, account, task.project));
    const actions = canDraft ? Object.entries(demo.deliverableOptions(task)).map(([type, title]) =>
      '<button class="btn sm" data-pa="draft-task-deliverable" data-ref="' + escape(task.id) +
      '" data-deliverable-type="' + escape(type) + '">生成' + escape(title) + '</button>').join('') : '';
    if (!drafts.length && !actions) return '';
    return section('任务交付物', (actions ? '<div class="pa-actions pa-deliverable-actions">' + actions + '</div>' : '') +
      [...drafts].reverse().map(item => row(item.title, 'v' + item.version, 'desk-deliverable', item.id,
        chip(item.status==='reviewed'?'已审阅':'待审阅', item.status==='reviewed'?'ok':'neutral'))).join(''));
  }

  function projectDeliverableRows(state, account, projectId) {
    return [...demo.taskDeliverables(state, account, projectId)].reverse().map(item => {
      const task = taskBy(state, item.task);
      return { stage: task?.stage || '项目交付', key: item.type, name: item.title,
        status: item.status === 'reviewed' ? '已审阅' : '待审阅', version: 'v' + item.version, source: task?.title || '',
        action: btn('查看草稿', 'desk-deliverable', item.id) };
    });
  }

  function archiveRecords(state, account, projectId) {
    const briefs = Object.values(state.projectBriefs || {}).filter(item => item.project === projectId)
      .map(item => demo.projectBrief(state, account, projectId, item.period)).filter(Boolean);
    return [
      ...briefs.flatMap(brief => brief.entries.filter(entry => entry.snapshot || entry.decision).map(entry => ({
        title: brief.period + ' · ' + (briefDecisions[entry.decision] || '主管上报'), summary: entry.note,
        ref: brief.period, kind: entry.decision ? 'report_decision' : 'report_submission', tab: entry.decision ? 'decisions' : 'reports',
      }))),
      ...demo.forActor(state, account).blockers.filter(item => item.project === projectId && item.status === 'resolved').map(item => ({
        title: '卡点已复核 · ' + item.note, summary: item.events.at(-1)?.text || '', ref: item.id,
        kind: 'report_verification', tab: 'overview',
      })),
      ...demo.taskDeliverables(state, account, projectId).filter(item => item.status === 'reviewed').map(item => ({
        title: item.title + ' · v' + item.version, summary: '已审阅草稿', ref: item.id, kind: 'approved-material', tab: 'stage',
      })),
      ...archivedMeetings(demo.forActor(state, account), projectId).map(item => ({
        title: item.title, summary: item.summary, ref: item.id, kind: 'project_meeting', tab: 'reports',
      })),
    ];
  }

  function relatedTasks(state, item) {
    const dependencies = state.tasks.filter(task => task.dependsOn === item.task);
    return dependencies.length ? dependencies.map(task => task.title).join('、') : '当前任务';
  }
  function blockerContent(state, item, account) {
    const task = taskBy(state, item.task);
    const management = demo.manages(state, account, item.project) && item.status === 'open';
    const controls = [];
    if (management) controls.push(btn('协调处理', 'manage-blocker', item.id, !item.owner || item.escalated));
    if (item.status === 'open' && item.owner === account) controls.push(btn('提交处理结果', 'resolve-blocker', item.id, !item.escalated));
    if (item.status === 'verify' && item.verifier === account) {
      controls.push(btn('确认已解决', 'verify-blocker', item.id, true), btn('退回补充', 'reject-resolution', item.id));
    }
    return section('处理信息', '<dl class="pa-grid"><div><dt>当前处理人</dt><dd>' + escape(person(item.owner)) +
      '</dd></div><div><dt>处理期限</dt><dd>' + shortDate(item.due) + '</dd></div><div><dt>影响任务</dt><dd>' + escape(relatedTasks(state, item)) +
      '</dd></div><div><dt>复核人</dt><dd>' + escape(person(item.verifier)) + '</dd></div></dl>', chip(demo.blockerLabel(item), item.status === 'resolved' ? 'ok' : 'warn')) +
      (controls.length ? '<div class="pa-actions pa-task-actions">' + controls.join('') + '</div>' : '') +
      section('来源与依据', '<div class="pa-evidence"><b>' + escape(task?.title) + ' · 员工报告</b><p>' + escape(item.evidence || item.note) + '</p><small>' + escape(person(item.reporter)) + '</small></div>') +
      section('处理记录', trace(item.events)) +
      (management && !item.escalated ? '<details class="pa-demo-controls"><summary>演示操作</summary>' +
        btn('模拟超期', 'simulate-overdue', item.id) + '</details>' : '');
  }
  function blockerDetail(state, view) {
    const item = view.blockers.find(entry => entry.id === ref);
    return item ? heading(escape(item.note), escape(projectTitle(state, item.project)), true) + blockerContent(state, item, actor) :
      heading('卡点不可用', '该卡点超出当前账号范围。', true);
  }

  const formNames = {
    'report-blocker': '报告卡点', 'task-update': '反馈进展', 'submit-result': '提交任务结果', 'manage-blocker': '协调处理',
    'resolve-blocker': '提交处理结果', 'verify-blocker': '确认已解决', 'reject-resolution': '退回补充', 'send-brief': '确认上报',
    'create-project': '创建轻量项目', 'review-task': '核对任务结果', 'schedule-task': '改排期',
    'publish-project-brief': '处理项目汇报',
  };
  function operationalForm(state, action, id, account) {
    const item = demo.forActor(state, account).blockers.find(entry => entry.id === id);
    const task = taskBy(state, item?.task || id);
    if (action === 'create-project') {
      const members = bridge?.projectCreationMembers?.();
      const options = members ? Object.fromEntries(members.map(id => [id, person(id)])) : memberOptions(state, pilotId);
      return form(action, '', input('项目名称', 'name') +
        select('项目负责人', 'owner', options, account) + input('首个任务', 'title') +
        select('任务负责人', 'taskOwner', options, roles.employee) +
        input('任务截止时间', 'due', demo.shiftDay(day(), 1), 'date', true, day()) +
        area('交付结果', 'outcome', '', '这个任务交什么，怎样算完成？') + footer('创建项目并派发'));
    }
    if (action === 'send-brief') return form(action, '', area('汇报内容', 'note', briefText(state, account)) + footer('确认并上报'));
    if (action === 'publish-project-brief') {
      const brief = demo.projectBrief(state, account, id, reportPeriod || demo.briefPeriod());
      if (!brief?.canAdvance) return empty('本期汇报无需你处理');
      const draftKey = mobile && brief.stage === 'executive'
        ? [account, id, brief.period, brief.entries.length].join(':') : '';
      const draft = draftKey ? briefDrafts.get(draftKey) : null;
      const decision = brief.stage === 'executive' ? select('决策', 'decision',
        mobile ? { '': '请选择处理结果', ...briefDecisions } : briefDecisions, draft?.decision ?? (mobile ? '' : 'approve')) : '';
      const title = mobile ? '<div class="pa-decision-context"><b>' + escape(brief.project.name) + '</b><span>' +
        escape(weekLabel(brief.period)) + '</span></div>' : '<p class="pa-form-context">' +
        escape(brief.project.name) + ' · ' + escape(brief.period) + '</p>';
      const latest = [...brief.entries].reverse().find(entry => entry.role === 'executive' && entry.decision === 'return');
      const context = latest && brief.stage === 'supervisor' ? '<p class="pa-form-context">退回意见 · ' + escape(latest.note) + '</p>' : '';
      const evidence = draftKey ? decisionEvidence(state, brief, account) : '';
      return form(action, id, '<input type="hidden" name="period" value="' + escape(brief.period) + '">' +
        (draftKey ? '<input type="hidden" data-pa-brief-draft value="' + escape(draftKey) + '">' : '') + title + context + evidence +
        decision + area(brief.stage === 'supervisor' ? '汇报说明' : '处理意见', 'note',
          draft?.note ?? (brief.stage === 'supervisor' ? briefCounts(brief) + '。' : '')) + footer(briefActions[brief.stage]));
    }
    if (!task || !demo.canAccess(state, account, task.project)) return empty('无权处理此事项');
    if (action === 'schedule-task') {
      if (!demo.manages(state, account, task.project) || task.status === 'done') return empty('无权调整排期');
      const start = task.start || state.projects.find(project => project.id === task.project)?.created;
      const downstream = state.tasks.filter(item => item.dependsOn === task.id && item.status !== 'done');
      return form(action, id, '<p class="pa-form-context">' + escape(task.title) + '</p>' +
        input('计划开始', 'start', start, 'date') +
        input('计划截止', 'due', task.due, 'date') +
        (downstream.length ? '<div class="pa-inline-note">影响后续任务 · ' + escape(downstream.map(item => item.title).join('、')) + '</div>' : '') +
        area('调整原因（选填）', 'note', '', '', false) + footer('保存排期', btn('取消', 'desk-task', id)));
    }
    if (action === 'review-task') return form(action, id,
      '<p class="pa-form-context">' + escape(task.title) + ' · ' + escape(task.events.at(-1)?.text) + '</p>' +
      select('确认结果', 'decision', { accept: '通过', return: '退回补充' }, 'accept') +
      area('依据', 'note', '', '填写验收依据或退回原因') + footer('确认处理'));
    if (action === 'report-blocker') return form(action, id,
      '<p class="pa-form-context">' + escape(task.title) + ' · ' + escape(projectTitle(state, task.project)) + '</p>' +
      area('卡点说明', 'note', '', '例如：客户评审时间未确认，开发排期可能顺延。') +
      select('处理人', 'owner', { '': '待项目负责人分派', ...memberOptions(state, task.project) }, '', false) +
      input('预计处理期限', 'due', day(), 'date', true, day()) +
      area('依据（选填）', 'evidence', '', '补充影响范围或说明从哪里发现', false) + footer('提交卡点'));
    if (action === 'manage-blocker' && item) return form(action, id,
      select('处理人', 'owner', memberOptions(state, task.project), item.owner || account) +
      input('处理期限', 'due', item.due < day() ? day() : item.due, 'date', true, day()) +
      input('任务新截止时间（选填）', 'taskDue', '', 'date', false, day()) +
      area('处理决定', 'note', '', '说明分派、协调或改期原因') + footer('确认并通知'));
    return form(action, id, area(action === 'task-update' ? '进展' : '说明', 'note', '', action === 'submit-result' ?
      '填写成果和可核对的链接或证据' : '填写具体结果或原因') + footer(formNames[action]));
  }
  const isImage = file => file.type?.startsWith('image/');
  function reportFileList(entry, editable = false) {
    const files = entry.attachments || [];
    if (!files.length) return '';
    return '<ul class="pa-file-list">' + files.map(file => '<li><span class="pa-file-kind">' + (isImage(file) ? '图片' : '文件') +
      '</span><button class="pa-file-link" type="button" data-pa="view-report-file" data-ref="' + escape(file.id) + '">' +
      escape(file.name) + '</button>' +
      (editable ? '<button class="btn gho" type="button" data-pa="remove-report-file" data-ref="' + escape(file.id) +
        '" aria-label="移除 ' + escape(file.name) + '">移除</button>' : '') + '</li>').join('') + '</ul>';
  }

  function reportEntry(item, index, options, projectName) {
    const editing = reportEditing === item.id;
    const files = item.attachments?.length || 0;
    const invalid = reportInvalid === item.id && !item.text?.trim() && !files;
    const meta = [item.source, files ? files + ' 个附件' : ''].filter(Boolean).join(' · ');
    const text = item.text?.trim() || (files ? '附件进展' : '待填写进展');
    const editControl = 'type="button" data-pa="edit-report-row" data-ref="' + escape(item.id) +
      '" aria-expanded="' + editing + '"';
    const assignment = '<header class="pa-report-progress-head"><div class="pa-report-project-label">' +
      (Object.keys(options).length > 1 ? select('归属项目', 'project-' + index, options, item.project) :
        '<strong>' + escape(projectName) + '</strong>') + '</div></header>';
    const title = editing ? '<div class="pa-report-editor-actions"><button class="btn gho pa-report-item-action" ' + editControl +
      '>收起编辑</button><button class="btn gho pa-report-delete" type="button" data-pa="remove-report-row" data-ref="' +
      index + '" aria-label="删除进展">删除</button></div>' :
      '<button class="pa-report-item" ' + editControl + '><span><b class="pa-report-item-text">' + escape(text) +
      '</b>' + (meta ? '<small>' + escape(meta) + '</small>' : '') + '</span><span class="pa-report-item-action">编辑</span></button>';
    const field = editing ? area('工作进展', 'line-' + index, item.text, '填写或用附件补充进展', false) :
      '<input type="hidden" name="line-' + index + '" value="' + escape(item.text) + '">';
    const editor = editing ? '<div class="pa-report-editor">' + title + field +
      (invalid ? '<p id="paReportRowError" class="pa-inline-error">此条进展需要文字或附件</p>' : '') +
      reportFileList(item, true) + '<div class="pa-actions pa-attach-tools">' +
      btn('添加文件或图片', 'choose-report-files', item.id) +
      '<input type="file" multiple hidden data-pa-report-files aria-label="添加文件或图片"></div>' +
      (item.details ? '<details class="pa-source"><summary>查看来源</summary><p>' + escape(item.details) + '</p></details>' : '') +
      '</div>' : field;
    return '<article class="pa-report-row' + (invalid ? ' pa-invalid' : '') + '" data-pa-row="' + index +
      '" data-report-row-key="' + escape(item.id) + '">' + assignment + (editing ? '' : title) + editor + '</article>';
  }

  function showReportEditor(id) {
    const entry = stateRoot().querySelector('[data-report-row-key="' + CSS.escape(id) + '"]');
    const field = entry?.querySelector('textarea');
    if (reportInvalid === id && field) {
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', 'paReportRowError');
    }
    field?.focus({ preventScroll: true });
    if (entry) {
      const bounds = entry.getBoundingClientRect();
      const footer = stateRoot().querySelector('.pa-sticky-action')?.getBoundingClientRect().top || innerHeight;
      if (bounds.top < 0 || bounds.bottom > footer) entry.scrollIntoView({ block: 'center' });
    }
  }

  const localReportWorkspace = globalThis.projectAgentUseLocalReports === true;
  const liveReportEnabled = () => hasFeature('report') && !leader(actor) &&
    ((staticPreview && !localReportWorkspace) || new URLSearchParams(location.search).get('meetingApi') === '1');

  const liveReportDraftKey = (date, account = actor) => 'pilot-live-report/' + (caseOnly ? 'meeting-case/' + account + '/' : '') + date;

  function setReportBadge(button, pending) {
    if (!button) return;
    button.querySelector('.pa-report-dot').hidden = !pending;
    if (pending) button.setAttribute('aria-label', '日报，有待确认内容');
    else button.removeAttribute('aria-label');
  }

  async function refreshLiveReportBadge(button) {
    if (!button) return;
    const date = day();
    let saved;
    try {
      saved = JSON.parse(sessionStorage.getItem(liveReportDraftKey(date)) || 'null');
    } catch { /* The draft is optional. */ }
    const manualPending = Boolean(saved?.manual?.length);
    setReportBadge(button, manualPending);
    if (caseOnly) {
      if (saved) return;
      const account = actor;
      try {
        const response = await previewRequest('/pilot/api/meeting-report-draft?actor=' + workflowActor(account));
        if (!response.ok) return;
        const { draft } = await response.json();
        if (button.isConnected && actor === account) setReportBadge(button, draft?.date === date && Boolean(draft.text));
      } catch { /* A draft can still be loaded from the report page. */ }
      return;
    }
    try {
      const response = await fetch('/pilot/api/codex-usage?date=' + encodeURIComponent(date));
      if (!response.ok) return;
      const data = await response.json();
      setReportBadge(button, manualPending || data.rows.some(row => !row.confirmed_hours));
    } catch { /* Keep any locally known pending draft. */ }
  }

  function liveReportHome() {
    if (caseOnly) return '<div data-live-report><div data-live-list-overview>' +
      referenceHeading('我的日报', '', '', '<button class="btn" type="button" data-live-history aria-expanded="false">筛选</button>') +
      '<div class="pa-report-history-filter" data-live-date-filter hidden><div class="pa-ref-tabs" aria-label="日报范围">' +
      [['all', '全部'], ['draft', '待提交'], ['submitted', '已提交']].map(([key, label]) =>
        '<button type="button" data-live-report-filter="' + key + '" aria-pressed="' + (key === 'all') + '">' + label + '</button>').join('') +
      '</div>' + input('工作日期', 'live-date', day(), 'date') + '</div></div>' +
      '<form data-live-submit><div data-live-list-content><header class="pa-ref-list-heading"><div><h2>日报列表</h2><small data-live-date-label></small></div>' +
      '<button class="btn pri" type="button" data-live-add disabled>新增日报</button></header><span data-live-count hidden></span>' +
      '<button class="pa-section pa-live-daily pa-report-item" type="button" data-live-daily hidden>' +
      '<span><b data-live-daily-date></b><small data-live-daily-count></small></span><span class="pa-report-item-action">查看</span></button>' +
      '<div data-live-filter-empty hidden>' + empty('暂无符合条件的日报') + '</div></div>' +
      '<section class="pa-daily-report-page" data-live-daily-page hidden aria-labelledby="paDailyReportTitle">' +
      '<header><button class="btn gho" type="button" data-live-daily-back aria-label="返回日报列表">' + icon('next') + '返回</button>' +
      '<div class="pa-report-title-row"><h1 id="paDailyReportTitle" data-live-daily-title tabindex="-1"></h1>' +
      '<span class="pa-chip pa-warn" data-live-draft-status hidden>待提交</span></div></header>' +
      '<p class="pa-muted" data-live-status role="status" hidden></p>' +
      '<div data-live-published></div><div data-live-generated></div><div data-live-manual></div>' +
      '<button class="btn gho pa-report-add-progress" type="button" data-live-add-project disabled>补充项目</button>' +
      '<div class="pa-report-submit-actions"><button class="btn' + (staticPreview ? ' pri' : '') + '" type="button" data-live-save disabled>保存草稿</button>' +
      '<button class="btn pri" type="submit"' + (staticPreview ? ' hidden' : '') + ' disabled>提交日报</button></div></section></form></div>';
    const history = '<div class="pa-report-history-link"><button class="btn" type="button" data-live-history aria-expanded="false">历史日报</button></div>';
    return '<div data-live-report>' + heading('我的日报', '<span data-live-date-label></span>', false, history) +
      '<div class="pa-report-history-filter" data-live-date-filter hidden>' + input('查看工作日期', 'live-date', day(), 'date') + '</div>' +
      '<form data-live-submit><div class="pa-report-summarybar"><span data-live-count></span>' +
      '<button class="btn" type="button" data-live-add disabled>添加项目</button></div>' +
      '<p class="pa-muted" data-live-status role="status" hidden></p>' +
      '<div data-live-published></div><div data-live-generated></div><div data-live-manual></div>' +
      '<div class="pa-sticky-action"><div class="pa-report-submit-actions">' +
      '<button class="btn" type="button" data-live-save disabled>保存草稿</button>' +
      '<button class="btn pri" type="submit" disabled>确认并提交</button></div></div></form></div>';
  }

  function mountLiveReport(root) {
    if (!root) return;
    const find = key => root.querySelector('[data-live-' + key + ']');
    const date = root.querySelector('[name="live-date"]');
    const form = find('submit');
    const submit = form.querySelector('[type="submit"]');
    const add = find('add');
    const save = find('save');
    const historyToggle = find('history');
    const dateFilter = find('date-filter');
    const status = find('status');
    const generated = find('generated');
    const manual = find('manual');
    const published = find('published');
    let projects = [];
    let active = [];
    let loading = false;
    let loadedDate = '';
    let removedProgress = false;
    let reportTasks = [];
    const reportAccount = actor;

    async function request(path, body, unavailable) {
      const response = await previewRequest(path, body ? {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      } : undefined);
      if (response.status === 503 && unavailable) return unavailable;
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '日报服务暂不可用。');
      return result;
    }
    function setStatus(message) {
      status.textContent = message;
      status.hidden = !message;
    }
    function update() {
      date.disabled = loading;
      const pendingCount = active.length + manualValues().length;
      const count = pendingCount + published.childElementCount;
      find('count').textContent = count ? count + ' 条进展' : '暂无进展';
      find('date-label').textContent = shortDate(date.value) + ' · ' +
        (pendingCount ? '待确认' : published.childElementCount ? '已提交' : '待填写');
      add.disabled = loading || !date.value || !(projects.length || (caseOnly && reportTasks.some(task => task.project_hint)));
      save.disabled = loading || !date.value || (!active.length && !manual.childElementCount && !removedProgress);
      submit.disabled = staticPreview || loading || !date.value || !pendingCount;
      if (caseOnly) {
        find('add-project').disabled = add.disabled;
        add.hidden = Boolean(count || manual.childElementCount);
        const filter = root.querySelector('[data-live-report-filter][aria-pressed=true]')?.dataset.liveReportFilter;
        const visibleCount = filter === 'submitted' ? published.childElementCount : filter === 'draft' ? pendingCount : count;
        find('daily').hidden = !visibleCount && (filter === 'submitted' || !manual.childElementCount);
        const title = date.value ? fullDate(date.value) + ' 日报' : '日报详情';
        find('daily-date').textContent = title;
        find('daily-title').textContent = date.value ? shortDate(date.value) + ' 日报' : '日报详情';
        find('daily-count').textContent = count + ' 条进展';
        find('draft-status').hidden = !pendingCount;
        find('filter-empty').hidden = loading || !find('daily').hidden;
      }
      if (root.isConnected && loadedDate === day() && date.value === loadedDate) {
        setReportBadge(stateRoot().querySelector('[data-pa="nav-report"]'), Boolean(pendingCount));
      }
    }
    function reportCard(row, tasks) {
      const card = document.createElement('section');
      card.className = 'pa-section pa-report-group';
      const taskOptions = Object.fromEntries(tasks.map(task => [task.id, task.subject]));
      card.innerHTML = '<header class="pa-section-head"><h2>' + escape(row.project_name) + '</h2><span>1 条</span></header>' +
        '<details class="pa-report-row"><summary class="pa-report-item"><span><b data-live-preview>' +
        escape(row.notes.replace(/^- /, '')) + '</b><small>Codex 采集 · ' + escape(row.employee_name) +
        '</small></span><span class="pa-report-item-action">编辑</span></summary><div class="pa-report-editor">' +
        '<label class="pa-field"><span>工作进展</span><textarea class="inp" name="notes" rows="3" maxlength="3500" required>' +
        escape(row.notes) + '</textarea></label>' +
        select('关联任务', 'task', { '': '请选择关联任务', ...taskOptions }, '') +
        '<label class="pa-field"><span>实际投入（分钟）</span><input class="inp" name="minutes" type="number" min="1" max="1440" required></label></div></details>';
      card.querySelector('[name="task"]').value = '';
      const notes = card.querySelector('textarea');
      notes.oninput = () => { card.querySelector('[data-live-preview]').textContent = notes.value.replace(/^- /, ''); };
      generated.append(card);
      active.push({ row, card });
    }
    function showPublished(row) {
      const card = document.createElement('section');
      card.className = 'pa-section pa-report-group';
      const excerpt = row.body.split('\n').slice(1).find(line => line.trim())?.replace(/^- /, '') || row.body;
      card.innerHTML = '<header class="pa-section-head"><h2>' + escape(row.project_name) + '</h2><span>1 条</span></header>' +
        '<details class="pa-report-row"' + (caseOnly ? ' open' : '') + '><summary class="pa-report-item"><span><b>' + escape(excerpt) +
        '</b><small>Codex 采集 · 已提交</small></span><span class="pa-report-item-action">查看</span></summary>' +
        '<div class="pa-report-editor"><p class="pa-muted">' + escape(row.employee_name) + ' · ' + escape(row.task_name) +
        '</p><div class="pa-live-report-body">' + escape(row.body) + '</div></div></details>';
      published.append(card);
    }
    async function load({ openPending = false, chooseDraftDate = false } = {}) {
      if (!date.value) { update(); return; }
      loading = true;
      update();
      setStatus('正在读取采集记录…');
      const query = '?date=' + encodeURIComponent(date.value);
      try {
        const [available, usage, history, meeting] = await Promise.all([
          caseOnly ? null : request('/pilot/report-projects'),
          caseOnly ? { rows: [], tasks: {} } : request('/pilot/api/codex-usage' + query, null, { rows: [], tasks: {} }),
          caseOnly ? { reports: [] } : request('/pilot/api/codex-reports' + query, null, { reports: [] }),
          caseOnly || reportAccount === roles.supervisor
            ? request('/pilot/api/meeting-tasks?actor=' + workflowActor(reportAccount)).catch(() => null) : null,
        ]);
        reportTasks = meeting?.tasks || [];
        projects = caseOnly ? [...new Map([
          ...(meeting?.projects || []).map(project => [project.id, project]),
          ...reportTasks.filter(task => !task.needs_project).map(task =>
            [task.project, { id: task.project, name: task.project_name }]),
        ]).values()] : available;
        active = [];
        generated.replaceChildren();
        published.replaceChildren();
        manual.replaceChildren();
        removedProgress = false;
        for (const row of usage.rows) {
          if (!row.confirmed_hours) reportCard(row, usage.tasks[row.project] || []);
        }
        history.reports.forEach(showPublished);
        const pendingDraft = meeting?.report_draft;
        let restored = restoreDraft();
        if (!restored && chooseDraftDate && staticPreview && caseOnly &&
          pendingDraft?.date && /^\d{4}-\d{2}-\d{2}$/.test(pendingDraft.date) &&
          (pendingDraft.text || pendingDraft.entries?.length)) {
          date.value = pendingDraft.date;
          restored = restoreDraft();
        }
        if (!restored && !history.reports.length && pendingDraft?.date === date.value) {
          if (pendingDraft.entries?.length) pendingDraft.entries.forEach(entry => addManual({ projectHint: entry.project_hint, text: entry.text, collected: true }));
          else if (projects.some(p => p.id === meeting.project?.id)) addManual({ projectId: meeting.project.id, text: pendingDraft.text, collected: true });
        }
        loadedDate = date.value;
        if (openPending && caseOnly && (active.length || manual.childElementCount)) showReportPage(true);
        setStatus(active.length || history.reports.length || manual.childElementCount ? '' : '当天暂无采集进展。');
      } catch (error) {
        projects = [];
        active = [];
        generated.replaceChildren();
        published.replaceChildren();
        manual.replaceChildren();
        setStatus(error.message);
      } finally {
        loading = false;
        update();
      }
    }
    const draftKey = () => liveReportDraftKey(date.value, reportAccount);
    const manualValues = () => [...manual.children].map(card => {
      const chosen = card.querySelector('[data-progress-editor] select');
      return {
        projectId: Number(chosen.value) || 0,
        project: chosen.selectedOptions[0]?.textContent || '',
        projectHint: card.dataset.projectHint || '',
        ...(card.hasAttribute('data-collected') ? { collected: true } : {}),
        text: card.querySelector('textarea').value.trim(),
      };
    }).filter(row => row.text);
    function addManual(entry, focus = false) {
      const card = document.createElement('section');
      card.className = 'pa-section pa-report-group pa-live-manual-card';
      const editButton = '<button class="btn pa-live-edit" type="button" ' +
        (caseOnly ? 'aria-haspopup="dialog"' : 'aria-expanded="false"') + '>编辑</button>';
      if (entry?.collected) card.dataset.collected = '';
      const header = '<header class="pa-section-head pa-report-progress-head"><div class="pa-report-project-label">' +
        '<h2>项目进展</h2>' + (caseOnly ? '<div data-progress-project-inline></div>' : '') +
        (entry?.collected ? '<small class="pa-report-collection-source">自动采集</small>' : '') +
        '</div><div class="pa-report-progress-actions">' + editButton + '</div></header>';
      const hints = caseOnly ? [...new Set(reportTasks.filter(task => task.needs_project && task.project_hint).map(task => task.project_hint))] : [];
      card.innerHTML = header +
        '<div class="pa-live-report-preview" data-progress-preview></div>' +
        (caseOnly ? '<dialog class="pa-project-create-dialog pa-project-content-dialog pa-report-editor pa-report-composer" data-progress-editor aria-label="编辑进展">' +
          '<header><h2 data-progress-title>编辑进展</h2><button class="btn gho pa-report-delete" type="button" ' +
          'aria-label="删除进展" data-progress-remove>删除</button></header>' :
          '<div class="pa-report-editor" data-progress-editor hidden>') +
        select('项目', 'project', { '': '选择项目', ...Object.fromEntries(projects.map(p => [p.id, p.name])),
          ...Object.fromEntries(hints.map(hint => ['hint:' + hint, hint + '（待确认）'])) }, '') +
        '<label class="pa-field"><span>工作进展</span><textarea class="inp" name="progress" rows="5" maxlength="3000"></textarea></label>' +
        (caseOnly ? '<p class="pa-form-error" data-progress-error role="alert" hidden></p><footer class="pa-actions">' +
          '<button class="btn" type="button" data-progress-cancel>取消</button><button class="btn pri" type="button" data-progress-done>保存</button>' +
          '</footer></dialog>' : '</div>');
      const project = card.querySelector('select');
      const notes = card.querySelector('textarea');
      const edit = card.querySelector('.pa-live-edit');
      const preview = card.querySelector('[data-progress-preview]');
      const editor = card.querySelector('[data-progress-editor]');
      card.dataset.projectHint = entry?.projectHint || '';
      const matches = [...new Set(reportTasks.filter(task => !task.needs_project && task.project_hint === card.dataset.projectHint)
        .map(task => task.project))];
      project.value = projects.some(p => p.id === entry?.projectId) ? entry.projectId : matches.length === 1 ? matches[0] :
        hints.includes(card.dataset.projectHint) ? 'hint:' + card.dataset.projectHint : '';
      notes.value = entry?.text || '';
      const projectTitle = card.querySelector(':scope > header h2');
      const inlineProject = caseOnly && project.options.length > 2 ? project.cloneNode(true) : null;
      if (inlineProject) {
        inlineProject.removeAttribute('name');
        inlineProject.removeAttribute('required');
        inlineProject.setAttribute('aria-label', '归属项目');
        if (project.value) inlineProject.options[0].disabled = true;
        card.querySelector('[data-progress-project-inline]').append(inlineProject);
        projectTitle.hidden = true;
        inlineProject.onchange = () => {
          project.value = inlineProject.value;
          project.onchange();
        };
      }
      const updateTitle = () => {
        projectTitle.textContent = project.value.startsWith('hint:') ? project.value.slice(5) :
          project.value ? project.selectedOptions[0].textContent : card.dataset.projectHint || '项目进展';
        if (inlineProject) {
          inlineProject.value = project.value;
          inlineProject.options[0].disabled = Boolean(project.value);
        }
      };
      function renderProgress() {
        preview.replaceChildren();
        for (const line of notes.value.split('\n')) {
          if (!line.trim()) continue;
          const node = document.createElement(/^(今日进展|问题及处理|下一步)$/.test(line.trim()) ? 'h3' : 'p');
          node.textContent = line;
          preview.append(node);
        }
      }
      let unsavedNew = !entry;
      let beforeEdit;
      function setEditing(editing) {
        if (caseOnly) {
          if (editing && !editor.open) {
            beforeEdit = { project: project.value, projectHint: card.dataset.projectHint, text: notes.value };
            editor.returnValue = '';
            const title = unsavedNew ? '新增日报' : '编辑进展';
            editor.querySelector('[data-progress-title]').textContent = title;
            editor.setAttribute('aria-label', title);
            editor.querySelector('[data-progress-remove]').hidden = unsavedNew;
            editor.querySelector('[data-progress-error]').hidden = true;
            project.closest('label').hidden = Boolean(inlineProject && !unsavedNew && project.value);
            editor.showModal();
            (project.value ? notes : project).focus();
          }
          renderProgress();
          return;
        }
        editor.hidden = !editing;
        preview.hidden = editing;
        edit.textContent = editing ? '完成编辑' : '编辑';
        edit.setAttribute('aria-expanded', String(editing));
        if (!editing) renderProgress();
      }
      edit.onclick = () => setEditing(caseOnly || editor.hidden || !notes.value.trim());
      const progressError = editor.querySelector('[data-progress-error]');
      if (caseOnly) {
        card.querySelector('[data-progress-remove]').onclick = () => {
          editor.onclose = null;
          editor.close();
          card.remove();
          removedProgress = true;
          update();
          find('add-project').focus({ preventScroll: true });
        };
        editor.querySelector('[data-progress-done]').onclick = () => {
          const invalid = !project.value ? project : !notes.value.trim() ? notes : null;
          if (invalid) {
            progressError.textContent = invalid === project ? '请选择项目。' : '请填写工作进展。';
            progressError.hidden = false;
            invalid.focus();
            return;
          }
          editor.close('saved');
        };
        editor.querySelector('[data-progress-cancel]').onclick = () => editor.close();
        editor.onclose = () => {
          if (editor.returnValue === 'saved') unsavedNew = false;
          else if (unsavedNew) { card.remove(); update(); return; }
          else {
            project.value = beforeEdit.project;
            card.dataset.projectHint = beforeEdit.projectHint;
            notes.value = beforeEdit.text;
          }
          updateTitle();
          renderProgress();
          update();
          edit.focus({ preventScroll: true });
        };
      }
      notes.oninput = () => {
        if (progressError) progressError.hidden = true;
        update();
      };
      project.onchange = () => {
        if (progressError) progressError.hidden = true;
        if (project.value.startsWith('hint:')) card.dataset.projectHint = project.value.slice(5);
        updateTitle();
        update();
      };
      updateTitle();
      manual.append(card);
      setEditing(caseOnly ? focus : !notes.value.trim());
      if (focus && !caseOnly) project.focus();
      update();
    }
    function restoreDraft() {
      try {
        const draft = JSON.parse(sessionStorage.getItem(draftKey()) || 'null');
        if (!draft) return;
        draft.manual.forEach(entry => addManual(entry));
        for (const { row, card } of active) {
          const entry = draft.generated.find(item => item.digest === row.digest);
          if (!entry) continue;
          for (const key of ['notes', 'task', 'minutes']) card.querySelector('[name="' + key + '"]').value = entry[key];
          card.querySelector('textarea').oninput();
        }
        return true;
      } catch { /* The draft is optional. */ }
    }
    save.onclick = () => {
      try {
        sessionStorage.setItem(draftKey(), JSON.stringify({
          manual: manualValues(),
          generated: active.map(({ row, card }) => ({
            digest: row.digest,
            notes: card.querySelector('[name="notes"]').value,
            task: card.querySelector('[name="task"]').value,
            minutes: card.querySelector('[name="minutes"]').value,
          })),
        }));
        removedProgress = false;
        update();
        setStatus('日报草稿已保存。');
      } catch { setStatus('暂时无法保存草稿。'); }
    };
    if (caseOnly) for (const filter of root.querySelectorAll('[data-live-report-filter]')) filter.onclick = () => {
      for (const item of root.querySelectorAll('[data-live-report-filter]')) item.setAttribute('aria-pressed', String(item === filter));
      update();
    };
    historyToggle.onclick = () => {
      dateFilter.hidden = !dateFilter.hidden;
      historyToggle.setAttribute('aria-expanded', String(!dateFilter.hidden));
      if (!dateFilter.hidden) date.focus();
    };
    date.onchange = () => {
      if (date.value !== day()) refreshLiveReportBadge(stateRoot().querySelector('[data-pa="nav-report"]'));
      load();
    };
    const showReportPage = show => {
      find('list-overview').hidden = find('list-content').hidden = show;
      find('daily-page').hidden = !show;
      const target = show ? find('daily-title') : find('daily').hidden ? add : find('daily');
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest' });
    };
    add.onclick = () => {
      if (caseOnly) {
        const pressed = root.querySelector('[data-live-report-filter][aria-pressed=true]');
        if (pressed?.dataset.liveReportFilter === 'submitted') root.querySelector('[data-live-report-filter="all"]').click();
        showReportPage(true);
      }
      addManual(null, true);
    };
    if (caseOnly) {
      find('daily').onclick = () => showReportPage(true);
      find('daily-back').onclick = () => showReportPage(false);
      find('add-project').onclick = () => addManual(null, true);
    }
    form.addEventListener('invalid', event => {
      const details = event.target.closest('details');
      if (details) details.open = true;
    }, true);
    form.onsubmit = async event => {
      event.preventDefault();
      if (staticPreview || loading) return;
      const rows = manualValues();
      if (rows.some(row => !row.projectId) || active.some(({ card }) => !card.querySelector('textarea').value.trim())) {
        setStatus(rows.some(row => !row.projectId) ? '请先在项目页确认项目归类，再提交日报。' : '请核对工作进展。');
        return;
      }
      loading = true;
      form.inert = true;
      update();
      setStatus('正在提交日报…');
      try {
        for (const item of [...active]) {
          const { row, card } = item;
          const receipt = await request('/pilot/api/codex-confirm', {
            date: row.date, employee: row.employee, project: row.project, digest: row.digest,
            notes: card.querySelector('textarea').value, task: Number(card.querySelector('[name="task"]').value),
            minutes: Number(card.querySelector('[name="minutes"]').value),
          });
          active = active.filter(entry => entry !== item);
          card.remove();
          showPublished({ ...row, ...receipt });
        }
        if (rows.length) {
          sessionStorage.setItem('pilot-report-handoff', JSON.stringify({ date: date.value, rows }));
          sessionStorage.removeItem(draftKey());
          location.assign('/pilot/report?source=mobile');
          return;
        }
        sessionStorage.removeItem(draftKey());
        setStatus('日报及工时已提交。');
      } catch (error) {
        setStatus(error.message);
        status.scrollIntoView({ block: 'nearest' });
      } finally {
        form.inert = false;
        loading = false;
        update();
      }
    };
    const requested = new URLSearchParams(location.search).get('date');
    const hasRequestedDate = requested && /^\d{4}-\d{2}-\d{2}$/.test(requested);
    if (hasRequestedDate) date.value = requested;
    if (!date.value) date.value = day();
    load({ openPending: true, chooseDraftDate: !hasRequestedDate });
  }

  function reportHome(state) {
    if (liveReportEnabled()) return liveReportHome();
    const currentDate = demo.reportWorkDate();
    const savedDate = state.drafts[actor]?.workDate;
    const workDate = localReportWorkspace && !reportRevision && savedDate && savedDate <= currentDate &&
      !demo.reportForDate(state, actor, savedDate) ? savedDate : currentDate;
    if (reportEditDate && reportEditDate !== workDate) {
      reportEdits = null; reportEditing = reportInvalid = ''; reportRevision = false; reportProjectPicker = false;
    }
    reportEditDate = workDate;
    const submitted = demo.reportForDate(state, actor, workDate);
    const rows = reportEdits || (reportRevision && submitted ? structuredClone(submitted.rows) :
      demo.reportRows(state, actor, workDate, {
        includeSamples: !localReportWorkspace, includeCollectedCase: localReportWorkspace,
      }));
    const historyLink = '<div class="pa-report-history-link">' + btn('历史日报', 'report-history') + '</div>';
    const example = demo.collectedReportCase;
    const caseRows = submitted && !reportRevision ? submitted.rows : rows;
    const sample = localReportWorkspace && !caseRows.some(row => row.id === example.id) &&
      demo.canAccess(state, actor, example.project) ?
      section('自动采集日报 · 演示', '<article class="pa-report-fact" data-collected-report-sample>' +
        '<strong>' + escape(projectTitle(state, example.project)) + '</strong><p>' + escape(example.text) + '</p></article>') : '';
    if (submitted && !reportRevision) {
      const groups = renderReportGroups(state, submitted.rows);
      return referenceHeading('我的日报', shortDate(submitted.workDate) + ' · 已提交', '', historyLink) + '<div class="pa-report-reading">' + groups +
        '<div class="pa-report-history"><p>' + stamp(submitted.at) + ' 提交 · 第 ' + submitted.version + ' 版</p>' +
        btn('更正日报', 'revise-report') + '</div>' + sample + '</div>';
    }
    const options = projectOptions(state, actor, true);
    reportEdits = rows;
    const groups = Map.groupBy(rows.map((item, index) => ({ item, index })), row => row.item.project);
    const unused = Object.fromEntries(Object.entries(options).filter(([id]) => !groups.has(id)));
    const content = [...groups].map(([project, items]) => {
      const projectName = projectTitle(state, project);
      return '<section class="pa-section pa-report-group" data-pa-report-project="' + escape(project) + '">' +
        '<header class="pa-section-head"><h2>' + escape(projectName) + '</h2><span>' + items.length + ' 条</span></header>' +
        items.map(({ item, index }) => reportEntry(item, index, options, projectName)).join('') +
        '<div class="pa-actions pa-report-group-actions">' + btn('补充进展', 'add-report-row', project) + '</div></section>';
    }).join('');
    const canAddProject = Object.keys(unused).length > 0;
    const picker = !canAddProject ? '' : reportProjectPicker ? '<div class="pa-report-picker">' +
      select('选择项目', 'new-report-project', { '': '请选择项目', ...unused }, '', false) +
      btn('取消', 'toggle-report-project') + '</div>' : btn(rows.length ? '添加项目' : '新增日报', 'toggle-report-project');
    const date = shortDate(workDate) + ' · ' + (reportRevision ? '更正草稿' : rows.length ? '待提交' : '待填写');
    const toolbar = !rows.length || reportProjectPicker ? '' : '<div class="pa-report-summarybar"><span>' +
      groups.size + ' 个项目 · ' + rows.length + ' 条进展</span>' + picker + '</div>';
    return referenceHeading('我的日报', date, '', historyLink) + form('submit-report', workDate, toolbar +
      (reportProjectPicker ? picker : '') + (content || (reportProjectPicker ? '' :
        '<div class="pa-report-empty"><p>暂无待提交的进展。</p>' + picker + '</div>')) + sample +
      '<div class="pa-sticky-action"><p class="pa-form-error" data-pa-error role="alert" hidden></p><div class="pa-report-submit-actions">' +
      (reportRevision ? btn('取消更正', 'cancel-revision') : btn('保存草稿', 'save-report-draft')) +
      submitButton('提交日报') + '</div></div>');
  }
  function renderReportGroups(state, rows) {
    const groups = Map.groupBy(rows, item => item.project);
    return Array.from(groups, ([project, items]) => section(escape(projectTitle(state, project)),
      items.map(item => '<article class="pa-report-fact">' + (item.text ? '<p>' + escape(item.text) + '</p>' : '') +
        (item.source ? '<small>' + escape(item.source) + '</small>' : '') + reportFileList(item) + '</article>').join(''))).join('');
  }

  const reportSampleAttachment = {
    id: 'sample-report-integration-checklist',
    name: '联调验证清单（演示）.txt',
    type: 'text/plain;charset=utf-8',
    contents: '联调验证清单（演示）\n\n1. 核对测试账号的请求权限。\n2. 验证正常、缺字段和无权限三类请求。\n3. 保存响应记录，由测试同事复核。\n当前状态：前两类已在本地验证，测试环境待复测。\n',
  };
  const reportSamples = {
    [roles.employee]: [
      { daysAgo: 4, rows: [
        [pilotId, '梳理了联调接口及测试账号依赖，列出正常请求、缺字段和无权限三类验证场景。'],
      ] },
      { daysAgo: 3, rows: [
        [pilotId, '已补齐请求参数校验和缺字段用例，等待测试账号开通后复测权限场景。'],
        [demo.journeyId, '对照门户产品方案整理了首批接口字段，把待确认的字段单独标出。'],
      ] },
      { daysAgo: 2,
        original: [
          [pilotId, '已验证正常和缺字段两类请求，联调验证待测试同事复核。'],
          [demo.journeyId, '已将门户接口字段表交给产品核对，待回收反馈。'],
        ],
        rows: [
          [pilotId, '补充验证口径。正常和缺字段两类请求已在本地验证，测试环境仍需复测权限场景。', reportSampleAttachment],
          [demo.journeyId, '已将门户接口字段表交给产品核对，待回收反馈。'],
        ] },
    ],
    [roles.tester]: [
      { daysAgo: 3, rows: [
        [pilotId, '已准备接口基础回归用例，测试环境登录相关用例等联调条件就绪后执行。'],
      ] },
      { daysAgo: 2, rows: [
        [pilotId, '已根据开发反馈补充无权限校验用例，并标出测试账号到位后需优先复测的场景。'],
        [demo.journeyId, '已按门户主流程整理回归清单，可先准备数据并同步接口依赖。'],
      ] },
    ],
  };

  function historyReports(state, account) {
    const saved = demo.personalReports(state, account);
    const dates = new Set(saved.map(report => report.workDate));
    const visible = lines => lines
      .filter(([project]) => demo.canAccess(state, account, project))
      .map(([project, text, attachment]) => ({ project, text, attachments: attachment ? [attachment] : [] }));
    const samples = [];
    for (const { daysAgo, rows, original } of reportSamples[account] || []) {
      const workDate = demo.shiftDay(state.day, -daysAgo);
      if (dates.has(workDate)) continue;
      const content = visible(rows);
      if (!content.length) continue;
      const submitted = demo.shiftDay(workDate, 1);
      const prior = original ? visible(original) : [];
      samples.push({
        sample: true,
        workDate,
        at: submitted + (original ? 'T10:15:00+08:00' : 'T09:15:00+08:00'),
        version: original ? 2 : 1,
        rows: content,
        previous: prior.length ? [{ version: 1, at: submitted + 'T09:15:00+08:00', rows: prior }] : [],
      });
    }
    return [...new Map([...saved, ...samples].map(report => [report.workDate, report])).values()]
      .sort((left, right) => right.workDate.localeCompare(left.workDate));
  }

  function reportHistory(state) {
    const reports = historyReports(state, actor).filter(report => !reportHistoryDate || report.workDate === reportHistoryDate);
    const filter = '<div class="pa-report-history-filter"><label class="pa-field"><span>工作日期</span>' +
      '<input class="inp" type="date" data-pa-report-history-date value="' + escape(reportHistoryDate) + '"></label>' +
      (reportHistoryDate ? btn('清除筛选', 'clear-report-history-date') : '') + '</div>';
    const list = reports.map(report => row(fullDate(report.workDate), (report.sample ? '演示日报 · ' : '') + '第 ' + report.version + ' 版 · ' +
      stamp(report.at) + ' 提交', 'report-history-detail', report.workDate)).join('');
    return heading('历史日报', '', true) + filter + '<div class="pa-report-history-list" aria-live="polite">' +
      (list || empty(reportHistoryDate ? '这一天没有已提交的日报' : '暂无已提交的日报')) + '</div>';
  }

  function reportHistoryDetail(state) {
    const report = historyReports(state, actor).find(item => item.workDate === ref);
    if (!report) return heading('日报不可查看', '', true);
    const versions = [...report.previous].reverse().map(item =>
      '<details class="pa-resolved"><summary>第 ' + item.version + ' 版 · ' + stamp(item.at) +
      '</summary><div class="pa-report-reading">' + renderReportGroups(state, item.rows) + '</div></details>').join('');
    return heading(fullDate(report.workDate), (report.sample ? '演示日报 · ' : '') + stamp(report.at) + ' 提交 · 第 ' + report.version + ' 版', true) +
      '<div class="pa-report-reading">' + (renderReportGroups(state, report.rows) || empty('当前版本暂无可查看的项目进展')) +
      '</div>' + (versions ? '<section class="pa-report-versions"><h2>更正记录</h2>' + versions + '</section>' : '');
  }

  function timerText(seconds) {
    return [Math.floor(seconds / 60), seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
  }
  function counter() {
    if (!recording) return 0;
    return Math.floor((recording.total + (recording.started ? Date.now() - recording.started : 0)) / 1000);
  }
  function recordHome(state, view) {
    if (!hasFeature('extract')) return heading('会议录音') + section('会议纪要未开通', '请联系管理员开通会议纪要。');
    const active = recording && recording.owner === actor;
    const canRecord = bridge.mobileMeetingOptions?.().canRecord && bridge.account() === actor;
    const controls = canRecord ? (
      '<section class="pa-record"><div class="pa-rec-icon">' + icon('record') + '</div><b class="pa-timer" id="paTimer">' +
      timerText(active ? counter() : 0) + '</b>' + (active ? '<p>' + (recording.started ? '模拟录音中' : '已暂停') + '</p>' : '') +
      '<div class="pa-actions">' + (active ?
        btn(recording.started ? '暂停' : '继续', 'pause-record') + btn('结束并保存', 'finish-record', '', true) :
        btn('开始录音', 'start-record', '', true) + btn('上传录音', 'upload-record')) +
      '</div></section>') : '';
    const localMeetings = (bridge.mobileRecordedMeetings?.(actor) || []).filter(item => !item.sampleRecordingKey).map(item => {
      const pending = item.ownerAccountId === actor ? unassignedMeetingActions(item) : 0;
      if (item.status === 'processing') return '<div class="pa-evidence"><b>' + escape(item.name) + '</b><p>正在生成纪要</p></div>';
      const status = item.stage === 'failed' ? '重试转写' :
        pending ? pending + ' 项待分配 · 查看纪要与待办' : '查看纪要与待办';
      return row(item.name, status, 'mobile-meeting', item.id);
    }).join('');

    if (caseOnly) {
      return referenceHeading('录音', '录音转写，沉淀项目纪要', 'record') + controls +
        '<section class="pa-record-library" aria-labelledby="paRecordLibraryTitle">' +
        '<header class="pa-ref-list-heading"><h2 id="paRecordLibraryTitle">示例录音</h2></header>' +
        '<div data-pa-meeting-tasks data-pa-meeting-record></div>' + localMeetings + '</section>';
    }
    const live = new URLSearchParams(location.search).get('meetingApi') === '1';
    return referenceHeading('会议录音', '录音转写，沉淀项目纪要', 'record') + controls +
      (live ? '<div class="pa-mobile-strip"><span>历史联调</span><a href="/pilot/meeting">录音与纪要联调</a></div>' : '') +
      section('会议记录', (live ? '<div data-pa-meeting-tasks data-pa-meeting-record></div>' : '') + localMeetings + (view.meetings.length ?
        view.meetings.map(item =>
          row(item.title, projectTitle(state, item.project) + ' · ' + (item.audioKey ? '本地上传录音' : timerText(item.seconds)), 'recording-detail', item.id,
            chip(({ draft: '待确认', failed: '转写失败', published: '已发布' })[item.status], item.status === 'published' ? 'ok' : 'warn'))).join('') : localMeetings ? '' : empty('暂无会议录音')));
  }
  function recordSave() {
    const projects = Object.fromEntries(bridge.mobileMeetingOptions?.().projects || []);
    return heading('保存会议录音', '', true) +
      form('save-recording', '', input('会议名称', 'title', '项目联调例会') +
        select('关联项目（选填）', 'project', { '': '由 AI 推荐或作为独立事项', ...projects }, '', false) +
        (ref === 'upload' ? '<label class="pa-field"><span>选择音频文件</span><input class="inp" name="audioFile" type="file" accept="audio/*,.m4a,.wav,.mp3" required></label>' :
          '<p class="pa-form-context">模拟录音 · ' + timerText(counter()) + '</p>') +
        '<label class="pa-choice"><input type="checkbox" name="fail" value="1"> 模拟一次转写失败</label>' + footer('保存并生成纪要'));
  }
  function showMobileMeeting(item, onSaved) {
    const dialog = bridge.openMobileMeeting?.(item.id, () => {
      renderMobile();
      onSaved?.();
    });
    if (!dialog || (!item.audioKey && !item.sampleAudioUrl)) return;
    const source = dialog.querySelector('.pa-mobile-meeting-source');
    const player = item.sampleAudioUrl ? '<audio controls preload="none" aria-label="示例录音" src="' + escape(item.sampleAudioUrl) + '"></audio>' : meetingAudio(item);
    source?.insertAdjacentHTML('beforeend', player);
    if (item.audioKey) loadPlayer(dialog);
  }

  function recordingDetail(state, view) {
    if(!hasFeature('extract'))return heading('会议纪要未开通');
    const item = view.meetings.find(entry => entry.id === ref);
    if (!item) return heading('会议记录不可用', '该记录超出当前账号范围。', true);
    const title = heading(escape(item.title), escape(projectTitle(state, item.project)) + ' · ' + (item.audioKey ? '本地上传录音' : timerText(item.seconds)), true);
    if (item.status === 'failed') return title + section('转写失败', '<div class="pa-evidence"><p>录音已保留。</p><p>' +
      escape(item.audio || '录音示例') + '</p>' + btn('重试转写', 'retry-recording', item.id, true) + '</div>');
    if (item.status === 'published') return title + '<div class="pa-meeting-detail-page">' + publishedMeeting(item, view, 'task') + '</div>';
    const choices = Object.fromEntries(state.tasks.filter(task => task.project === item.project).map(task => [task.id, task.title]));
    return title + form('publish-meeting', item.id,
      area('会议纪要', 'summary', '会上确认测试环境账号可用后，恢复接口联调。') +
      meetingAudio(item) + '<p class="pa-muted">演示转写 · 会上确认测试账号可用后恢复联调。</p>' +
      (hasFeature('write') ? input('行动项（选填）', 'action', '验证测试账号并恢复联调', 'text', false) : '<p class="pa-muted">仅保存会议纪要；AI 建单与回写尚未开通。</p>') +
      select('归入任务', 'task', { '': '新建行动项', ...choices }, '', false) +
      select('负责人', 'owner', memberOptions(state, item.project), roles.tester) +
      input('截止时间', 'due', demo.shiftDay(day(), 1), 'date', false) + footer('确认并发布'));
  }

  function meetingAudio(item) {
    return '<div class="pa-source pa-source-audio"><audio controls preload="metadata" aria-label="会议录音" data-pa-player' +
      (item.audioKey ? ' data-audio-key="' + escape(item.audioKey) + '"' : ' src="' + sampleAudio + '"') +
      '></audio>' + btn('00:00 · 回听', 'play-evidence') + '</div>';
  }

  function publishedMeeting(item, view, taskAction) {
    const details = person(item.author) + ' · ' + stamp(item.publishedAt || item.at) + ' 发布';
    const actionInfo = person(item.owner) + ' · ' + shortDate(item.due);
    const action = view.tasks.some(task => task.id === item.task) ? row(item.action, actionInfo, taskAction, item.task) :
      '<div class="pa-evidence"><b>' + escape(item.action) + '</b><p>' + escape(actionInfo) + '</p></div>';
    return section('会议纪要', '<div class="pa-evidence"><p>' + escape(item.summary) +
      '</p><small>' + escape(details) + '</small></div>', chip('已归档', 'ok')) +
      section('会议录音', '<div class="pa-evidence">' + meetingAudio(item) +
        '<p>' + escape(item.audio || '演示录音') + '</p></div>') +
      (item.action ? section('行动项', action) : '');
  }

  function archivedMeetings(view, projectId) {
    if (!hasFeature('extract')) return [];
    return view.meetings.filter(item => item.project === projectId && item.status === 'published')
      .sort((left, right) => (right.publishedAt || right.at).localeCompare(left.publishedAt || left.at));
  }

  function projectMeetingMaterials(projectId) {
    if (!bridge) return [];
    const state = read();
    if (!state.active) return [];
    return archivedMeetings(demo.forActor(state, bridge.account()), projectId).map(item => ({
      id: 'pilot-meeting-material-' + item.id,
      sourceId: item.id,
      sourceType: 'meeting',
      title: item.title,
      status: 'ready',
      updatedAt: stamp(item.publishedAt || item.at),
      pilotMeeting: true,
    }));
  }

  function reportTotal(view) {
    return view.reports.length ? view.reports.map(entry =>
      '<details class="pa-report-summary"><summary><span>' + escape(person(entry.author)) + ' · ' + shortDate(entry.workDate) + '日报</span>' + chip('已提交', 'ok') + '</summary>' +
      renderReportGroups(read(), entry.rows) + '</details>').join('') :
      empty('暂无已提交日报');
  }
  function managerProjects(state, view) {
    if (caseOnly) {
      const canCreate = !staticPreview && (manager(actor) || actor === roles.business);
      const create = canCreate ? '<button type="button" class="btn" data-manual-project-toggle aria-haspopup="dialog">新建项目</button>' : '';
      const editor = canCreate ? '<dialog class="pa-project-create-dialog pa-new-project-dialog" aria-labelledby="paCreateProjectHeading">' +
        '<form class="pa-report-editor" data-manual-project><header><span class="pa-ref-project-icon">' + icon('project') +
        '</span><h2 id="paCreateProjectHeading">新建项目</h2></header>' +
        '<label class="pa-field"><span>项目名称</span><input class="inp" name="name" maxlength="255" placeholder="输入项目名称" required></label>' +
        '<p role="status" aria-live="polite"></p><div class="pa-actions">' +
        '<button class="btn" type="button" data-project-cancel>取消</button><button class="btn pri" type="submit">创建项目</button></div></form></dialog>' : '';
      return referenceHeading('项目', '<span data-project-ref-summary></span>', 'projects', create) + editor +
        mobileMeetingTaskRows(true) + '<div data-pa-meeting-tasks data-pa-meeting-project></div>';
    }

    const meetingProject = liveReportEnabled() ? '<div data-pa-meeting-tasks data-pa-meeting-project></div>' : '';
    if (actor === roles.business) {
      const create = liveReportEnabled() ? '<a class="btn pri pa-project-create" href="/pilot/workflow?actor=business&amp;view=create">新建项目</a>' : '';
      return referenceHeading('项目管理', '', '', create) + meetingProject + (liveReportEnabled() ? '<div data-pa-business-projects></div>' :
        section('我的项目', projectProgressRows(state, view) || empty('暂无可见项目')));
    }
    if (!manager(actor) && !leader(actor)) {
      return referenceHeading('项目管理', '', 'projects') + section('参与的项目', projectProgressRows(state, view) || empty('暂无可见项目'));
    }
    const currentWeek = demo.briefPeriod();
    const candidates = new Map(view.projects.map(project => [project.id + ':' + currentWeek, [project.id, currentWeek]]));
    Object.values(state.projectBriefs || {}).forEach(item =>
      candidates.set(item.project + ':' + item.period, [item.project, item.period]));
    const briefs = [...candidates.values()].map(([id, period]) => demo.projectBrief(state, actor, id, period))
      .filter(brief => brief && (brief.sources.length || brief.entries.length))
      .sort((left, right) => right.period.localeCompare(left.period));
    const pending = briefs.filter(brief => brief.canAdvance);
    const history = briefs.filter(brief => !brief.canAdvance);
    const renderBriefs = items => items.map(brief => row(brief.project.name,
      weekLabel(brief.period) + ' · ' + mobileBriefStatus(brief), 'mobile-brief', brief.project.id + ':' + brief.period,
      brief.canAdvance ? '<span class="pa-next-label">去处理</span>' : '')).join('');
    return referenceHeading('项目概况', '', 'projects') + '<div class="pa-work-home">' +
      (pending.length ? section('待处理汇报', renderBriefs(pending)) : '') +
      section('所辖项目', meetingProject + (projectProgressRows(state, view) || empty('暂无可见项目'))) +
      (history.length ? section('汇报记录', renderBriefs(history)) : '') +
      (!leader(actor) ? section('团队日报', reportTotal(view)) : '') + '</div>';
  }

  function mobileProject(state, view) {
    const project = ref === existingId ? bridge.existingProgress(state, actor) : demo.projectProgress(state, actor, ref);
    if (!project) return heading('项目不可用', '该项目超出当前账号范围。', true);
    const blockers = view.blockers.filter(item => item.project === project.id);
    const tasks = view.tasks.filter(task => task.project === project.id);
    const ongoing = project.stages.filter(item => item.status === 'active');
    const upcoming = project.stages.find(item => item.status !== 'done');
    const showProjectTasks = manager(actor) || leader(actor);
    const personalTasks = tasks.filter(task => task.status !== 'done' && (task.owner === actor ||
      task.status === 'review' && demo.reviewerForTask(state, task) === actor));
    const visibleNext = showProjectTasks
      ? tasks.find(task => task.stage === upcoming?.name && task.required !== false && task.status !== 'done') ||
        tasks.find(task => task.status !== 'done' && task.required !== false)
      : personalTasks.find(task => ['handoff', 'active'].includes(demo.taskProgressStatus(state, task))) || personalTasks[0];
    const canBrief = (manager(actor) || leader(actor)) && project.id !== existingId;
    const tabs = { overview: '概览', tasks: '任务', ...(canBrief ? { brief: '汇报' } : leader(actor) ? {} : { brief: '日报' }) };
    const pageNav = '<nav class="pa-project-tabs" aria-label="项目详情">' + Object.entries(tabs).map(([key, name]) =>
      '<button type="button" data-pa="project-tab" data-ref="' + key + '" aria-current="' + (projectTab === key) + '">' + name +
      '</button>').join('') + '</nav>';
    const title = heading(escape(project.name), '负责人 ' + escape(person(project.owner)), true);
    if (projectTab === 'brief') {
      const reports = view.reports.map(entry => ({ ...entry, rows: entry.rows.filter(row => row.project === project.id) }))
        .filter(entry => entry.rows.length);
      const meetings = archivedMeetings(view, project.id);
      return title + pageNav + '<div class="pa-project-tab-body">' +
        (canBrief ? mobileBrief(state, project.id) : '') +
        (meetings.length ? section('会议资料', meetings.map(item =>
          row(item.title, '会议纪要和录音 · ' + stamp(item.publishedAt || item.at), 'recording-detail', item.id)).join('')) : '') +
        (!leader(actor) ? section('项目日报', reportTotal({ reports })) : '') + '</div>';
    }
    if (projectTab === 'tasks') {
      return title + pageNav + '<div class="pa-project-tab-body">' +
        section(manager(actor) || leader(actor) ? '项目任务' : '我的项目任务',
          tasks.map(task => taskRow(state, task, true)).join('') || empty('暂无可见任务')) +
        (blockers.length ? section('卡点记录', blockers.map(item => blockerRow(state, item)).join('')) : '') + '</div>';
    }
    const percent = project.total ? Math.round(project.completed * 100 / project.total) : 0;
    const hero = '<section class="pa-project-hero"><div class="pa-project-hero-head"><h2>交付进度</h2>' +
      progressStatus(project) + '</div><div class="pa-project-kpi"><strong>' + percent +
      '<span>%</span></strong><span>' + (project.total ? '已完成 ' + project.completed + ' / ' + project.total + ' ' + project.unit : '暂无进度记录') +
      '</span></div>' + (project.total ? '<progress class="pa-project-meter" aria-label="项目进度" value="' +
      project.completed + '" max="' + project.total + '"></progress>' : '') +
      (ongoing.length ? '<div class="pa-hero-stage"><span>进行中阶段</span><b>' +
        escape(ongoing.map(item => item.name).join('、')) + '</b></div>' : '') + '</section>';
    const open = blockers.filter(item => item.status !== 'resolved');
    const stages = project.stages.map(item => {
      const status = demo.taskLabel(item) || '待开始';
      const kind = item.status === 'active' ? 'current' : item.status;
      const stageTask = tasks.find(task => task.stage === item.name && task.required !== false);
      const label = escape(item.name + ' · ' + status);
      const inside = '<b>' + escape(item.name) + '</b><span>' + escape(status) + '</span>';
      const detail = stageTask ? '<button type="button" data-pa="task" data-ref="' + escape(stageTask.id) +
        '" aria-label="' + label + '">' + inside + '</button>' : '<div aria-label="' + label + '">' + inside + '</div>';
      return '<li class="' + kind + '">' + detail + '</li>';
    }).join('');
    return title + pageNav + '<div class="pa-project-tab-body">' + hero +
      (open.length ? section('需要协调', open.map(item => blockerRow(state, item)).join('')) : '') +
      (visibleNext ? section(showProjectTasks ? '下一交付' : '我的项目任务',
        '<div class="pa-project-next">' + taskRow(state, visibleNext, true) + '</div>') : '') +
      (stages ? section('阶段进度', '<ul class="pa-project-stages">' + stages + '</ul>') : '') + '</div>';
  }
  function briefText(state, account) {
    const view = demo.forActor(state, account);
    const issues = view.queue.map(item => projectTitle(state, item.project) + ' · ' + item.note + '（' + person(item.owner) + '）').join('；');
    return '已提交日报 ' + view.reports.length + ' 份。' + (issues ? '\n待协调：' + issues : '\n当前暂无需要升级的卡点。');
  }

  const briefStages = { supervisor: '待主管上报', department: '待部门建议', executive: '待领导决策', complete: '已签认' };
  const briefActions = { supervisor: '确认上报', department: '提交部门建议', executive: '记录决策' };
  const briefDecisions = { approve: '批准', adjust: '调整后推进', return: '退回补充' };
  const briefCounts = brief => '日报 ' + brief.reportCount + ' 份 · 会议 ' + brief.meetingCount + ' 场 · 卡点 ' + brief.blockerCount + ' 项';

  function briefSection(state, account, projectId) {
    const brief = demo.projectBrief(state, account, projectId, reportPeriod || demo.briefPeriod());
    if (!brief && (!leader(account) || !state.projects.some(project => project.id === projectId && demo.canAccess(state, account, projectId)))) return '';
    const picker = '<label class="pa-brief-period"><span>汇报周期</span><input class="inp" type="week" data-pa-brief-period value="' +
      escape(reportPeriod || demo.briefPeriod()) + '"></label>';
    if (!brief) return section('项目汇报', picker + empty('本期暂无上报'));
    const actions = brief.canAdvance ? btn(briefActions[brief.stage], 'publish-project-brief', projectId, true) : '';
    const history = brief.entries.map(entry => ({ ...entry, text: (briefDecisions[entry.decision] ||
      ({ supervisor: '主管上报', department: '部门建议' })[entry.role] || '领导决策') + ' · ' + entry.note }));
    const sources = brief.sources.map(item => {
      const label = ({ 'report-row': '日报', meeting: '会议', blocker: '卡点' })[item.type];
      return '<li><b>' + escape(item.title) + '</b><small>' + label + ' · ' + escape(item.eventDate) + ' · ' + escape(item.ref) + '</small></li>';
    }).join('');
    return section('项目汇报', '<div class="pa-brief-top">' + picker + '<span>' + escape(briefCounts(brief)) + '</span>' + actions + '</div>' +
      (history.length ? trace(history) : '') +
      (sources ? '<details class="pa-report-summary"><summary>查看归集来源 · ' + brief.sources.length + ' 条</summary><ul class="pa-brief-sources">' + sources + '</ul></details>' : ''),
      chip(briefStages[brief.stage], brief.stage === 'complete' ? 'ok' : 'neutral'));
  }

  const weekLabel = period => period.replace(/^(\d+)-W0?(\d+)$/, '$1 年第 $2 周');
  const mobileBriefStatus = brief => brief.stage === 'supervisor' && brief.entries.at(-1)?.decision === 'return' ?
    '退回待补充' : briefStages[brief.stage];

  function briefNote(entry) {
    return '<article class="pa-brief-note"><div><b>' +
      escape(briefDecisions[entry.decision] || ({ supervisor: '主管上报', department: '部门建议' })[entry.role] || '领导决策') +
      '</b><small>' + escape(person(entry.actor)) + ' · ' + escape(stamp(entry.at)) + '</small></div><p>' +
      escape(entry.note) + '</p></article>';
  }

  function briefSourceList(state, brief, account) {
    if (!brief.sources.length) return '';
    const types = { 'report-row': '日报', meeting: '会议', blocker: '卡点' };
    const view = demo.forActor(state, account);
    const blockerTitles = new Set(brief.sources.filter(item => item.type === 'blocker').map(item => item.title));
    const sourceGroups = Map.groupBy(brief.sources, item => {
      const simplified = item.title.replace(' · 卡点：', ' · ');
      return blockerTitles.has(simplified) ? simplified : item.ref;
    });
    return '<ul class="pa-brief-sources">' + [...sourceGroups.values()].map(items => {
      const primary = items.find(item => item.type === 'blocker') || items[0];
      const summaries = items.map(item => {
        const author = item.type === 'report-row' ? people[item.ref.split(':')[1]]?.name : '';
        return [types[item.type], author, shortDate(item.eventDate)].filter(Boolean).join(' · ');
      });
      const meta = [...new Set(summaries)].join(' / ');
      const link = primary.type === 'blocker' && view.blockers.some(item => item.id === primary.ref) ? 'blocker' :
        primary.type === 'meeting' && view.meetings.some(item => item.id === primary.ref) ? 'recording-detail' : '';
      return '<li>' + (link ? row(primary.title, meta, link, primary.ref) :
        '<b>' + escape(primary.title) + '</b><small>' + escape(meta) + '</small>') + '</li>';
    }).join('') + '</ul>';
  }

  function decisionEvidence(state, brief, account) {
    const supervisorNote = brief.entries.findLast(entry => entry.role === 'supervisor');
    const departmentNote = brief.entries.findLast(entry => entry.role === 'department');
    const summary = supervisorNote ? '<div class="pa-decision-summary">' + briefNote(supervisorNote) + '</div>' : '';
    const evidence = (departmentNote ? briefNote(departmentNote) : '') + briefSourceList(state, brief, account);
    return summary + (evidence ? '<details class="pa-decision-evidence"><summary>查看本期汇报依据</summary>' + evidence + '</details>' : '');
  }

  function mobileBrief(state, projectId) {
    const current = demo.briefPeriod();
    const period = reportPeriod || current;
    const brief = demo.projectBrief(state, actor, projectId, period);
    const weeks = new Set([current, period, ...Array.from({ length: 8 }, (_, index) => demo.briefPeriod(demo.shiftDay(day(), -(index + 1) * 7)))]);
    Object.values(state.projectBriefs || {}).filter(item => item.project === projectId).forEach(item => weeks.add(item.period));
    const options = Object.fromEntries([...weeks].sort().reverse().map(week => [week, weekLabel(week)]));
    const picker = '<label class="pa-brief-period"><span>汇报周期</span><select class="inp" data-pa-brief-period>' +
      Object.entries(options).map(([key, label]) => '<option value="' + escape(key) + '"' +
        (key === period ? ' selected' : '') + '>' + escape(label) + '</option>').join('') + '</select></label>';
    if (!brief) return section('项目汇报', picker + empty('本期暂无上报'));
    const history = [...brief.entries].reverse().map(briefNote).join('');
    const sources = briefSourceList(state, brief, actor);
    const actions = brief.canAdvance ? '<div class="pa-brief-action">' +
      btn(briefActions[brief.stage], 'publish-project-brief', projectId, true) + '</div>' : '';
    const badge = chip(mobileBriefStatus(brief), brief.stage === 'complete' ? 'ok' : brief.canAdvance ? 'warn' : 'neutral');
    return '<div class="pa-mobile-brief">' +
      section('项目汇报', '<div class="pa-brief-top">' + picker + '<span>' + escape(briefCounts(brief)) + '</span></div>', badge) +
      (history ? section('汇报与意见', history) : '') +
      (sources ? section('汇报依据', sources) : '') + actions + '</div>';
  }

  function mobileNav(state) {
    const tabs = leader(actor) ? [['projects', '项目', 'project']] : manager(actor) || actor === roles.business ?
      [['tasks', '待处理', 'tasks'], ['projects', '项目', 'project'], ['report', '日报', 'report'], ['record', '录音', 'record']] :
      [['tasks', '待办', 'tasks'], ['projects', '项目', 'project'], ['report', '日报', 'report'], ['record', '录音', 'record']];
    const current = panel === 'recording-detail' || panel === 'record-save' ? 'record' : panel === 'mobile-project' ? 'projects' : panel;
    const demoPending = !liveReportEnabled() && !demo.reportForDate(state, actor, demo.reportWorkDate());
    return '<nav class="pa-mobile-nav" aria-label="项目工作台">' + tabs.map(([id, label, symbol]) => {
      const report = id === 'report';
      const iconMarkup = report ? '<span class="pa-nav-icon">' + icon(symbol) +
        '<span class="pa-report-dot" aria-hidden="true"' + (demoPending ? '' : ' hidden') + '></span></span>' : icon(symbol);
      return '<button type="button" data-pa="nav-' + id + '"' + (current === id ? ' aria-current="page"' : '') +
        (report && demoPending ? ' aria-label="日报，有待确认内容"' : '') + '>' + iconMarkup + '<span>' + label + '</span></button>';
    }).join('') + '</nav>';
  }

  function identityOptions(state) {
    const stageActors = demo.journeySteps.map(step => step.owner);
    const management = [roles.supervisor, roles.department, roles.executive];
    const options = ids => ids.map(id => {
      const label = caseOnly && id === roles.employee ? '技术' : hasMultipleRoles(demo.assignedRoles(state, id)) ? '兼岗' : people[id].label;
      return '<option value="' + id + '"' + (id === actor ? ' selected' : '') + '>' + escape(people[id].name + ' · ' + label) + '</option>';
    }).join('');
    if (caseOnly) return options([roles.supervisor, roles.sales, roles.business, roles.product, roles.employee, roles.executive]);
    return (!actor ? '<option value="" disabled selected>请选择账号</option>' : '') +
      '<optgroup label="项目全链路">' + options(stageActors) + '</optgroup><optgroup label="管理与汇报">' +
      options(management) + '</optgroup>';
  }

  async function loadProjectPanel(host, businessProjects, account) {
    if (!host) return;
    const role = workflowActor(account);
    const count = businessProjects ? null : stateRoot().querySelector('[data-pa-count="assigned"]');
    if (!businessProjects && ![roles.employee, roles.supervisor, roles.business, roles.tester].includes(account)) {
      if (count) count.parentElement.hidden = true;
      return;
    }
    const path = businessProjects ? 'workflow?actor=business' : 'my-project-tasks?actor=' + role;
    try {
      const response = await fetch('/pilot/api/' + path);
      if (!response.ok) throw new Error('项目数据暂不可用。');
      const data = await response.json();
      if (!host.isConnected) return;
      if (count) count.textContent = data.tasks.length;
      if (businessProjects) {
        host.innerHTML = section('我创建的项目', data.projects.map(project =>
          '<a class="pa-row" href="/pilot/workflow?actor=business&amp;project=' + encodeURIComponent(project.id) +
          '&amp;view=detail"><span><b>' + escape(project.name) + '</b></span>' + icon('next') + '</a>').join('') || empty('暂无已创建项目'));
      } else if (data.tasks.length) {
        const showFeatured = host.hasAttribute('data-pa-feature-assigned');
        const rows = data.tasks.map((task, index) => {
          const featured = showFeatured && index === 0;
          return '<button type="button" class="pa-row pa-personal-task' + (featured ? ' pa-inbox-featured-task' : '') +
            '" data-project-task data-task="' + escape(task.id) + '" data-project="' + escape(task.project) +
            '" data-actor="' + escape(role) + '"><span class="pa-inbox-task-icon">' + icon('tasks') +
            '</span><span class="pa-inbox-task-text"><b>' + escape(task.title) + '</b><small>' + escape(task.project_name) +
            '</small></span>' + (featured ? '<span class="pa-inbox-task-action">查看任务</span>' : icon('next')) + '</button>';
        });
        host.innerHTML = section('分派给我的项目待办', rows.join(''));
      }
    } catch (error) {
      if (host.isConnected) host.textContent = error.message;
    }
  }

  let newInfoProject;

  function mountProjectInfo(panel, role) {
    const project = Number(panel.dataset.projectInfo);
    const form = panel.querySelector('form');
    const status = panel.querySelector('[role="status"]');
    const fields = form.querySelector('fieldset');
    const save = form.querySelector('button');
    const fill = profile => {
      for (const field of fields.querySelectorAll('[name]')) {
        field.value = profile[field.name] || '';
        field.readOnly = !profile.editable;
      }
      const group = panel.closest('.pa-meeting-project-group');
      const deadline = group.querySelector('[data-project-deadline]');
      if (deadline) {
        deadline.textContent = profile.deadline ? '项目截止 ' + fullDate(profile.deadline) : '项目截止日期未填写';
        deadline.hidden = false;
      }
      fields.disabled = false;
      save.hidden = !profile.editable;
      save.disabled = !profile.editable;
    };
    const request = async (url, options) => {
      const response = await previewRequest(url, options);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '项目信息暂不可用。');
      return data;
    };
    const load = async () => {
      if (panel.dataset.loaded || (!panel.open && !panel.closest('.pa-project-management'))) return;
      panel.dataset.loaded = '1';
      status.textContent = '正在读取项目信息…';
      try {
        fill(await request('/pilot/api/project-info?' + new URLSearchParams({ project, actor: role })));
        status.textContent = '';
      } catch (error) {
        delete panel.dataset.loaded;
        status.textContent = error.message;
      }
    };
    panel.addEventListener('toggle', load);
    panel.addEventListener('project-detail-open', load);
    load();
    form.onsubmit = async event => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(form));
      fields.disabled = save.disabled = true;
      status.textContent = '正在保存项目信息…';
      try {
        const profile = await request('/pilot/api/project-info', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...data, project, actor: role }),
        });
        fill(profile);
        const group = panel.closest('.pa-meeting-project-group');
        group.querySelector(':scope > summary strong').textContent = profile.name;
        delete panel.dataset.newProject;
        status.textContent = '项目信息已保存。';
      } catch (error) {
        status.textContent = error.message;
      } finally {
        fields.disabled = save.disabled = false;
      }
    };
  }

  function mountProjectKnowledge(panel, role) {
    const project = panel.dataset.projectKnowledge;
    const url = '/pilot/api/project-knowledge?' + new URLSearchParams({ project, actor: role });
    const list = panel.querySelector('[data-knowledge-documents]');
    const status = panel.querySelector('[role="status"]');
    const form = panel.querySelector('form');
    const drafts = panel.querySelector('[data-knowledge-drafts]');
    let loaded = false;
    async function read(path) {
      const response = await previewRequest(path);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '暂时无法读取资料。');
      return result;
    }
    async function loadDocuments() {
      try {
        const { documents } = await read(url);
        list.innerHTML = documents.map(document =>
          '<button type="button" class="btn pa-knowledge-document" aria-haspopup="dialog" data-document="' + escape(document.id) +
          '">' + escape(document.name) + icon('next') + '</button>').join('') || '<p class="pa-muted">暂无历史资料</p>';
        const preview = panel.querySelector('[data-knowledge-preview]');
        const title = preview.querySelector('h2');
        const text = preview.querySelector('[data-document-text]');
        preview.querySelector('button').onclick = () => preview.close();
        for (const button of list.querySelectorAll('[data-document]')) {
          button.onclick = async () => {
            title.textContent = button.textContent;
            text.textContent = '正在读取资料…';
            preview.showModal();
            const id = button.dataset.document;
            preview.dataset.documentId = id;
            try {
              const document = await read(url + '&document=' + encodeURIComponent(id));
              if (preview.dataset.documentId === id) text.textContent = document.text;
            } catch (error) {
              if (preview.dataset.documentId === id) text.textContent = error.message;
            }
          };
        }
        loaded = true;
      } catch (error) { list.textContent = error.message; }
    }
    function showSuggestions(result) {
      const card = document.createElement('section');
      card.className = 'pa-knowledge-suggestions';
      card.innerHTML = '<h3>' + escape(result.document.name) + '</h3><p>当前节点：' + escape(result.stage) + '</p>';
      if (!result.tasks.length) {
        card.insertAdjacentHTML('beforeend', '<p>资料中没有识别到新的待办。</p>');
        drafts.prepend(card);
        return;
      }
      const review = document.createElement('form');
      review.innerHTML = result.tasks.map((task, index) => '<div class="pa-knowledge-suggestion" data-suggestion="' + index + '">' +
        '<label><input type="checkbox" name="include" checked> 生成这条待办</label>' +
        input('待办标题', 'title', task.title, 'text', false) +
        '<label>完成说明<textarea class="inp" name="description" maxlength="1000">' + escape(task.description) + '</textarea></label>' +
        select('负责人', 'assignee', { '': '待分派', ...Object.fromEntries(result.assignees.map(p => [p.role, p.name])) }, '', false) +
        '<details><summary>查看资料依据</summary><p>' + escape(task.evidence) + '</p></details></div>').join('') +
        '<button class="btn pri" type="submit">确认创建待办</button><p role="status" aria-live="polite"></p>';
      card.append(review);
      drafts.prepend(card);
      review.onsubmit = async event => {
        event.preventDefault();
        const status = review.querySelector('[role="status"]');
        const tasks = [...review.querySelectorAll('[data-suggestion]')].filter(row => row.querySelector('[name=include]').checked)
          .map(row => ({ index: Number(row.dataset.suggestion), title: row.querySelector('[name=title]').value.trim(),
            description: row.querySelector('[name=description]').value.trim(), assignee: row.querySelector('[name=assignee]').value }));
        if (!tasks.length || tasks.some(task => !task.title || !task.description)) {
          status.textContent = '请选择待办并补齐标题和说明。';
          return;
        }
        const submit = review.querySelector('[type=submit]');
        submit.disabled = true;
        try {
          requireFeature('write');
          const response = await fetch('/pilot/api/project-knowledge-confirm', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ actor: role, project: Number(project), draft_id: result.draft_id, tasks }),
          });
          const receipt = await response.json();
          if (!response.ok) throw new Error(receipt.error);
          const created = document.createElement('div');
          created.setAttribute('role', 'status');
          created.textContent = '已创建 ' + receipt.tasks.length + ' 条待办。';
          for (const task of receipt.tasks) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'pa-row';
            button.textContent = task.title;
            Object.assign(button.dataset, { projectTask: '', source: 'knowledge', task: task.id, project, actor: role });
            created.append(button);
          }
          review.replaceWith(created);
        } catch (error) { status.textContent = error.message; submit.disabled = false; }
      };
    }

    panel.addEventListener('project-knowledge-open', () => { if (!loaded) loadDocuments(); });
    if (panel.open) loadDocuments();
    if (form) form.onsubmit = async event => {
      event.preventDefault();
      const input = form.querySelector('input');
      const files = [...input.files];
      if (!files.length) return;
      const submit = form.querySelector('button');
      submit.disabled = input.disabled = true;
      status.textContent = '正在上传资料…';
      let uploaded = 0;
      const errors = [];
      try {
        for (const file of files) {
          try {
            requireFeature('extract');
            const response = await fetch('/pilot/api/project-knowledge', {
              method: 'POST', body: file, headers: {
                'X-Project-Id': project, 'X-Project-Actor': role, 'X-File-Name': encodeURIComponent(file.name),
              },
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || '上传失败');
            uploaded++;
            showSuggestions(result);
          } catch (error) { errors.push(file.name + '：' + error.message); }
        }
        await loadDocuments();
        status.textContent = [uploaded ? '已保存 ' + uploaded + ' 份资料。' : '', ...errors].filter(Boolean).join(' ');
        if (!errors.length) form.reset();
      } finally { submit.disabled = input.disabled = false; }
    };
  }

  function renderSampleMeetingActions(body, data) {
    const record = data.sample_record;
    if (!record || !Array.isArray(data.action_items)) return;
    const account = actor;
    const sourceKey = 'detail:' + record.id;
    const meeting = bridge.mobileRecordedMeetings?.(account).find(item =>
      item.sampleRecordingKey === sourceKey && item.ownerAccountId === account);
    const statusLabels = { pending: '待接手', confirmed: '已接手', running: '办理中', review: '待复核', returned: '退回补充', ready: '已办结' };
    const sourceItems = new Map(data.action_items.map(item => ['source-' + item.id, item]));
    const projects = new Map(bridge.mobileMeetingOptions?.().projects || []);
    const items = meeting?.actionItems || [...sourceItems].map(([id, item]) => ({ id, title:item.title }));
    const rows = items.map(item => {
      const task = meeting?.savedActionTasks?.find(task => task.sourceActionId === item.id);
      const status = task ? statusLabels[task.status] || '已派发' : item.linkedTaskId ? '已关联待办' : item.confirmed ? '已确认' : '待分配';
      const project = item.taskProjectId === undefined ? sourceItems.get(item.id)?.project_name :
        item.taskProjectId ? projects.get(item.taskProjectId) : '独立事项';
      return '<div class="pa-sample-action"><div><b>' + escape(item.title) + '</b>' +
        (project || item.ownerId ? '<p>' + escape([project, item.ownerId ? person(item.ownerId) : ''].filter(Boolean).join(' · ')) + '</p>' : '') +
        '</div>' + chip(status, status === '待分配' ? 'warn' : 'neutral') + '</div>';
    }).join('');
    const canEdit = bridge.account() === account && bridge.mobileMeetingOptions?.().canRecord;
    const dialog = body.closest('dialog');
    dialog.classList.add('pa-recording-task-detail');
    const waiting = items.filter(item => !item.confirmed).length;
    const container = document.createElement('div');
    container.innerHTML = section('对应待办', rows || '<p class="pa-empty">这条录音暂无对应待办。</p>',
      waiting ? '<span class="pa-muted">' + waiting + ' 项待分配</span>' : '');
    const actionsSection = container.firstElementChild;
    actionsSection.dataset.sampleMeetingActions = '';
    const previous = body.querySelector('[data-sample-meeting-actions]');
    if (previous) previous.replaceWith(actionsSection);
    else body.prepend(actionsSection);
    dialog.querySelector('[data-sample-actions-footer]')?.remove();
    if (canEdit && rows) dialog.insertAdjacentHTML('beforeend',
      '<footer class="pa-mobile-assign-footer" data-sample-actions-footer><button class="btn pri" type="button" data-sample-assign>' +
      (waiting ? '分配待办' : '查看待办') + '</button></footer>');
    const button = dialog.querySelector('[data-sample-assign]');
    if (button) button.onclick = () => {
      const audio = record.audio_url ? new URL(record.audio_url, location.href) : null;
      const draft = meeting || bridge.importSampleMeetingDraft?.({
        sampleRecordingKey: sourceKey,
        sampleAudioUrl: audio?.origin === location.origin ? audio.href : '',
        recordingName: record.meeting_title,
        summary: data.description?.split('\n\n录音转写\n', 1)[0],
        actionItems: data.action_items.map(item => ({id:'source-' + item.id, title:item.title, confirmed:false, selected:true})),
      });
      if (!draft) return;
      showMobileMeeting(draft, () => renderSampleMeetingActions(body, data));
    };
  }

  async function loadMeetingTasks(host, account) {
    if (!host) return;
    const count = stateRoot().querySelector('[data-pa-count="meeting"]');
    if (![roles.supervisor, roles.business, roles.sales, roles.product, roles.employee, roles.tester, roles.executive].includes(account)) {
      if (count) count.parentElement.hidden = true;
      return;
    }
    const role = workflowActor(account);
    const submitProject = async (form, body) => {
      const status = form.querySelector('[role="status"]');
      const buttons = form.querySelectorAll('button');
      for (const button of buttons) button.disabled = true;
      try {
        const response = await fetch('/pilot/api/meeting-project', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, actor: role }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        if (!form.isConnected || actor !== account) return;
        if (body.manual || body.confirm_create) newInfoProject = result.project.id;
        form.closest('dialog')?.close();
        notices = body.manual ? '已创建项目「' + result.project.name + '」。请补充项目信息。'
          : result.tasks.length + ' 条会议待办已归入「' + result.project.name + '」。';
        renderMobile();
      } catch (error) {
        status.textContent = error.message;
        for (const button of buttons) button.disabled = false;
      }
    };
    if (host.hasAttribute('data-pa-meeting-project')) {
      const manual = stateRoot().querySelector('[data-manual-project]');
      const toggle = stateRoot().querySelector('[data-manual-project-toggle]');
      if (manual && toggle) {
        toggle.onclick = () => {
          manual.closest('dialog').showModal();
          manual.elements.name.focus();
        };
        manual.querySelector('[data-project-cancel]').onclick = () => manual.closest('dialog').close();
        manual.onsubmit = event => {
          event.preventDefault();
          submitProject(manual, { manual: true, name: manual.elements.name.value.trim() });
        };
      }
    }
    try {
      const response = await previewRequest('/pilot/api/meeting-tasks?actor=' + encodeURIComponent(role));
      if (!response.ok) throw new Error('会议待办暂不可用。');
      const { tasks, projects, meeting_record: record } = await response.json();
      if (!host.isConnected) return;
      const assigned = tasks.filter(task => task.assignee);
      if (count) count.textContent = assigned.length;
      if (host.hasAttribute('data-pa-meeting-record')) {
        const meetings = caseOnly ? (record ? [record] : []) : tasks.filter(task => task.meeting_title);
        host.innerHTML = meetings.map(task => {
          const trigger = ' data-project-task data-source="meeting" data-meeting-title="' + escape(task.meeting_title) +
            '" data-task="' + escape(task.id) + '" data-project="' + escape(task.project) + '" data-actor="' + escape(role) + '"';
          if (!caseOnly) return '<button type="button" class="pa-row pa-personal-task"' + trigger +
            '><span><b>' + escape(task.meeting_title) + '</b><small>已上传音频 · 文字纪要</small></span>' +
            icon('next') + '</button>';
          const duration = Number(task.duration_seconds);
          const meta = [task.recorded_at && stamp(task.recorded_at),
            duration > 0 && (Math.floor(duration / 60) + ' 分 ' + duration % 60 + ' 秒')].filter(Boolean);
          const risk = tasks.some(item => item.id === task.id && item.risk);
          return '<article class="pa-ref-record-item" data-risk="' + risk + '"><button type="button" class="pa-record-card"' + trigger +
            '><span class="pa-record-card-icon">' + icon('record') + '</span><span class="pa-record-card-content"><strong>' +
            escape(task.meeting_title) + '</strong>' + (meta.length ? '<small>' + escape(meta.join(' · ')) + '</small>' : '') +
            '</span></button>' +
            (task.audio_url ? '<button type="button" class="pa-ref-audio-toggle" aria-label="播放录音" data-audio-toggle>' +
              '<img src="assets/demo/meeting-workbench/play.png" alt=""></button><audio preload="none" src="' + escape(task.audio_url) + '" data-reference-audio></audio>' : '') +
            '<button type="button" class="pa-ref-record-more" aria-label="查看示例录音详情"' + trigger + '>' + icon('next') + '</button></article>';
        }).join('');
        if (meetings.length) host.parentElement.querySelector('[data-pa-meeting-empty]')?.remove();
        if (caseOnly) {
          for (const toggle of host.querySelectorAll('[data-audio-toggle]')) {
            const player = toggle.nextElementSibling;
            const update = () => toggle.setAttribute('aria-label', player.paused ? '播放录音' : '暂停录音');
            player.addEventListener('play', update);
            player.addEventListener('pause', update);
            toggle.onclick = () => {
              if (player.paused) player.play().catch(() => toggle.setAttribute('aria-label', '音频暂不可播放'));
              else player.pause();
            };
          }
        }
        return;
      }
      if (!tasks.length && !host.hasAttribute('data-pa-meeting-project')) { host.innerHTML = empty('暂无待办'); return; }
      const overdue = task => globalThis.projectPilotOverdueDays(task);
      const taskTrigger = task => ' data-project-task data-source="' + escape(task.source || 'meeting') + '" data-task="' + escape(task.id) +
        '" data-project="' + escape(task.project) + '" data-actor="' + escape(role) + '" data-risk="' + escape(task.risk || '') + '"';
      const taskProject = task => task.needs_project ? (task.project_hint || '所属项目待确认') : task.project_name;
      const taskRow = (task, reminder = '') =>
        '<button type="button" class="pa-row pa-personal-task"' + taskTrigger(task) + '>' +
        (caseOnly ? '<span class="pa-ref-task-icon" data-case-role="' + escape(task.case_role || '') + '">' +
          icon(({ 技术: 'project', 产品: 'check', 商务: 'project', 售前: 'report' })[task.case_role] || 'tasks') + '</span>' : '') +
        '<span class="pa-ref-task-copy"><b>' + escape(task.title) + '</b><small>' + (task.case_role ? escape(task.case_role) + ' · ' : '') +
        escape(taskProject(task)) + ' · ' + escape(task.assignee || '待分派') + '</small>' +
        (task.due ? '<small class="pa-ref-task-due">' + icon('clock') + escape(shortDate(task.due)) + '截止</small>' : '') +
        (overdue(task) && task.risk ? '<small>' + escape(task.risk) + '</small>' : '') + '</span>' +
        (reminder || overdue(task) ? chip(reminder || '已逾期', 'warn') : '') + icon('next') + '</button>';
      if (host.hasAttribute('data-pa-meeting-project')) {
        const grouped = new Map(projects.map(project => [project.id, { name: project.name, existing: project, items: [] }]));
        for (const task of tasks) {
          const name = taskProject(task);
          const matches = projects.filter(item => item.name === name);
          const existing = matches.length === 1 ? matches[0] : null;
          const key = task.needs_project ? (existing?.id ?? task.project_hint ?? 'meeting-task-' + task.id) : task.project;
          if (!grouped.has(key)) grouped.set(key, { name, existing, items: [] });
          grouped.get(key).items.push(task);
        }
        const groups = [...grouped.values()].sort((a, b) =>
          Number(b.items.some(overdue)) - Number(a.items.some(overdue)));
        const renderGroups = groupList => groupList.map(({ name, existing, items }) => {
          const projectId = existing?.id ?? items.find(task => !task.needs_project)?.project;
          const openInfo = projectId && projectId === newInfoProject;
          const editable = !staticPreview && (role === 'manager' || role === 'business');
          const info = projectId ? '<button class="btn" type="button" data-open-project-info aria-haspopup="dialog">' +
            '<strong>项目信息</strong><span>' + (editable ? '编辑项目信息' : '查看') + '</span>' + icon('next') + '</button>' +
            '<dialog class="pa-project-create-dialog pa-project-content-dialog" data-project-info="' + escape(projectId) + '"' +
            (openInfo ? ' data-new-project="true"' : '') + ' aria-label="项目信息">' +
            '<header><h2>项目信息</h2><button class="btn" type="button" data-close-project-dialog>关闭</button></header>' +
            '<div class="pa-project-knowledge-body"><form><fieldset class="pa-project-info-fields" disabled>' +
            '<label>项目名称<input class="inp" name="name" maxlength="255" required></label>' +
            '<label>客户或业务方<input class="inp" name="customer" maxlength="2000"></label>' +
            '<label>项目目标<textarea class="inp" name="goal" rows="3" maxlength="2000"></textarea></label>' +
            '<label>交付范围<textarea class="inp" name="scope" rows="3" maxlength="2000"></textarea></label>' +
            '<label>项目截止日期<input class="inp" name="deadline" type="date"></label></fieldset>' +
            '<button type="submit" class="btn pri" hidden disabled>保存项目信息</button></form><p role="status"></p></div></dialog>' : '';
          const knowledge = projectId ? '<button class="btn" type="button" data-open-project-knowledge aria-haspopup="dialog">' +
            '<strong>项目知识库</strong><span>' + (editable ? '上传或查看资料' : '查看资料') + '</span>' + icon('next') + '</button>' +
            '<dialog class="pa-project-create-dialog pa-project-content-dialog" data-project-knowledge="' + escape(projectId) + '" aria-label="项目知识库">' +
            '<header><h2>项目知识库</h2><button class="btn" type="button" data-close-project-dialog>关闭</button></header>' +
            '<div class="pa-project-knowledge-body">' +
            (editable ? '<form><label>上传历史资料<input type="file" name="documents" multiple ' +
              'accept=".txt,.md,.pdf,.docx" required></label><small>TXT、Markdown、文字版 PDF 或 DOCX，单份不超过 8 MB。</small>' +
              '<button class="btn pri" type="submit">上传到项目知识库</button></form>' : '') +
            '<p role="status" aria-live="polite"></p><div data-knowledge-documents></div><div data-knowledge-drafts></div></div>' +
            '<dialog class="pa-project-create-dialog pa-project-content-dialog" data-knowledge-preview aria-label="资料正文">' +
            '<header><h2>资料正文</h2><button type="button" class="btn">关闭</button></header><div data-document-text></div></dialog></dialog>' : '';
          const pending = items.filter(task => task.needs_project);
          const suggested = pending[0]?.project_hint || name;
          const actions = role === 'manager' && pending.length ? '<div class="pa-meeting-task-classify">' +
            '<button class="btn" type="button" data-classify-open aria-haspopup="dialog">确认项目归类</button>' +
            '<dialog class="pa-project-create-dialog pa-classify-dialog" aria-labelledby="paClassify-' + pending[0].id + '">' +
            '<form class="pa-report-editor" data-meeting-classify="' + pending.map(task => task.id).join(',') +
            '" data-default-project="' + escape(existing?.id ?? '') + '">' +
            '<h2 id="paClassify-' + pending[0].id + '">确认项目归类</h2><div data-classify-detected><p>会议识别项目 <strong>' + escape(suggested) + '</strong></p>' +
            (existing ? '' : input('新项目名称', 'name', suggested, 'text', false)) + '</div>' +
            (projects.length ? '<div data-classify-existing hidden>' +
              select('选择已有项目', 'project', { '': '请选择项目', ...Object.fromEntries(projects.map(item => [item.id, item.name])) }, '', false) +
              '</div>' : '') +
            '<p>' + pending.length + ' 条会议待办将一起归入目标项目。</p><div class="pa-classify-actions">' +
            '<button class="btn pri" type="submit">' + (existing ? '确认归入识别项目' : '确认新建并归入') + '</button>' +
            (projects.length ? '<button class="btn" type="button" data-classify-switch aria-expanded="false">切换已有项目</button>' : '') +
            '<button class="btn" type="button" data-classify-cancel>取消</button>' +
            '</div><p role="status" aria-live="polite"></p></form></dialog></div>' : '';
          const complete = items.filter(task => ['Closed', '已完成'].includes(task.status)).length;
          const due = items.map(task => task.due).filter(Boolean).sort()[0];
          const progress = items.length ? Math.round(100 * complete / items.length) : 0;
          const state = items.some(overdue) ? chip('已逾期', 'warn') :
            pending.length ? chip('待确认项目', 'neutral') : items.length && complete === items.length ? chip('已完成', 'ok') :
              items.length ? chip('进行中', 'neutral') : '';
          const meta = [items.length + ' 条待办', due ? '最近待办截止 ' + shortDate(due).replaceAll(' ', '') : ''].filter(Boolean).join('　');
          const summary = caseOnly ? '<span class="pa-ref-project-icon">' + icon('project') + '</span><span class="pa-ref-project-copy">' +
            '<strong>' + escape(name) + '</strong><small>' + escape(meta) + '</small><small class="pa-project-deadline" data-project-deadline hidden></small><span class="pa-ref-progress">' +
            '<progress max="100" value="' + progress + '" aria-label="已完成待办比例"></progress><span>' + progress + '%</span></span></span>' + state :
            '<span><strong>' + escape(name) + '</strong><small>' + items.length + ' 条待办</small></span>' + state;
          return '<details class="pa-section pa-report-summary pa-meeting-project-group"' + (openInfo ? ' open' : '') +
            '><summary>' + summary + '</summary>' +
            (projectId ? '<div class="pa-project-management-actions">' + info + knowledge + '</div>' : '') + actions +
            '<div class="pa-project-management-tasks"><h2>项目待办 <span>' + items.length + '</span></h2>' +
            (items.map(task => taskRow(task)).join('') || empty('暂无待办')) + '</div></details>';
        }).join('') || empty('暂无项目');
        if (caseOnly) {
          const risky = groups.filter(group => group.items.some(task => task.risk)).length;
          const late = groups.filter(group => group.items.some(overdue)).length;
          const summary = stateRoot().querySelector('[data-project-ref-summary]');
          if (summary) summary.textContent = '共 ' + groups.length + ' 个项目 · ' + risky + ' 个风险 · ' + late + ' 个逾期';
          host.innerHTML = referenceStats([['全部项目', groups.length, 'project'], ['正常推进', groups.filter(group => !group.items.some(task => task.risk || overdue(task))).length, 'check'],
            ['存在风险', risky, 'tasks', 'amber'], ['已逾期', late, 'clock', 'red']]) +
            '<div class="pa-ref-project-tools"><input class="inp" type="search" data-project-search placeholder="搜索项目名称" aria-label="搜索项目名称">' +
            '</div>' +
            '<div class="pa-ref-tabs" aria-label="项目范围">' + [
              ['all', '全部'], ['own', '我负责'], ['involved', '我参与'], ['active', '进行中'], ['closed', '已完成'],
            ].map(([key, label]) => '<button type="button" aria-pressed="' + (key === 'all') + '" data-project-tab="' + key + '">' + label + '</button>').join('') +
            '</div><div data-project-visible></div>';
          const list = host.querySelector('[data-project-visible]');
          list.innerHTML = renderGroups(groups);
          const projectIndex = document.createElement('div');
          const detail = document.createElement('section');
          detail.hidden = true;
          detail.className = 'pa-project-management';
          detail.innerHTML = '<header class="pa-project-management-nav"><button class="btn" type="button">' +
            icon('next') + '返回项目列表</button><span>项目管理</span></header>';
          projectIndex.append(...host.children);
          host.append(projectIndex, detail);
          const pageHeading = host.parentElement.querySelector('.pa-ref-heading');
          const openProject = card => {
            projectIndex.hidden = true;
            if (pageHeading) pageHeading.hidden = true;
            detail.hidden = false;
            detail.append(card);
            card.open = true;
            const infoPanel = card.querySelector('[data-project-info]');
            detail.querySelector('button').focus();
            infoPanel?.dispatchEvent(new Event('project-detail-open'));
            if (infoPanel?.dataset.newProject && !infoPanel.open) infoPanel.showModal();
          };
          for (const card of [...list.children]) {
            const marker = document.createComment('project');
            card.before(marker);
            card.querySelector(':scope > summary').onclick = event => {
              event.preventDefault();
              if (detail.hidden) {
                openProject(card);
                detail.querySelector('button').onclick = () => {
                  marker.after(card);
                  card.open = false;
                  detail.hidden = true;
                  if (pageHeading) pageHeading.hidden = false;
                  projectIndex.hidden = false;
                  card.querySelector('summary').focus();
                };
              }
            };
            if (card.querySelector('[data-new-project]')) card.querySelector('summary').click();
          }
          const search = host.querySelector('[data-project-search]');
          const tabs = host.querySelectorAll('[data-project-tab]');
          const activate = () => {
            const text = search.value.trim().toLowerCase();
            const tab = host.querySelector('[data-project-tab][aria-pressed=true]').dataset.projectTab;
            const details = list.querySelectorAll(':scope > details');
            groups.forEach((group, index) => {
              const { items } = group;
              const closed = items.length > 0 && items.every(task => ['Closed', '已完成'].includes(task.status));
              const scope = tab === 'all' || (tab === 'closed' && closed) ||
                (tab === 'active' && group.existing && !closed && items.length > 0) ||
                (tab === 'involved' && items.length > 0) ||
                (tab === 'own' && items.some(task => task.assigned_to_current));
              if (details[index]) details[index].hidden = !scope || !details[index].querySelector(':scope > summary strong').textContent.toLowerCase().includes(text);
            });
            list.querySelector('[data-project-filter-empty]')?.remove();
            if (details.length && [...details].every(item => item.hidden)) {
              list.insertAdjacentHTML('beforeend', '<div data-project-filter-empty>' + empty('暂无符合条件的项目') + '</div>');
            }
          };
          search.oninput = activate;
          for (const button of tabs) button.onclick = () => {
            for (const item of tabs) item.setAttribute('aria-pressed', String(item === button));
            activate();
          };
        } else host.innerHTML = renderGroups(groups);
        for (const panel of host.querySelectorAll('[data-project-info], [data-project-knowledge]')) {
          const isInfo = panel.hasAttribute('data-project-info');
          const group = panel.closest('.pa-meeting-project-group');
          const trigger = group.querySelector(isInfo ? '[data-open-project-info]' : '[data-open-project-knowledge]');
          if (isInfo) mountProjectInfo(panel, role);
          else mountProjectKnowledge(panel, role);
          trigger.onclick = () => {
            panel.showModal();
            panel.dispatchEvent(new Event(isInfo ? 'project-detail-open' : 'project-knowledge-open'));
          };
          panel.querySelector('[data-close-project-dialog]').onclick = () => panel.close();
        }
        newInfoProject = undefined;
        for (const form of host.querySelectorAll('[data-meeting-classify]')) {
          const dialog = form.closest('dialog');
          const open = dialog.parentElement.querySelector('[data-classify-open]');
          const cancel = form.querySelector('[data-classify-cancel]');
          open.onclick = () => dialog.showModal();
          cancel.onclick = () => dialog.close();
          dialog.oncancel = event => {
            if (cancel.disabled) event.preventDefault();
          };
          const switchButton = form.querySelector('[data-classify-switch]');
          const defaultProject = Number(form.dataset.defaultProject);
          const primary = form.querySelector('[type="submit"]');
          const defaultLabel = primary.textContent;
          let choosingExisting = false;
          if (switchButton) switchButton.onclick = () => {
            choosingExisting = !choosingExisting;
            form.querySelector('[data-classify-detected]').hidden = choosingExisting;
            form.querySelector('[data-classify-existing]').hidden = !choosingExisting;
            switchButton.setAttribute('aria-expanded', String(choosingExisting));
            switchButton.textContent = choosingExisting ? '使用识别项目' : '切换已有项目';
            primary.textContent = choosingExisting ? '确认归入所选项目' : defaultLabel;
            form.querySelector('[role="status"]').textContent = '';
            if (choosingExisting) form.elements.project.focus();
          };
          form.onsubmit = event => {
            event.preventDefault();
            const create = !choosingExisting && !defaultProject;
            const data = new FormData(form);
            const body = { tasks: form.dataset.meetingClassify.split(',').map(Number) };
            if (create) {
              body.name = data.get('name').trim();
              body.confirm_create = true;
            } else body.project = choosingExisting ? Number(data.get('project')) : defaultProject;
            if (!(create ? body.name : body.project)) {
              form.querySelector('[role="status"]').textContent = create ? '请填写项目名称。' : '请选择所属项目。';
              return;
            }
            submitProject(form, body);
          };
        }
        return;
      }
      const priority = caseOnly
        ? assigned.filter(task => overdue(task) && task.risk).sort((a, b) => overdue(b) - overdue(a))[0] : null;
      const focusCard = priority ? '<section class="pa-work-focus pa-meeting-inbox-focus"><div><header class="pa-focus-head">' +
        chip('项目风险', 'warn') + chip('已逾期 ' + overdue(priority) + ' 天', 'warn') + '</header>' +
        '<h2>' + escape(priority.title) + '</h2><p class="pa-focus-context">' +
        escape(taskProject(priority) + ' · ' + priority.assignee) + '</p>' +
        '<p class="pa-focus-context">' + escape(priority.risk) + '</p></div>' +
        (caseOnly ? referenceArt('risk') : '') +
        '<button type="button" class="btn pri"' + taskTrigger(priority) + '>查看任务' + icon('next') + '</button></section>' : '';
      const employeeView = caseOnly && role !== 'manager' && role !== 'leader';
      const reminder = globalThis.projectPilotDeadlineReminder;
      const urgent = employeeView ? assigned.filter(task => task.id !== priority?.id && reminder(task)).sort((a, b) => a.due.localeCompare(b.due)) : [];
      const remaining = assigned.filter(task => task.id !== priority?.id && !urgent.includes(task));
      const deadlineSection = urgent.length ? section('截止提醒', urgent.map(task => taskRow(task, reminder(task))).join('')) : '';
      const metrics = caseOnly ? referenceStats([
        ['已逾期', assigned.filter(overdue).length, 'clock', 'red'],
        ['项目风险', assigned.filter(task => task.risk && overdue(task)).length, 'check', 'amber'],
        ['待办总数', assigned.length, 'tasks'],
      ]) : '';
      const names = [...new Set(remaining.map(taskProject))];
      const filter = caseOnly && names.length > 1 ? '<select class="inp pa-ref-select" data-inbox-filter aria-label="筛选待办项目">' +
        '<option value="">全部项目</option>' + names.map(name => '<option>' + escape(name) + '</option>').join('') + '</select>' : '';
      const remainingTitle = priority || urgent.length ? '待办' :
        role === 'manager' ? '已分派的会议待办' : '分派给我的会议待办';
      const remainingList = caseOnly && remaining.length ? '<div class="pa-ref-task-list"><header class="pa-ref-list-heading"><h2>' +
        remainingTitle + '</h2>' + filter + '</header><section class="pa-section" data-ref-task-rows></section></div>' :
        remaining.length ? section(remainingTitle, remaining.map(task => taskRow(task)).join('')) : '';
      host.innerHTML = metrics + focusCard + deadlineSection + remainingList + (assigned.length ? '' : empty('暂无待办'));
      const rows = host.querySelector('[data-ref-task-rows]');
      if (rows) {
        const select = host.querySelector('[data-inbox-filter]');
        const renderTasks = () => { rows.innerHTML = remaining.filter(task => !select?.value || taskProject(task) === select.value)
          .map(task => taskRow(task)).join(''); };
        if (select) select.onchange = renderTasks;
        renderTasks();
      }
    } catch (error) {
      if (host.isConnected) host.textContent = error.message;
    }
  }

  window.addEventListener('work-meeting-parsed', () => {
    if (mobile && (panel === 'record' || panel === 'tasks') && !document.querySelector('dialog[open], #mask.show')) renderMobile();
  });

  function renderMobile() {
    if (!mobile) return;
    if (panel === 'report' && actor && localReportWorkspace && !liveReportEnabled() && !read().active) act('activate');
    const state = read();
    const view = demo.forActor(state, actor);
    const screens = {
      tasks: taskHome, task: taskDetail, blocker: blockerDetail, report: reportHome, record: recordHome,
      'report-history': reportHistory, 'report-history-detail': reportHistoryDetail,
      'record-save': recordSave, 'recording-detail': recordingDetail, projects: managerProjects, 'mobile-project': mobileProject,
    };
    const editable = formNames[panel];
    const content = !actor ? heading('选择演示账号', '链接中的账号不可用。请选择账号进入工作台。') :
      editable ? heading(editable, '', true) + operationalForm(state, panel, ref, actor) : (screens[panel] || taskHome)(state, view);
    if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = ''; }
    stateRoot().dataset.paPanel = panel;
    stateRoot().innerHTML = '<header class="pa-topbar"><div><span class="pa-brand-mark">' + icon('project') + '</span><span>项目工作台</span></div>' +
      '<label class="pa-identity"><span class="pa-mobile-only-label">切换演示身份</span><select class="inp" data-pa-account aria-label="切换演示身份">' +
      identityOptions(state) +
      '</select></label></header><main class="pa-mobile-content">' +
      (!caseOnly && actor && (panel === 'projects' && actor !== roles.business || panel === 'tasks' && !liveReportEnabled()) ? '<div class="pa-mobile-strip"><span>演示数据</span>' +
        (new URLSearchParams(location.search).get('meetingApi') === '1'
          ? '<a href="/pilot/workflow?actor=' + workflowActor(actor) + '">项目管理联调</a>'
          : '<a href="?review=home">PC 工作台</a>') + '</div>' : '') +
      (notices ? '<div class="pa-message" role="status">' + icon('check') + escape(notices) + '</div>' : '') +
      content + '</main>' + (!actor || back || editable || leader(actor) ? '' : mobileNav(state));
    loadPlayer(stateRoot());
    loadMeetingTasks(stateRoot().querySelector('[data-pa-meeting-tasks]'), actor);
    loadProjectPanel(stateRoot().querySelector('[data-pa-personal-native]'), false, actor);
    loadProjectPanel(stateRoot().querySelector('[data-pa-business-projects]'), true, actor);
    const liveReport = stateRoot().querySelector('[data-live-report]');
    mountLiveReport(liveReport);
    if (liveReportEnabled() && (!liveReport || liveReport.querySelector('[name="live-date"]').value !== day())) {
      refreshLiveReportBadge(stateRoot().querySelector('[data-pa="nav-report"]'));
    }
  }

  function workItems(state, account) {
    if (!hasFeature('base')) return [];
    if (!state.active) return [];
    const view = demo.forActor(state, account);
    const prefix = (type, item, owner, status, label) => ({
      id: 'pilot-' + type + ':' + item.id, pilotType: type, pilotRef: item.id,
      title: type === 'blocker' ? item.note : item.title, projectId: item.project,
      ownerAccountId: owner, status, label, dueAt: item.due,
      scheduledDate: item.due, kind: type === 'blocker' ? 'risk' : 'followup',
    });
    const blockers = view.blockers.map(item => {
      const review = item.status === 'verify';
      const actionable = review ? item.verifier === account : item.status === 'open' &&
        (item.owner === account || demo.manages(state, account, item.project) && view.queue.includes(item));
      const assignee = actionable ? account : review ? item.verifier : item.owner || view.projects.find(project => project.id === item.project)?.owner;
      const status = item.status === 'resolved' ? 'ready' : actionable ? 'pending' : 'running';
      return { ...prefix('blocker', item, assignee, status, demo.blockerLabel(item)),
        source: taskBy(state, item.task)?.title, action: actionable
          ? review ? '去复核' : item.owner === account && !item.escalated ? '提交处理结果' : item.owner ? '协调处理' : '去分派'
          : '查看卡点' };
    });
    const actingOn = new Set(blockers.filter(item => item.status === 'pending').map(row =>
      view.blockers.find(item => item.id === row.pilotRef).task));
    const tasks = view.tasks.filter(item => !actingOn.has(item.id)).map(item => {
      const review = item.status === 'review';
      const reviewer = review ? demo.reviewerForTask(state, item) : '';
      const blocked = openBlockers(state, item.id).length > 0;
      const status = item.status === 'done' ? 'ready' : blocked ? 'running' :
        review || item.status === 'handoff' ? 'pending' : item.status === 'waiting' ? 'confirmed' : 'running';
      return { ...prefix('task', item, reviewer || item.owner, status, blocked ? '有卡点' : demo.taskLabel(item)),
        source: demo.taskRole(item), canEdit: item.status !== 'done' && demo.manages(state, account, item.project),
        action: reviewer === account ? '核对交付' :
          item.status === 'handoff' && item.owner === account ? '确认接手' : '查看任务' };
    });
    const period = demo.briefPeriod();
    const briefs = leader(account) ? view.projects.map(project => demo.projectBrief(state, account, project.id, period))
      .filter(brief => brief?.canAdvance).map(brief => ({
        id: 'pilot-brief:' + brief.project.id, pilotType: 'brief', pilotRef: brief.project.id, projectId: brief.project.id,
        ownerAccountId: account, status: 'pending', kind: 'decision', title: briefActions[brief.stage],
        source: brief.period, label: briefStages[brief.stage], action: '查看汇报',
      })) : [];
    return [...blockers, ...tasks, ...briefs];
  }

  function desktopEntry() {
    const host = document.querySelector('#projectAgentDesk');
    if (!host || !bridge) return;
    const account = bridge.account();
    const state = read();
    host.hidden = !people[account] || !hasFeature('base');
    if (host.hidden) { host.innerHTML = ''; return; }
    const mobileParams = new URLSearchParams({
      review: manager(account) || leader(account) ? 'project-agent-supervisor' : 'project-agent-mobile',
      actor: account,
    });
    const live = new URLSearchParams(location.search).get('meetingApi') === '1';
    if (!live||staticPreview) mobileParams.set('preview', 'static');
    if (live) mobileParams.set('meetingApi', '1');
    host.innerHTML = '<a class="btn" href="?' + escape(mobileParams.toString()) + '">移动端</a>' +
      (live ? '<a class="btn" href="/pilot/workflow?actor=' + workflowActor(account) + '">' + (account === roles.business ? '历史联调 · 新建项目' : '项目管理历史联调') + '</a><a class="btn" href="/pilot/codex-time">Codex 使用与项目工时</a><a class="btn" href="/pilot/tasks">历史联调 · OpenProject 任务</a>' : '') +
      '<button class="btn" type="button" data-act="open-page-prd" data-page-prd-route="project-agent-technology" aria-controls="pagePrdDrawer" aria-expanded="false">技术选型方案</button>' +
      (!state.active ? btn('载入项目演示', 'activate-desk') : '') + assistantTools(account);
  }

  function renderProjectPane() {
    const host = document.querySelector('#projectAgentProject');
    if (!host || !bridge) return;
    const state = read();
    const account = bridge.account();
    const view = demo.forActor(state, account);
    if (!hasFeature('base')) {
      for (const section of [host, document.querySelector('#projectAgentDecision'), document.querySelector('#projectAgentReports')]) {
        if (section) { section.hidden = true; section.replaceChildren(); }
      }
      return;
    }
    const projectId = host.dataset.paProject;
    const decisionHost = document.querySelector('#projectAgentDecision');
    if (decisionHost) {
      decisionHost.innerHTML = leader(account) ? briefSection(state, account, projectId) : '';
      decisionHost.hidden = !decisionHost.innerHTML;
    }
    const reportsHost = document.querySelector('#projectAgentReports');
    if (reportsHost) {
      const showFacts = !leader(account) || !view.projects.some(project => project.id === projectId);
      const reports = showFacts ? view.reports.map(entry => ({ ...entry, rows: entry.rows.filter(row => row.project === projectId) })).filter(entry => entry.rows.length) : [];
      const meetings = showFacts ? archivedMeetings(view, projectId) : [];
      const brief = briefSection(state, account, projectId);
      reportsHost.hidden = !state.active || (!reports.length && !meetings.length && !brief);
      reportsHost.innerHTML = reportsHost.hidden ? '' :
        brief + (reports.length ? section('已提交日报', reportTotal({ reports })) : '') +
        (meetings.length ? section('已确认会议', meetings.map(item => '<details class="pa-report-summary"><summary><span>' + escape(item.title) +
          '</span>' + chip('已发布', 'ok') + '</summary><div class="pa-evidence"><p>' + escape(item.summary) + '</p>' +
          btn('查看录音与纪要', 'desk-meeting', item.id) + '</div></details>').join('')) : '');
    }
    const project = view.projects.find(item => item.id === projectId);
    if (!state.active || !project) { host.hidden = true; return; }
    host.hidden = false;
    const tasks = view.tasks.filter(task => task.project === projectId);
    const progress = demo.projectProgress(state, account, projectId);
    const current = tasks.find(task => task.status !== 'done' && task.required !== false);
    const blockers = view.blockers.filter(item => item.project === projectId && item.status !== 'resolved');
    host.innerHTML = (blockers.length ? section('需要关注', blockers.map(item => blockerRow(state, item, true)).join('')) : '') +
      section('项目进度', '<div class="pa-project-summary"><div>' + progressLine(progress) + '</div>' +
        (current ? '<div><span class="pa-muted">' + (manager(account) || leader(account) ? '下一交付' : '我的下一交付') +
          '</span><button class="btn sm gho" data-pa="desk-task" data-ref="' +
          escape(current.id) + '">' + escape(current.title) + '</button></div>' : '') + '</div>',
        progressStatus(progress)) +
      (view.tasks.some(task => task.project === projectId && task.events?.length)
        ? section('最近进展', projectActivity(view, projectId)) : '');
  }

  function projectActivity(view, projectId) {
    const events = view.tasks.filter(task => task.project === projectId).flatMap(task => (task.events || []).map(entry =>
      ({ ...entry, text: task.title + ' · ' + entry.text })));
    return trace(events.sort((a, b) => a.at.localeCompare(b.at)).slice(-3));
  }

  function projectTaskRows(state, account, projectId) {
    const view = demo.forActor(state, account);
    return view.tasks.filter(task => task.project === projectId).map(task => {
      const blocked = openBlockers(state, task.id).length > 0;
      return { title: task.title, source: demo.taskRole(task), owner: person(task.owner), due: task.due,
        status: blocked ? '有卡点' : demo.taskLabel(task), tone: blocked ? 'warn' : task.status === 'done' ? 'ok' : 'mut',
        action: btn('查看任务', 'desk-task', task.id) };
    });
  }

  function openDesk(action, id) {
    if (!hasFeature('base')) return;
    const drawer = document.querySelector('#projectAgentDrawer');
    const state = read();
    const account = bridge.account();
    if (action === 'create-project' && !(bridge.canCreateProject?.(account) ?? manager(account))) {
      bridge.notify?.('当前账号没有创建项目权限', 'warn');
      return;
    }
    const view = demo.forActor(state, account);
    const item = view.blockers.find(entry => entry.id === id);
    const task = view.tasks.find(entry => entry.id === id);
    const meeting = action === 'meeting' && hasFeature('extract') ? view.meetings.find(entry => entry.id === id && entry.status === 'published') : null;
    const deliverable = action === 'deliverable' ? view.projects.flatMap(project =>
      demo.taskDeliverables(state, account, project.id)).find(entry => entry.id === id) : null;
    if ((action === 'blocker' && !item) || (action === 'task' && !task) ||
      (!item && !task && !deliverable && !meeting && !['create-project', 'send-brief', 'publish-project-brief'].includes(action))) { drawer.close(); desktopDetail = null; return; }
    desktopDetail = { action, id };
    const title = action === 'blocker' ? item.note : action === 'task' ? task.title : (meeting || deliverable)?.title || formNames[action];
    const projectId = (item || task || deliverable || meeting)?.project || (action === 'publish-project-brief' ? id : '');
    const canReviewDraft = deliverable?.status === 'draft' && (demo.manages(state, account, projectId) ||
      demo.reviewerForTask(state, taskBy(state, deliverable.task)) === account);
    if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = ''; }
    drawer.innerHTML = '<header class="pa-drawer-head"><div><h2 id="projectAgentDrawerTitle">' + escape(title) + '</h2>' +
      (projectId ? '<p>' + escape(projectTitle(state, projectId)) + '</p>' : '') + '</div>' + btn('关闭', 'close-desk') + '</header><div class="pa-drawer-body">' +
      (action === 'blocker' ? blockerContent(state, item, account) : action === 'task'
        ? taskContent(state, task, view, account, true) : deliverable
          ? section('草稿 v' + deliverable.version, '<p class="pa-paragraph pa-deliverable-text">' + escape(deliverable.text) + '</p>',
            canReviewDraft ? btn('确认已审阅', 'review-task-deliverable', id, true) : chip(deliverable.status==='reviewed'?'已审阅':'待审阅'))
          : meeting ? publishedMeeting(meeting, view, 'desk-task') : operationalForm(state, action, id, account)) + '</div>';
    if (!drawer.open) drawer.showModal();
    if (meeting) loadPlayer(drawer);
  }

  function update() {
    desktopEntry();
    renderProjectPane();
    renderMobile();
  }

  function activateDesktop() {
    if (!hasFeature('base')) return;
    if (!read().active) act('activate');
    update();
  }

  function reschedule(id, start, due) {
    try {
      act('schedule-task', { task: id, start, due });
      update();
      return true;
    } catch (error) {
      bridge.notify?.(error.message);
      return false;
    }
  }

  function moveDeadline(id, due) {
    const state = read();
    const task = taskBy(state, id);
    if (!task) return false;
    const project = state.projects.find(project => project.id === task.project);
    return reschedule(id, task.start || project.created, due);
  }
  function digestRows(element) {
    const wrapper = element.closest('form') || document.querySelector('[data-pa-form="submit-report"]');
    if (!wrapper) return reportEdits || [];
    const values = new FormData(wrapper);
    return (reportEdits || []).map((item, index) => ({ ...item, text: values.get('line-' + index) ?? item.text,
      project: values.get('project-' + index) ?? item.project }));
  }
  async function saveForm(event) {
    const formNode = event.target.closest('[data-pa-form]');
    if (!formNode) return;
    event.preventDefault();
    const type = formNode.dataset.paForm;
    const id = formNode.dataset.ref;
    const values = Object.fromEntries(new FormData(formNode));
    const account = mobile ? actor : bridge.account();
    try {
      requireOperation(type, values);
      const fields = { ...values, id, task: values.task || id };
      if (type === 'publish-project-brief') fields.project = id;
      if (type === 'submit-report') {
        if (writingAttachments) throw new Error('附件正在保存，请稍后提交。');
        const rows = digestRows(formNode);
        const missing = rows.find(row => !row.text?.trim() && !row.attachments?.length);
        if (missing) {
          reportEdits = rows;
          reportInvalid = reportEditing = missing.id;
          renderMobile();
          const alert = stateRoot().querySelector('[data-pa-error]');
          alert.textContent = '请补齐已定位的进展，再确认提交。';
          alert.hidden = false;
          showReportEditor(missing.id);
          return;
        }
        Object.assign(fields, { rows, revise: reportRevision, workDate: id });
      }
      if (type === 'save-recording') {
        const file = values.audioFile?.size ? values.audioFile : null;
        const audioKey = file ? crypto.randomUUID() : '';
        if (file) {
          const button = formNode.querySelector('[type="submit"]');
          button.disabled = true;
          try { await localRecord('recordings', audioKey, file); } finally { button.disabled = false; }
        }
        if (!bridge.mobileMeetingAccount?.(account)) throw new Error('当前演示账号不能保存会议录音。');
        const item = bridge.submitMobileMeeting(file || new File([], '模拟会议录音.wav', {type:'audio/wav'}), {
          projectId: values.project || null, recordingName: values.title.trim(), audioKey,
          visibility: values.project ? 'project' : 'private', fail: Boolean(values.fail),
          duration: ref === 'upload' ? '待识别' : timerText(counter()),
          onSettled: meeting => {
            if (actor !== account || panel !== 'record') return;
            renderMobile();
            if (meeting.stage === 'ready' && !document.querySelector('dialog[open], #mask.show')) showMobileMeeting(meeting);
          },
        });
        if (!item) throw new Error('保存失败，请检查会议权限及文件格式。');
        recording = null;
        notices = '录音已保存，正在生成纪要。';
        switchPanel('record');
        return;
      }
      if (type === 'publish-meeting') fields.task = values.task || '';
      const state = act(type, fields, account);
      if (type === 'submit-report') {
        reportEdits = null; reportEditing = reportInvalid = ''; reportRevision = false; reportProjectPicker = false;
        notices = '日报已提交，进展已同步到项目。';
        switchPanel('report');
      } else if (type === 'publish-meeting') {
        notices = '录音与纪要已归档到项目资料。' +
          (fields.action?.trim() ? (values.task ? '已补充到关联任务。' : '行动项已派发。') : '');
        switchPanel('record');
        switchPanel('recording-detail', id, true);
      } else if (type === 'report-blocker') {
        const item = [...state.blockers].reverse().find(entry => entry.task === id && entry.note === values.note.trim() && entry.status !== 'resolved');
        notices = item?.owner ? '已交给' + person(item.owner) + '处理。' : '已交给项目负责人分派。';
        if (mobile) { switchPanel('tasks'); switchPanel('blocker', item?.id, true); }
        else openDesk('blocker', item?.id);
      } else if (type === 'create-project') {
        document.querySelector('#projectAgentDrawer')?.close();
        desktopDetail = null;
        bridge.openProject(state.projects.at(-1).id);
      } else if (!mobile && ['review-task', 'schedule-task', 'task-update', 'submit-result'].includes(type)) {
        openDesk('task', id);
      } else if (type === 'publish-project-brief') {
        if (mobile) {
          briefDrafts.delete(formNode.querySelector('[data-pa-brief-draft]')?.value);
          back = back?.back || null;
          panel = 'mobile-project';
          ref = id;
          projectTab = 'brief';
          notices = ({ approve: '已批准本期汇报。', adjust: '已记录调整意见。', return: '已退回主管补充。' })[values.decision] ||
            (account === roles.department ? '部门建议已提交，待领导决策。' : '汇报已提交，待部门处理。');
          window.scrollTo(0, 0);
        }
        else {
          document.querySelector('#projectAgentDrawer')?.close();
          desktopDetail = null;
          bridge.notify?.('汇报已更新', 'ok');
        }
      } else if (type === 'send-brief') {
        notices = '汇报已确认上送。';
        if (mobile) switchPanel('projects');
        else { document.querySelector('#projectAgentDrawer')?.close(); desktopDetail = null; }
      } else if (['manage-blocker', 'resolve-blocker', 'verify-blocker', 'reject-resolution'].includes(type)) {
        if (mobile) {
          notices = type === 'verify-blocker' ? '卡点已解决。' : '处理结果已保存。';
          switchPanel('tasks');
          switchPanel('blocker', id, true);
        } else openDesk('blocker', id);
      } else if (mobile) {
        notices = '任务进展已保存，下次日报会带入。';
        switchPanel('tasks');
        switchPanel('task', id, true);
      }
      update();
    } catch (error) {
      const message = formNode.querySelector('[data-pa-error]');
      if (message) {
        message.textContent = error.message;
        message.hidden = false;
        if (type !== 'submit-report') message.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  async function attachReportFiles(input) {
    const selected = [...input.files];
    if (!selected.length) return;
    const rowKey = input.closest('[data-report-row-key]').dataset.reportRowKey;
    const author = actor;
    writingAttachments++;
    try {
      const saved = await Promise.allSettled(selected.map(async file => {
        const id = 'report-file-' + crypto.randomUUID();
        await localRecord('report-files', id, file);
        return { id, name: file.name, type: file.type, size: file.size };
      }));
      if (actor !== author || panel !== 'report') return;
      reportEdits = digestRows(stateRoot());
      const row = reportEdits.find(item => item.id === rowKey);
      if (!row) return;
      const attachments = saved.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
      row.attachments = [...(row.attachments || []), ...attachments];
      notices = attachments.length === selected.length ? '已添加 ' + attachments.length + ' 个附件。' : '部分附件无法保存，可重新选择。';
      renderMobile();
    } finally { writingAttachments--; }
  }

  async function openReportFile(id) {
    const account = mobile ? actor : bridge.account();
    const state = read();
    const submitted = demo.forActor(state, account).reports.flatMap(entry => entry.rows);
    const draft = mobile && panel === 'report' ? digestRows(stateRoot()) : [];
    const history = mobile && panel === 'report-history-detail' ? historyReports(state, account)
      .find(item => item.workDate === ref) : null;
    const historyRows = history ? [...history.rows, ...history.previous.flatMap(version => version.rows)] : [];
    const file = [...draft, ...submitted, ...historyRows].flatMap(row => row.attachments || []).find(item => item.id === id);
    if (!file) return;
    const dialog = document.querySelector('#projectAgentAttachment');
    try {
      const blob = file === reportSampleAttachment ? new Blob([file.contents], { type: file.type }) :
        await localRecord('report-files', file.id);
      if (!blob) throw new Error('本地附件不可用。');
      if (account !== (mobile ? actor : bridge.account())) return;
      if (attachmentUrl) URL.revokeObjectURL(attachmentUrl);
      attachmentUrl = URL.createObjectURL(blob);
      dialog.innerHTML = '<header class="pa-drawer-head"><h2 id="projectAgentAttachmentTitle">' + escape(file.name) +
        '</h2>' + btn('关闭', 'close-report-file') + '</header><div class="pa-attachment-body">' +
        (isImage(file) ? '<img alt="' + escape(file.name) + '" src="' + attachmentUrl + '">' : '') +
        '<a class="btn" href="' + attachmentUrl + '" download="' + escape(file.name) + '">下载附件</a></div>';
    } catch (error) {
      dialog.innerHTML = '<header class="pa-drawer-head"><h2 id="projectAgentAttachmentTitle">附件不可用</h2>' +
        btn('关闭', 'close-report-file') + '</header><p class="pa-attachment-body">' + escape(error.message) + '</p>';
    }
    if (!dialog.open) dialog.showModal();
  }

  function handleClick(event) {
    const control = event.target.closest('[data-pa]');
    if (!control) return;
    const action = control.dataset.pa;
    const id = control.dataset.ref;
    notices = '';
    try {
      requireOperation(action);
      if (action === 'choose-report-files') control.closest('[data-report-row-key]').querySelector('[data-pa-report-files]').click();
      else if (action === 'view-report-file') openReportFile(id);
      else if (action === 'clear-report-history-date') {
        reportHistoryDate = '';
        renderMobile();
        stateRoot().querySelector('[data-pa-report-history-date]')?.focus();
      }
      else if (action === 'close-report-file') document.querySelector('#projectAgentAttachment').close();
      else if (action === 'remove-report-file') {
        reportEdits = digestRows(control);
        const row = reportEdits.find(item => item.id === control.closest('[data-report-row-key]').dataset.reportRowKey);
        if (row) row.attachments = row.attachments.filter(file => file.id !== id);
        renderMobile();
      } else if (action.startsWith('nav-')) switchPanel(action.slice(4));
      else if (action === 'back') {
        const destination = back;
        if (destination) {
          panel = destination.panel; ref = destination.ref; back = destination.back;
          projectTab = destination.projectTab || 'overview';
          renderMobile();
          const jump = [...stateRoot().querySelectorAll('[data-pa]')].find(el =>
            el.dataset.pa === destination.trigger && el.dataset.ref === destination.triggerRef);
          const evidence = jump?.closest('.pa-decision-evidence');
          if (evidence) evidence.open = true;
          (jump || stateRoot().querySelector('[data-pa-heading]'))?.focus({ preventScroll: true });
          window.scrollTo(0, destination.scroll || 0);
        } else switchPanel('tasks');
      } else if (action === 'project-tab') {
        if (panel !== 'mobile-project' || !['overview', 'tasks', 'brief'].includes(id)) return;
        projectTab = id;
        renderMobile();
        stateRoot().querySelector('[data-pa="project-tab"][aria-current="true"]')?.focus({ preventScroll: true });
        window.scrollTo(0, 0);
      } else if (action === 'mobile-brief') {
        const [projectId, period] = id.split(':');
        reportPeriod = period;
        switchPanel('mobile-project', projectId, true, 'brief');
      } else if (action === 'mobile-project') {
        reportPeriod = '';
        switchPanel('mobile-project', id, true);
      } else if (action === 'activate-desk') activateDesktop();
      else if (action === 'desk-project') bridge.openProject(id);
      else if (action === 'desk-blocker') openDesk('blocker', id);
      else if (action === 'desk-task') openDesk('task', id);
      else if (action === 'desk-meeting') openDesk('meeting', id);
      else if (action === 'desk-deliverable') openDesk('deliverable', id);
      else if (action === 'draft-task-deliverable') {
        const state = act(action, { task: id, deliverableType: control.dataset.deliverableType });
        const task = taskBy(state, id);
        const draft = demo.taskDeliverables(state, bridge.account(), task.project).filter(item =>
          item.task === id && item.type === control.dataset.deliverableType).at(-1);
        if (draft) openDesk('deliverable', draft.id);
      } else if (action === 'review-task-deliverable') {
        act(action, { id });
        openDesk('deliverable', id);
      }
      else if (action === 'desk-create') bridge.openProjectCreation();
      else if (action === 'desk-brief') openDesk('send-brief');
      else if (action === 'close-desk') { document.querySelector('#projectAgentDrawer').close(); desktopDetail = null; }
      else if (action === 'accept-task') {
        act(action, { task: id });
        notices = '已确认接手。';
        if (mobile) renderMobile(); else openDesk('task', id);
      }
      else if (action === 'simulate-overdue') { act(action, { id }); if (!mobile) openDesk('blocker', id); update(); }
      else if (action === 'retry-recording') { act(action, { id }); notices = '已生成纪要草稿。'; renderMobile(); }
      else if (action === 'mobile-meeting') {
        const meeting = bridge.mobileRecordedMeetings?.(actor).find(item => item.id === id);
        if (meeting?.stage === 'ready') showMobileMeeting(meeting);
        else if (meeting?.stage === 'failed') {
          const account = actor;
          bridge.retryMobileMeeting?.(id, item => {
            if (actor !== account || panel !== 'record') return;
            renderMobile();
            if (item.stage === 'ready') showMobileMeeting(item);
          });
          renderMobile();
        }
      }
      else if (action === 'start-record') { recording = { owner: actor, started: Date.now(), total: 0 }; renderMobile(); }
      else if (action === 'pause-record') {
        if (recording.started) { recording.total += Date.now() - recording.started; recording.started = null; }
        else recording.started = Date.now();
        renderMobile();
      } else if (action === 'finish-record') {
        if (recording.started) recording.total += Date.now() - recording.started;
        recording.started = null;
        switchPanel('record-save', 'recorded', true);
      } else if (action === 'upload-record') switchPanel('record-save', 'upload', true);
      else if (action === 'play-evidence') {
        const player = control.closest('.pa-source-audio')?.querySelector('[data-pa-player]');
        if (player?.src) {
          player.currentTime = 0;
          player.play().catch(() => {
            if (mobile) { notices = '音频暂时无法播放，会议纪要仍可查看。'; renderMobile(); }
            else bridge.notify?.('音频暂时无法播放，会议纪要仍可查看。');
          });
        }
      }
      else if (action === 'revise-report' || action === 'cancel-revision') {
        reportRevision = action === 'revise-report';
        reportEdits = null; reportEditing = reportInvalid = ''; reportProjectPicker = false;
        renderMobile();
      } else if (action === 'edit-report-row') {
        reportEdits = digestRows(control);
        reportEditing = reportEditing === id ? '' : id;
        if (!reportEditing) reportInvalid = '';
        renderMobile();
        if (reportEditing) showReportEditor(id);
        else stateRoot().querySelector('[data-pa="edit-report-row"][data-ref="' + CSS.escape(id) + '"]')?.focus({ preventScroll: true });
      } else if (action === 'remove-report-row') {
        reportEdits = digestRows(control).filter((_, index) => index !== Number(id));
        reportEditing = reportInvalid = '';
        renderMobile();
      } else if (action === 'add-report-row') {
        addReportProgress(control, id);
      } else if (action === 'toggle-report-project' || action === 'save-report-draft') {
        reportEdits = digestRows(control);
        if (action === 'save-report-draft') {
          if (writingAttachments) throw new Error('附件正在保存，请稍后保存草稿。');
          act('save-report', { rows: reportEdits, revise: reportRevision, workDate: reportEditDate });
          notices = '日报草稿已保存。';
        } else {
          reportProjectPicker = !reportProjectPicker;
        }
        renderMobile();
        if (action === 'toggle-report-project') {
          stateRoot().querySelector('[name="new-report-project"], [data-pa="toggle-report-project"]')?.focus();
        }
      } else if (!mobile && formNames[action]) openDesk(action, id);
      else switchPanel(action, id, true);
    } catch (error) {
      if (mobile) { notices = error.message; renderMobile(); }
      else bridge.notify?.(error.message);
    }
  }
  function keepBriefDraft(event) {
    if (!event.target.matches('[name="decision"], [name="note"]')) return;
    const form = event.target.closest('#projectAgentMobile [data-pa-form="publish-project-brief"]');
    const key = form?.querySelector('[data-pa-brief-draft]')?.value;
    if (!key) return;
    const values = new FormData(form);
    briefDrafts.set(key, { decision: values.get('decision'), note: values.get('note') });
  }

  function addReportProgress(control, project) {
    if (!project || !demo.canAccess(read(), actor, project)) return;
    reportEdits = digestRows(control);
    const id = 'manual-' + crypto.randomUUID();
    reportEdits.push({ id, project, text: '', source: '人工补充', details: '' });
    reportEditing = id;
    reportInvalid = '';
    reportProjectPicker = false;
    renderMobile();
    showReportEditor(id);
  }

  function handleChange(event) {
    keepBriefDraft(event);
    if (event.target.matches('[data-pa-report-files]')) { attachReportFiles(event.target); return; }
    if (event.target.matches('[data-pa-report-history-date]')) {
      reportHistoryDate = event.target.value;
      const hadFocus = document.activeElement === event.target;
      renderMobile();
      if (hadFocus) stateRoot().querySelector('[data-pa-report-history-date]')?.focus({ preventScroll: true });
      return;
    }
    if (event.target.matches('[data-pa-brief-period]')) {
      reportPeriod = event.target.value;
      if (mobile) renderMobile(); else renderProjectPane();
      return;
    }
    if (event.target.matches('[data-pa-account]')) {
      if (!Object.hasOwn(people, event.target.value)) return;
      if (recording?.started) { recording.total += Date.now() - recording.started; recording.started = null; }
      actor = event.target.value;
      bridge.mobileMeetingAccount?.(actor);
      if (!caseOnly && !read().active) act('activate');
      try { sessionStorage.setItem('workAccountId', actor); } catch { /* optional in demo mode */ }
      reportEdits = null; reportEditing = reportInvalid = ''; reportRevision = false; reportProjectPicker = false; notices = '';
      reportEditDate = reportHistoryDate = '';
      reportPeriod = '';
      switchPanel(!caseOnly && leader(actor) ? 'projects' : 'tasks');
    }
    if (event.target.matches('[name="new-report-project"]') && panel === 'report') {
      addReportProgress(event.target, event.target.value);
      return;
    }
    if (event.target.matches('[data-pa-row] select') && panel === 'report') {
      const key = event.target.closest('[data-report-row-key]').dataset.reportRowKey;
      reportEdits = digestRows(event.target);
      renderMobile();
      const target = stateRoot().querySelector('[data-report-row-key="' + CSS.escape(key) + '"] select');
      target?.focus();

    }
  }

  function mountMobile(reviewer) {
    const root = stateRoot();
    const query = new URLSearchParams(location.search);
    const requested = query.get('actor');
    const current = bridge.account();
    const target = query.get('item');
    const directProject = query.get('project');
    if (query.has('actor') || target || directProject) {
      const account = requested ?? current;
      actor = Object.hasOwn(people, account) ? account : '';
    } else {
      actor = reviewer ? (manager(current) || current === roles.department ? current : roles.supervisor) :
        (demo.forActor(read(), current).projects.length && !leader(current) ? current : roles.employee);
    }
    mobile = true;
    root.hidden = false;
    root.classList.add('pa-reference-workbench');
    document.body.classList.add('pa-mobile-open');
    bridge.loginOverlay?.(false);
    back = null; ref = ''; reportPeriod = ''; projectTab = 'overview'; notices = '';
    panel = !caseOnly && leader(actor) ? 'projects' : 'tasks';
    if (!actor) {
      renderMobile();
      return;
    }
    if (caseOnly && ![roles.supervisor, roles.sales, roles.business, roles.product, roles.employee, roles.executive].includes(actor)) actor = roles.supervisor;
    bridge.mobileMeetingAccount?.(actor);
    if (!caseOnly && !read().active) act('activate');
    try { sessionStorage.setItem('workAccountId', actor); } catch { /* optional in demo mode */ }
    if (query.get('tab') === 'report' && !leader(actor)) panel = 'report';
    if (query.get('tab') === 'record' && !leader(actor)) panel = 'record';
    if (query.get('tab') === 'projects') panel = 'projects';
    if (!ticker) ticker = setInterval(() => {
      const clock = document.querySelector('#paTimer');
      if (clock && recording?.owner === actor) clock.textContent = timerText(counter());
    }, 250);
    if (caseOnly) { renderMobile(); return; }
    if (directProject && demo.canAccess(read(), actor, directProject)) {
      panel = 'mobile-project';
      ref = directProject;
      const tab = query.get('tab');
      projectTab = tab === 'tasks' || tab === 'brief' && (!leader(actor) || directProject !== existingId) ? tab : 'overview';
      back = { panel: manager(actor) || leader(actor) ? 'projects' : 'tasks', ref: '', back: null };
    } else if (directProject) {
      notices = '当前账号无权查看此项目。';
    } else if (target && demo.forActor(read(), actor).tasks.some(task => task.id === target)) {
      panel = 'task'; ref = target; back = { panel: 'tasks', ref: '', back: null };
    } else if (target) {
      notices = '当前账号无权查看此任务。';
    }
    renderMobile();
  }

  function connect(api) {
    bridge = api;
    document.addEventListener('click', handleClick);
    document.addEventListener('submit', saveForm);
    document.addEventListener('input', keepBriefDraft);
    document.addEventListener('change', handleChange);
    document.querySelector('#projectAgentDrawer')?.addEventListener('close', () => {
      desktopDetail = null;
      if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = ''; }
    });
    document.querySelector('#projectAgentAttachment')?.addEventListener('close', () => {
      if (attachmentUrl) URL.revokeObjectURL(attachmentUrl);
      attachmentUrl = '';
    });
    window.addEventListener('storage', event => {
      if (event.key !== demo.key) return;
      if (mobile && panel === 'report' && reportEdits) reportEdits = digestRows(stateRoot());
      bridge.sync?.(read());
      update();
      if (desktopDetail?.action === 'blocker') openDesk('blocker', desktopDetail.id);
    });
    bridge.sync?.(read());
    update();
  }

  globalThis.projectAgentPilotView = {
    connect, mountMobile, desktopEntry, renderSampleMeetingActions, renderProjectPane, read, workItems, projectTaskRows, projectDeliverableRows, archiveRecords,
    openDesk, activateDesktop, reschedule, moveDeadline, projectMeetingMaterials,
  };
})();
