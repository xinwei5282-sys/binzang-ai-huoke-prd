import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startManagedBrowser, stopManagedBrowser, findFreePort } from './lib/managed-browser.mjs';
import { ensurePrototypeServer } from './lib/prototype-server.mjs';

const root = resolve(import.meta.dirname, '../..');
const output = process.env.PROJECT_AGENT_QA_OUTPUT || resolve(root, 'validation/project-agent-pilot');
mkdirSync(output, { recursive: true });
const server = await ensurePrototypeServer(root, { port: Number(process.env.PROJECT_AGENT_QA_PORT) || await findFreePort() });
const browser = await startManagedBrowser({ url: server.url + '?review=project-agent-mobile' });
const socket = new WebSocket(browser.target.webSocketDebuggerUrl);
await new Promise((yes, no) => {
  socket.addEventListener('open', yes, { once: true });
  socket.addEventListener('error', no, { once: true });
});
const pending = new Map(), errors = [];
let sequence = 0, step = '启动';
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  const response = pending.get(message.id);
  if (response) {
    pending.delete(message.id);
    if (message.error) response.reject(new Error(message.error.message));
    else response.resolve(message.result);
  }
  if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
  if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
    errors.push(message.params.args.map(item => item.value || item.description).join(' '));
  }
});
function cdp(method, params = {}) {
  const id = ++sequence;
  return new Promise((resolveAction, rejectAction) => {
    const timer = setTimeout(() => { pending.delete(id); rejectAction(new Error('CDP timeout: ' + method)); }, 10000);
    pending.set(id, { resolve: value => { clearTimeout(timer); resolveAction(value); }, reject: error => { clearTimeout(timer); rejectAction(error); } });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const { result, exceptionDetails } = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
  return result.value;
}
const sel = css => 'document.querySelector(' + JSON.stringify(css) + ')';
async function waitFor(css) {
  for (let n = 0; n < 45; n++) {
    try { if (await evaluate('!!' + sel(css) + '?.getClientRects().length')) return; } catch {}
    await new Promise(resolveWait => setTimeout(resolveWait, 100));
  }
  throw new Error('未找到可见控件 ' + css);
}
async function click(css) { await waitFor(css); await evaluate(sel(css) + '.click()'); }
async function fill(css, value, change = false) {
  await waitFor(css);
  await evaluate('(() => {const field=' + sel(css) + ';field.value=' + JSON.stringify(value) +
    ';field.dispatchEvent(new Event("' + (change ? 'change' : 'input') + '",{bubbles:true}));})()');
}
const action = (name, ref) => '[data-pa="' + name + '"]' + (ref ? '[data-ref="' + ref + '"]' : '');
const mobile = '#projectAgentMobile ';
const focus = mobile + '.pa-work-focus ';
const desktop = '#workTaskCenter ';
const drawer = '#projectAgentDrawer ';
const submit = '[data-pa-form] [type=submit]';
const state = () => evaluate('projectAgentPilotView.read()');
async function screen(name, width, height) {
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 560 });
  await evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
  const layout = await evaluate('({width:innerWidth,scroll:document.documentElement.scrollWidth})');
  assert.ok(layout.scroll <= layout.width + 1, JSON.stringify(layout));
  const capture = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(resolve(output, name + '.png'), Buffer.from(capture.data, 'base64'));
}
async function goto(route) {
  await cdp('Page.navigate', { url: server.url + '?review=' + route });
}
try {
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  step = '员工首页和报告卡点';
  await waitFor(mobile + '[data-pa-heading]');
  assert.equal(await evaluate("!!document.querySelector('#projectAgentMobile .pa-work-project')"), false);
  await screen('employee-mobile', 390, 844);
  const mobileSelectStyle = selector => evaluate(`(() => {
    const select = document.querySelector(${JSON.stringify(selector)});
    const style = getComputedStyle(select);
    return { appearance: style.appearance, position: style.backgroundPosition, paddingEnd: style.paddingInlineEnd, arrow: style.backgroundImage };
  })()`);
  const identitySelect = await mobileSelectStyle(mobile + '[data-pa-account]');
  assert.equal(identitySelect.appearance, 'none', '移动端身份切换应复用标准下拉箭头');
  assert.equal(identitySelect.position, 'calc(100% - 11px) 50%');
  assert.equal(identitySelect.paddingEnd, '32px');
  assert.match(identitySelect.arrow, /data:image\/svg/);
  assert.equal(await evaluate("!!document.querySelector('#pagePrdTrigger').getClientRects().length"), false);
  assert.ok(await evaluate("document.querySelector('.pa-mobile-strip').textContent.includes('演示数据')"));
  assert.equal(await evaluate("!!document.querySelector('#projectAgentMobile .pa-page-head p')"), false);
  assert.equal(await evaluate("!!document.querySelector('#projectAgentMobile .pa-empty p')"), false);
  assert.equal(await evaluate('!!' + sel(focus + 'h2')), false);
  assert.equal(await evaluate("document.querySelectorAll('#projectAgentMobile [data-pa=task][data-ref=integration]').length"), 1);
  await waitFor(mobile + '.pa-work-home .pa-section ' + action('task', 'journey-development'));
  const focusAction = mobile + action('task', 'integration');
  assert.ok(await evaluate(sel(focusAction) + '.getBoundingClientRect().height >= 44'));
  assert.ok(await evaluate(sel(focusAction) + '.getBoundingClientRect().bottom < document.querySelector(".pa-mobile-nav").getBoundingClientRect().top'));
  const pilotProgress = mobile + action('mobile-project', 'proj-agent-pilot');
  const journeyProgress = mobile + action('mobile-project', 'proj-agent-journey');
  const growthProgress = mobile + action('mobile-project', 'proj-growth');
  assert.equal(await evaluate('!!' + sel(mobile + '.pa-project-progress-row')), false);
  await screen('employee-mobile-narrow', 320, 740);
  await screen('employee-mobile', 390, 844);
  await click(mobile + action('nav-projects'));
  assert.match(await evaluate(sel(pilotProgress + ' .pa-muted') + '.textContent'), /0\/3 任务/);
  assert.match(await evaluate(sel(journeyProgress + ' .pa-muted') + '.textContent'), /0\/8 阶段 · 售前待完成/);
  assert.match(await evaluate(sel(growthProgress + ' .pa-muted') + '.textContent'), /\/8 阶段/);
  await click(journeyProgress);
  assert.equal(await evaluate("document.querySelectorAll('.pa-project-stages li').length"), 8);
  assert.match(await evaluate(sel(mobile + '.pa-project-stages') + '.innerText'), /开发\s+并行准备/);
  assert.match(await evaluate(sel(mobile + '.pa-project-next') + '.innerText'), /完成接口开发与联调[\s\S]+并行准备/);
  const projectTabs = mobile + action('project-tab');
  assert.equal(await evaluate(sel(projectTabs + '[aria-current=true]') + '.textContent'), '概览');
  await click(mobile + action('project-tab', 'tasks'));
  await waitFor(mobile + action('task', 'journey-development'));
  await click(mobile + action('project-tab', 'overview'));
  assert.equal(await evaluate("!!document.querySelector('#projectAgentMobile [data-ref=journey-sales]')"), false);
  await screen('employee-project-progress', 390, 844);
  await screen('employee-project-progress-narrow', 320, 740);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await click(mobile + action('back'));
  await click(growthProgress);
  assert.equal(await evaluate("document.querySelectorAll('.pa-project-stages li').length"), 8);
  await click(mobile + action('back'));
  await click(mobile + action('nav-tasks'));
  await click(mobile + action('task', 'integration'));
  await click(mobile + action('report-blocker', 'integration'));
  await fill(mobile + '[name=note]', '缺测试账号');
  await fill(mobile + '[name=evidence]', '联调环境登录需要测试账号，影响下游回归。');
  await click(mobile + submit);
  const opened = (await state()).blockers[0];
  assert.equal(opened.note, '缺测试账号');
  assert.equal(opened.owner, '');

  step = '主管移动端查看、PC 工作台统一分派';
  await fill(mobile + '[data-pa-account]', 'acct-supervisor', true);
  await waitFor(mobile + action('blocker', opened.id));
  assert.equal(await evaluate('!!' + sel(mobile + '.pa-project-progress-row')), false);
  await screen('supervisor-mobile', 390, 844);
  await click(mobile + action('nav-projects'));
  assert.equal(await evaluate(sel(pilotProgress + ' .pa-chip') + '.textContent'), '有卡点');
  await click(pilotProgress);
  await waitFor(mobile + action('blocker', opened.id));
  await click(mobile + action('back'));
  await click(mobile + action('nav-tasks'));
  const unassignedAction = focus + action('blocker', opened.id);
  assert.equal(await evaluate(sel(focus + 'h2') + '.textContent'), opened.note);
  assert.equal(await evaluate(sel(focus + '.pa-focus-context') + '.textContent.includes("待分派")'), false);
  assert.equal(await evaluate(sel(focus + '.pa-chip') + '.textContent'), '待分派');
  assert.equal(await evaluate(sel(unassignedAction) + '.textContent'), '去分派');
  await click(unassignedAction);
  assert.equal(await evaluate(sel(mobile + action('simulate-overdue', opened.id)) + '.closest("details").open'), false);
  assert.equal(await evaluate('!!' + sel(mobile + '.pa-section ' + action('simulate-overdue', opened.id))), false);
  await click(mobile + '.pa-demo-controls summary');
  await waitFor(mobile + action('simulate-overdue', opened.id));
  await click(mobile + '.pa-demo-controls summary');
  await screen('supervisor-mobile-detail', 390, 844);

  step = '同一记录在 PC 工作台处理';
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await goto('home');
  await waitFor(desktop + action('desk-blocker', opened.id));
  const card = desktop + '.work-task-card[data-task-id="pilot-blocker:' + opened.id + '"]';
  assert.equal(await evaluate('document.querySelectorAll(' + JSON.stringify(card) + ').length'), 1);
  assert.equal(await evaluate("!!document.querySelector('#projectAgentDesk .pa-desk-columns')"), false);
  await screen('supervisor-desktop', 1440, 900);
  await click(card + ' .work-task-actions ' + action('desk-blocker', opened.id));
  await click(drawer + action('manage-blocker', opened.id));
  await fill(drawer + '[name=note]', '由主管补齐，通知测试同事复核。');
  await fill(drawer + '[name=taskDue]', (await state()).tasks[0].due);
  await click(drawer + submit);
  assert.equal((await state()).blockers[0].owner, 'acct-supervisor');
  await click(drawer + action('close-desk'));
  await click('[data-p=home].show [data-act=open-customer-management-projects]');
  await click('[data-p=projects].show [data-act=open-work-project][data-project-id=proj-agent-pilot]');
  assert.match(await evaluate("document.querySelector('.project-head-copy').textContent"), /负责人 陈宁/);
  await click('#projectAgentProject ' + action('desk-blocker', opened.id));
  assert.match(await evaluate("document.querySelector('#projectAgentDrawer').textContent"), /由主管补齐/);
  await click(drawer + action('close-desk'));
  await click('[data-project-tab=work-items]');
  await click('#project-panel-work-items ' + action('desk-task', 'integration'));
  assert.match(await evaluate("document.querySelector('#projectAgentDrawer').textContent"), /接口联调.*缺测试账号/s);
  await click(drawer + action('close-desk'));
  await goto('home');
  await click(desktop + action('desk-blocker', opened.id));
  await screen('supervisor-desktop-drawer', 1440, 900);
  await click(drawer + '.pa-demo-controls summary');
  await click(drawer + action('simulate-overdue', opened.id));
  await click(drawer + action('resolve-blocker', opened.id));
  await fill(drawer + '[name=note]', '测试账号权限已开通，请进行登录复核。');
  await click(drawer + submit);
  assert.equal((await state()).blockers[0].status, 'verify');
  await click(drawer + action('close-desk'));

  step = '测试员工在手机上复核接手';
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await goto('project-agent-mobile&actor=acct-employee-zhou');
  await waitFor(mobile + '[data-pa-account]');
  assert.equal(await evaluate('!!' + sel(growthProgress)), false);
  assert.equal(await evaluate("document.querySelectorAll('[data-pa-account] option[value=acct-employee-zhou]').length"), 1);
  assert.equal(await evaluate("document.querySelector('[data-pa-account]').selectedOptions[0].textContent"), '周宁 · 兼岗');
  await waitFor(mobile + action('task', 'qa'));
  const testingTask = mobile + action('task', 'journey-test');
  const releaseTask = mobile + action('task', 'journey-release-support');
  await waitFor(testingTask);
  await waitFor(releaseTask);
  assert.equal(await evaluate(sel(testingTask + ' .pa-task-role') + '.textContent'), '测试');
  assert.equal(await evaluate(sel(releaseTask + ' .pa-task-role') + '.textContent'), '上线协作');
  assert.ok(await evaluate(sel(releaseTask + ' time') + '.dateTime'));
  assert.equal(await evaluate("document.querySelectorAll('#projectAgentMobile [data-pa=task][data-ref=journey-release-support]').length"), 1);
  assert.equal(await evaluate('!!' + sel(journeyProgress)), false);
  await screen('multiple-roles-mobile-narrow', 320, 740);
  assert.ok(await evaluate(`(() => {
    const project = ${sel(releaseTask + ' .pa-task-project')};
    const task = ${sel(releaseTask)};
    return project.clientWidth === task.clientWidth && project.scrollWidth <= project.clientWidth
      && getComputedStyle(project).whiteSpace === 'normal';
  })()`), '窄屏任务行应保留一整行项目名称');
  await evaluate(sel(releaseTask) + ".scrollIntoView({block:'start'})");
  const sourceScroll = await evaluate('window.scrollY');
  assert.ok(sourceScroll > 0);
  await evaluate(sel(releaseTask) + '.focus({preventScroll:true})');
  await click(releaseTask);
  assert.equal(await evaluate(sel(mobile + '[data-pa-heading]') + '.textContent'), '补充上线冒烟检查项');
  await click(mobile + action('back'));
  assert.equal(await evaluate('window.scrollY'), sourceScroll, '返回应恢复原滚动位置');
  assert.equal(await evaluate('document.activeElement === ' + sel(releaseTask)), true);
  await evaluate('window.scrollTo(0,0)');
  await screen('multiple-roles-mobile', 390, 844);
  assert.equal(await evaluate(sel(focus + action('blocker', opened.id)) + '.textContent'), '去复核');
  await click(focus + action('blocker', opened.id));
  await click(mobile + action('verify-blocker', opened.id));
  await fill(mobile + '[name=note]', '登录与接口鉴权验证通过。');
  await click(mobile + submit);
  await click(mobile + action('back'));
  await click(mobile + action('task', 'qa'));
  await click(mobile + action('accept-task', 'qa'));
  assert.equal((await state()).blockers[0].status, 'resolved');
  assert.equal((await state()).tasks.find(item => item.id === 'qa').status, 'active');
  await click(mobile + action('back'));
  await click(mobile + action('nav-projects'));
  assert.equal(await evaluate(sel(pilotProgress + ' .pa-chip') + '.textContent'), '进行中');
  await click(mobile + action('nav-tasks'));

  step = '员工按项目补充多条进展并保存、提交';
  const portal = '[data-pa-report-project="proj-agent-pilot"] ';
  const journey = '[data-pa-report-project="proj-agent-journey"] ';
  const growth = '[data-pa-report-project="proj-growth"] ';
  await fill(mobile + '[data-pa-account]', 'acct-employee-lin', true);
  const pendingReport = mobile + '.pa-mobile-nav ' + action('nav-report');
  await waitFor(pendingReport + ' .pa-report-dot:not([hidden])');
  await click(pendingReport);
  await waitFor(mobile + journey + '.pa-report-row');
  await screen('employee-report', 390, 844);
  await screen('employee-report-narrow', 320, 740);
  const reportSpacing = async (group, rowKey) => evaluate(`(() => {
    const group = document.querySelector(${JSON.stringify(mobile + group)});
    const row = group.querySelector('[data-report-row-key=' + CSS.escape(${JSON.stringify(rowKey)}) + ']');
    const sectionHead = group.querySelector('.pa-section-head').getBoundingClientRect();
    const rowHead = row.querySelector('.pa-report-progress-head').getBoundingClientRect();
    const select = row.querySelector('select').getBoundingClientRect();
    const body = row.querySelector('.pa-report-item');
    const contentTop = body.getBoundingClientRect().top + parseFloat(getComputedStyle(body).paddingBlockStart);
    return {
      topGap: Math.round(select.top - Math.max(sectionHead.bottom, rowHead.top)),
      bottomGap: Math.round(contentTop - select.bottom),
      touchHeight: Math.round(select.height),
      horizontalOverflow: document.documentElement.scrollWidth - innerWidth,
    };
  })()`);
  const expectedReportSpacing = { topGap: 8, bottomGap: 8, touchHeight: 44, horizontalOverflow: 0 };
  assert.deepEqual(await reportSpacing(portal, 'codex-lin'), expectedReportSpacing);
  await screen('employee-report', 390, 844);
  assert.deepEqual(await reportSpacing(portal, 'codex-lin'), expectedReportSpacing);
  assert.equal(await evaluate("document.querySelectorAll('#projectAgentMobile textarea').length"), 0);
  assert.ok(await evaluate(sel(mobile + '.pa-report-group') + '.getBoundingClientRect().top < innerHeight / 1.5'));
  assert.ok(await evaluate("document.querySelector('#projectAgentMobile .pa-page-head p').textContent.includes('待提交')"));
  const reportRow = '[data-report-row-key="codex-lin"]';
  await fill(mobile + portal + reportRow + ' select', 'proj-agent-journey', true);
  assert.deepEqual(await reportSpacing(journey, 'codex-lin'), expectedReportSpacing);
  assert.equal(await evaluate(sel(mobile + journey + reportRow) + '.querySelectorAll("textarea").length'), 0);
  await fill(mobile + journey + reportRow + ' select', 'proj-agent-pilot', true);
  await click(mobile + portal + action('edit-report-row', 'codex-lin'));
  assert.equal(await evaluate(sel(mobile + portal + ' .pa-report-item-action') + '.textContent'), '收起编辑');
  assert.match(await evaluate(sel(mobile + portal + ' .pa-report-project-label') + '.textContent'), /运营门户试点/);
  const originalText = await evaluate(sel(mobile + '[name=line-0]') + '.value');
  await fill(mobile + '[name=line-0]', '');
  await click(mobile + submit);
  assert.equal(await evaluate("document.activeElement?.getAttribute('aria-invalid')"), 'true');
  assert.ok(await evaluate(sel(mobile + '[data-pa-error]') + '.getBoundingClientRect().bottom < innerHeight'));
  assert.match(await evaluate(sel(mobile + '[data-pa-error]') + '.textContent'), /请补齐/);
  await screen('employee-report-validation', 390, 844);
  await fill(mobile + '[name=line-0]', originalText);
  assert.deepEqual(await mobileSelectStyle(mobile + '[name=project-0]'), identitySelect);
  await fill(mobile + '[name=project-0]', 'proj-agent-journey', true);
  await click(mobile + action('toggle-report-project'));
  assert.deepEqual(await mobileSelectStyle(mobile + '[name=new-report-project]'), identitySelect);
  await fill(mobile + '[name=new-report-project]', 'proj-growth', true);
  await fill(mobile + growth + 'textarea', '已确认增长项目的调研方案。');
  await click(mobile + growth + action('add-report-row', 'proj-growth'));
  await fill(mobile + growth + '.pa-report-row:last-of-type textarea', '已补充客户访谈计划。');
  await click(mobile + growth + action('add-report-row', 'proj-growth'));
  const attachmentRow = mobile + growth + '.pa-report-row:last-of-type ';
  const setUploadFiles = async (selector, files) => {
    const { root: documentRoot } = await cdp('DOM.getDocument');
    const { nodeId } = await cdp('DOM.querySelector', { nodeId: documentRoot.nodeId, selector });
    await cdp('DOM.setFileInputFiles', { nodeId, files: files.map(file => resolve(root, file)) });
  };
  await setUploadFiles(attachmentRow + '[data-pa-report-files]', [
    'prototype/assets/demo/ppt/enterprise-ai-brain-background.png', 'prototype/assets/demo/README.md',
  ]);
  await waitFor(attachmentRow + action('view-report-file'));
  const files = await evaluate("Array.from(document.querySelectorAll(" + JSON.stringify(attachmentRow + '[data-pa=view-report-file]') +
    "), button => ({ id: button.dataset.ref, text: button.textContent }))");
  assert.equal(files.length, 2);
  const picture = files.find(file => file.text.endsWith('.png'));
  const documentFile = files.find(file => file.text.endsWith('.md'));
  await click(attachmentRow + action('view-report-file', picture.id));
  await waitFor('#projectAgentAttachment[open] img');
  await screen('report-attachment-preview', 390, 844);
  const attachmentPosition = await evaluate(`(() => {
    const box = document.querySelector('#projectAgentAttachment').getBoundingClientRect();
    return { x: box.left - (innerWidth - box.right), y: box.top - (innerHeight - box.bottom) };
  })()`);
  assert.ok(Math.abs(attachmentPosition.x) <= 1 && Math.abs(attachmentPosition.y) <= 1, JSON.stringify(attachmentPosition));
  await click('#projectAgentAttachment ' + action('close-report-file'));
  await click(attachmentRow + action('remove-report-file', documentFile.id));
  assert.equal(await evaluate("!!document.querySelector('[data-pa=view-report-file][data-ref=" + documentFile.id + "]')"), false);
  await setUploadFiles(attachmentRow + '[data-pa-report-files]', ['prototype/assets/demo/README.md']);
  await waitFor(attachmentRow + '.pa-file-list li:nth-child(2)');
  assert.doesNotMatch(await evaluate(sel(mobile + '[data-pa-form=submit-report]') + '.textContent'), /语音补充/);
  await click(mobile + portal + action('add-report-row', 'proj-agent-pilot'));
  await fill(mobile + portal + 'textarea', '补充门户联调进展。');
  await click(mobile + action('save-report-draft'));
  await goto('project-agent-mobile&actor=acct-employee-lin&tab=report');
  await waitFor(mobile + growth + '.pa-report-row');
  assert.ok(await evaluate("document.querySelector('[data-pa-report-project=proj-growth] .pa-report-item').textContent.includes('调研方案')"));
  await click(mobile + submit);
  const report = (await state()).reports['acct-employee-lin'];
  assert.equal(report.version, 1);
  assert.equal(report.rows.find(row => row.id === 'codex-lin').project, 'proj-agent-journey');
  assert.equal(report.rows.filter(row => row.project === 'proj-growth').length, 3);
  const submittedAttachment = report.rows.find(row => row.attachments?.length);
  assert.equal(submittedAttachment.text, '');
  assert.equal(submittedAttachment.project, 'proj-growth');
  assert.deepEqual(submittedAttachment.attachments.map(file => file.name), ['enterprise-ai-brain-background.png', 'README.md']);
  assert.equal(new Set(report.rows.map(row => row.project)).size, 3);
  await screen('employee-report-submitted', 390, 844);
  await click(mobile + action('nav-tasks'));
  assert.equal(await evaluate(sel(pendingReport + ' .pa-report-dot') + '.hidden'), true);
  await screen('employee-tasks-after-report', 390, 844);
  await click(mobile + '.pa-mobile-nav ' + action('nav-report'));
  assert.match(await evaluate(sel(mobile + '.pa-page-head p') + '.textContent'), /已提交/);
  await waitFor(mobile + action('revise-report'));

  step = '售前任务生成报价草稿并记录审阅版本';
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await goto('project-agent-pc');
  await click('[data-p=home].show [data-act=open-customer-management-projects]');
  await click('[data-p=projects].show [data-act=open-work-project][data-project-id=proj-agent-journey]');
  await click('[data-project-tab=work-items]');
  await click('#project-panel-work-items ' + action('desk-task', 'journey-sales'));
  await click(drawer + action('draft-task-deliverable', 'journey-sales') + '[data-deliverable-type=quote]');
  const draft = (await state()).deliverables[0];
  assert.equal(draft.task, 'journey-sales');
  assert.equal(draft.status, 'draft');
  assert.match(await evaluate("document.querySelector('#projectAgentDrawer .pa-deliverable-text').textContent"), /金额、税费与商务条件：待核实/);
  await click(drawer + action('review-task-deliverable', draft.id));
  assert.equal((await state()).deliverables[0].status, 'reviewed');
  await click(drawer + action('close-desk'));
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await goto('project-agent-mobile&actor=acct-employee-lin');
  await waitFor(mobile + '[data-pa-account]');

  step = '售前交接、项目负责人验收、商务接手';
  await fill(mobile + '[data-pa-account]', 'acct-pilot-sales', true);
  await click(mobile + action('task', 'journey-sales'));
  await click(mobile + action('submit-result', 'journey-sales'));
  await fill(mobile + '[name=note]', '客户确认了需求和报价范围。');
  await click(mobile + submit);
  await fill(mobile + '[data-pa-account]', 'acct-pilot-project-lead', true);
  await click(mobile + action('task', 'journey-sales'));
  await click(mobile + action('review-task', 'journey-sales'));
  await fill(mobile + '[name=note]', '确认售前产出已满足商务接手条件。');
  await click(mobile + submit);
  await fill(mobile + '[data-pa-account]', 'acct-pilot-business', true);
  await waitFor(mobile + action('task', 'journey-business'));
  assert.equal(await evaluate("document.querySelector('[data-pa-account]').selectedOptions[0].textContent"), '顾文 · 商务');
  assert.equal(await evaluate("!!document.querySelector('[data-ref=journey-sales].pa-row')"), false);
  await screen('business-role-mobile', 390, 844);
  await click(mobile + action('task', 'journey-business'));
  await click(mobile + action('accept-task', 'journey-business'));
  assert.equal((await state()).tasks.find(task => task.id === 'journey-business').status, 'active');

  step = '主管在移动端录音、失败重试并关联已有任务';
  await fill(mobile + '[data-pa-account]', 'acct-supervisor', true);
  await click(mobile + action('nav-record'));
  await screen('meeting-mobile', 390, 844);
  await click(mobile + action('start-record'));
  await click(mobile + action('pause-record'));
  await click(mobile + action('pause-record'));
  await click(mobile + action('finish-record'));
  await click(mobile + '[name=fail]');
  await click(mobile + submit);
  const meeting = (await state()).meetings[0];
  assert.equal(meeting.status, 'failed');
  await click(mobile + action('retry-recording', meeting.id));
  await fill(mobile + '[name=task]', 'qa', true);
  await click(mobile + submit);
  await waitFor(mobile + '[data-pa-player]');
  assert.ok(await evaluate("document.querySelector('[data-pa-player]').getAttribute('src').endsWith('.mp3')"));
  const after = await state();
  assert.equal(after.meetings[0].status, 'published');
  assert.equal(after.tasks.find(item => item.id === 'qa').evidence.length, 1);
  assert.equal(after.tasks.filter(task => task.project === 'proj-agent-pilot').length, 3);
  await click(mobile + action('back'));
  await click(mobile + action('upload-record'));
  const { root: documentRoot } = await cdp('DOM.getDocument');
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: documentRoot.nodeId, selector: '#projectAgentMobile [type=file]' });
  await cdp('DOM.setFileInputFiles', { nodeId, files: [resolve(root, 'prototype/assets/demo/project-agent-meeting-sample.mp3')] });
  await click(mobile + submit);
  await waitFor(mobile + '[data-pa-player][data-audio-key]');
  const uploadedMeeting = (await state()).meetings[0];
  assert.ok(uploadedMeeting.audioKey);
  assert.equal(uploadedMeeting.status, 'draft');
  assert.equal(await evaluate("projectAgentPilotView.projectMeetingMaterials('proj-agent-pilot').some(item => item.sourceId === " +
    JSON.stringify(uploadedMeeting.id) + ')'), false);
  await fill(mobile + '[name=summary]', '本次核对了联调记录和测试环境权限。');
  await fill(mobile + '[name=action]', '');
  await click(mobile + submit);
  await waitFor(mobile + '[data-pa-player][src^="blob:"]');
  assert.equal((await state()).meetings[0].task, undefined);
  assert.match(await evaluate(sel(mobile + '[role=status]') + '.textContent'), /录音与纪要已归档到项目资料/);
  await goto('project-agent-supervisor&actor=acct-supervisor&project=proj-agent-pilot&tab=brief');
  await click(mobile + action('recording-detail', uploadedMeeting.id));
  await waitFor(mobile + '[data-pa-player][src^="blob:"]');
  assert.match(await evaluate(sel(mobile + '.pa-mobile-content') + '.textContent'), /本次核对了联调记录和测试环境权限/);
  await screen('mobile-project-meeting-archive', 390, 844);

  step = '项目详情、甘特图、日报汇总';
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await goto('home');
  await click('[data-p=home].show [data-act=open-customer-management-projects]');
  await click('[data-p=projects].show [data-act=open-work-project][data-project-id=proj-growth]');
  await click('[data-project-tab=stage]');
  assert.equal(await evaluate('!!' + sel('#project-panel-stage ' + action('desk-meeting', uploadedMeeting.id))), false);
  await click('[data-project-tab=reports]');
  await click('#projectAgentReports .pa-report-summary summary');
  await click('#projectAgentReports ' + action('view-report-file', submittedAttachment.attachments[1].id));
  await waitFor('#projectAgentAttachment[open] a[download="README.md"]');
  assert.ok(await evaluate("fetch(document.querySelector('#projectAgentAttachment a[download]').href).then(response => response.blob()).then(file => file.size > 0)"));
  await click('#projectAgentAttachment ' + action('close-report-file'));
  await click('[data-act=return-work-project-list]');
  await click('[data-p=projects].show [data-act=open-work-project][data-project-id=proj-agent-pilot]');
  await waitFor('#projectAgentProject .pa-section');
  await click('[data-project-tab=stage]');
  const archive = '#project-panel-stage [data-project-resource=materials] ';
  await fill(archive + 'select:first-child', 'meeting', true);
  assert.equal(await evaluate('document.querySelectorAll(' + JSON.stringify(archive + action('desk-meeting')) + ').length'), 2);
  await click(archive + action('desk-meeting', uploadedMeeting.id));
  await waitFor(drawer + '[data-pa-player][src^="blob:"]');
  assert.match(await evaluate(sel(drawer + '.pa-drawer-body') + '.textContent'), /本次核对了联调记录和测试环境权限/);
  assert.ok(await evaluate('fetch(' + sel(drawer + '[data-pa-player]') + '.src).then(response => response.blob()).then(file => file.size > 0)'));
  await screen('desktop-project-meeting-archive', 1440, 900);
  await click(drawer + action('close-desk'));
  await click('[data-project-tab=schedule]');
  await waitFor('#project-panel-schedule .schedule-phase');
  assert.ok(await evaluate("document.querySelector('#project-panel-schedule').textContent.includes('接口联调')"));
  await click('#project-panel-schedule .schedule-phase summary');
  const taskSchedule = '#project-panel-schedule button[data-act=progress-schedule][data-key-task-id=integration]';
  await click(taskSchedule);
  const integration = (await state()).tasks.find(task => task.id === 'integration');
  const newDue = await evaluate('projectAgentPilot.shiftDay(' + JSON.stringify(integration.due) + ', 1)');
  await fill(drawer + '[name=due]', newDue);
  await click(drawer + submit);
  assert.equal((await state()).tasks.find(task => task.id === 'integration').due, newDue);
  assert.equal(await evaluate(sel('#project-panel-schedule .schedule-task-row:has([data-key-task-id=integration]) .schedule-track') + '.dataset.planDate'), newDue);
  await click(drawer + action('close-desk'));
  const moveBar = '#project-panel-schedule [data-key-task-id=integration][data-gantt-gesture=move]';
  await waitFor(moveBar);
  const drag = await evaluate(`(() => {
    const bar = ${sel(moveBar)}; bar.scrollIntoView({block:'center'});
    const bounds = bar.getBoundingClientRect();
    const track = bar.closest('.schedule-track');
    return {x:bounds.left+bounds.width/2,y:bounds.top+bounds.height/2,
      width:track.getBoundingClientRect().width / Number(track.dataset.ganttDays)};
  })()`);
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, x: drag.x, y: drag.y });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'left', buttons: 1, x: drag.x + drag.width, y: drag.y });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, x: drag.x + drag.width, y: drag.y });
  const moved = (await state()).tasks.find(task => task.id === 'integration');
  assert.equal(moved.due, await evaluate('projectAgentPilot.shiftDay(' + JSON.stringify(newDue) + ',1)'));
  assert.equal(moved.baseline, integration.baseline);
  await screen('supervisor-project-schedule', 1440, 900);
  await click('#project-panel-schedule [data-act=progress-view][data-view-value=calendar]');
  await waitFor('#project-panel-schedule .schedule-calendar');
  await click('#project-panel-schedule [data-act=progress-calendar-tasks]');
  const dateEdit = '#project-panel-schedule .schedule-event[data-key-task-id=integration][data-calendar-field=start][draggable=true]';
  const nextStart = await evaluate('projectAgentPilot.shiftDay(' + JSON.stringify(moved.start) + ',1)');
  await waitFor(dateEdit);
  const target = '#project-panel-schedule [data-schedule-date="' + nextStart + '"]';
  await evaluate(`(() => {
    const source = ${sel(dateEdit)}, target = ${sel(target)}, dataTransfer = new DataTransfer();
    for(const [node,event] of [[source,'dragstart'],[target,'dragover'],[target,'drop']])
      node.dispatchEvent(new DragEvent(event,{bubbles:true,cancelable:true,dataTransfer}));
  })()`);
  assert.equal((await state()).tasks.find(task => task.id === 'integration').start, nextStart);
  await screen('supervisor-project-calendar', 1440, 900);
  await click('[data-project-tab=reports]');
  await waitFor('#projectAgentReports .pa-section');
  assert.ok(await evaluate("document.querySelector('#projectAgentReports').textContent.includes('项目联调例会')"));
  assert.equal(await evaluate("!!document.querySelector('#projectAgentReports [data-pa=view-report-file]')"), false);
  await screen('supervisor-desktop-project-reports', 1440, 900);

  step = '同一项目周报从主管流转至领导并写入企业大脑记录';
  await click('#projectAgentReports ' + action('publish-project-brief', 'proj-agent-pilot'));
  await fill(drawer + '[name=note]', '本周联调卡点已复核，测试已接手。');
  await click(drawer + submit);
  const goToPilotReports = async accountId => {
    await evaluate('setWorkHubAccount(' + JSON.stringify(accountId) + ');go("home")');
    await waitFor(desktop + '[data-task-id="pilot-brief:proj-agent-pilot"]');
    await click(desktop + '[data-task-id="pilot-brief:proj-agent-pilot"] .work-task-actions button');
  };
  await goToPilotReports('acct-department');
  await click('#projectAgentReports ' + action('publish-project-brief', 'proj-agent-pilot'));
  await fill(drawer + '[name=note]', '建议按当前计划推进测试。');
  await click(drawer + submit);
  step = '领导手机直达待决策汇报，退回后查看回执';
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await goto('project-agent-mobile&actor=acct-boss');
  const briefEntry = mobile + '[data-pa=mobile-brief][data-ref^="proj-agent-pilot:"]';
  await waitFor(briefEntry);
  await screen('leader-mobile-projects', 390, 844);
  await click(briefEntry);
  const mobileDecision = mobile + action('publish-project-brief', 'proj-agent-pilot');
  await waitFor(mobileDecision);
  assert.equal(await evaluate(sel(projectTabs + '[aria-current=true]') + '.textContent'), '汇报');
  assert.ok(await evaluate(sel(mobileDecision) + '.getBoundingClientRect().bottom <= innerHeight'));
  assert.match(await evaluate(sel(mobile + '.pa-mobile-brief') + '.textContent'), /建议按当前计划推进测试/);
  assert.match(await evaluate(sel(mobile + '.pa-mobile-brief') + '.textContent'), /本周联调卡点已复核/);
  assert.doesNotMatch(await evaluate(sel(mobile + '.pa-brief-sources') + '.textContent'), /report:acct/);
  await screen('leader-mobile-brief', 390, 844);
  await screen('leader-mobile-brief-narrow', 320, 740);
  assert.ok(await evaluate(sel(mobileDecision) + '.getBoundingClientRect().bottom <= innerHeight'));
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await click(mobileDecision);
  assert.equal(await evaluate(sel(mobile + '[name=decision]') + '.value'), '');
  assert.equal(await evaluate(sel(mobile + '[name=decision]') + '.validity.valueMissing'), true);
  await screen('leader-mobile-decision', 390, 844);
  await fill(mobile + '[name=decision]', 'return', true);
  await fill(mobile + '[name=note]', '请补充排期变化原因和影响范围。');
  assert.match(await evaluate(sel(mobile + '.pa-decision-summary') + '.textContent'), /本周联调卡点已复核/);
  await click(mobile + '.pa-decision-evidence summary');
  await waitFor(mobile + '.pa-decision-evidence .pa-brief-sources');
  await screen('leader-mobile-decision-evidence-narrow', 320, 740);
  const evidenceLink = mobile + '.pa-decision-evidence ' + action('blocker', opened.id);
  await evaluate(sel(evidenceLink) + '.focus()');
  await click(evidenceLink);
  assert.equal(await evaluate(sel(mobile + '[data-pa-heading]') + '.textContent'), opened.note);
  await click(mobile + action('back'));
  assert.equal(await evaluate(sel(mobile + '.pa-decision-evidence') + '.open'), true);
  assert.equal(await evaluate(sel(mobile + '[name=note]') + '.value'), '请补充排期变化原因和影响范围。');
  await click(mobile + action('back'));
  await click(mobileDecision);
  assert.equal(await evaluate(sel(mobile + '[name=decision]') + '.value'), 'return');
  assert.equal(await evaluate(sel(mobile + '[name=note]') + '.value'), '请补充排期变化原因和影响范围。');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await click(mobile + submit);
  assert.match(await evaluate(sel(mobile + '[role=status]') + '.textContent'), /已退回主管补充/);
  assert.equal(await evaluate(sel(projectTabs + '[aria-current=true]') + '.textContent'), '汇报');
  await screen('leader-mobile-returned', 390, 844);
  let savedBrief = Object.values((await state()).projectBriefs)[0];
  assert.equal(savedBrief.stage, 'supervisor');

  step = '主管补充后，PC 逐级上报并记录最终审批';
  await fill(mobile + '[data-pa-account]', 'acct-supervisor', true);
  await click(mobile + action('nav-projects'));
  await click(briefEntry);
  await click(mobileDecision);
  assert.match(await evaluate(sel(mobile + '[data-pa-form]') + '.textContent'), /请补充排期变化原因和影响范围/);
  await fill(mobile + '[name=note]', '补充排期变更，预计只影响联调时间。');
  await click(mobile + submit);
  assert.match(await evaluate(sel(mobile + '[role=status]') + '.textContent'), /待部门处理/);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await goto('home');
  await waitFor('[data-p=home].show [data-act=open-customer-management-projects]');
  await goToPilotReports('acct-department');
  await click('#projectAgentReports ' + action('publish-project-brief', 'proj-agent-pilot'));
  await fill(drawer + '[name=note]', '已核对排期影响，建议推进。');
  await click(drawer + submit);
  await goToPilotReports('acct-boss');
  await click('[data-project-tab=decisions]');
  await click('#projectAgentDecision ' + action('publish-project-brief', 'proj-agent-pilot'));
  await fill(drawer + '[name=note]', '批准按当前排期推进。');
  await click(drawer + submit);
  savedBrief = Object.values((await state()).projectBriefs)[0];
  assert.deepEqual(savedBrief.entries.map(item => item.role), ['supervisor', 'department', 'executive', 'supervisor', 'department', 'executive']);
  assert.equal(savedBrief.stage, 'complete');
  assert.ok(await evaluate("[...document.querySelectorAll('#toasts .toast.ok')].some(node => node.textContent.includes('汇报已更新'))"));
  await screen('executive-project-decision', 1440, 900);
  await click('[data-project-tab=reports]');
  assert.match(await evaluate("document.querySelector('#project-panel-reports .project-brain-records').textContent"), /批准按当前排期推进/);

  step = '从项目阶段交付物查看同一报价草稿';
  await evaluate("setWorkHubAccount('acct-supervisor');go('projects')");
  await click('[data-p=projects].show [data-act=open-work-project][data-project-id=proj-agent-journey]');
  await click('[data-project-tab=stage]');
  await waitFor('#project-panel-stage ' + action('desk-deliverable', draft.id));
  assert.equal(await evaluate("getComputedStyle(document.querySelector('#project-panel-stage .project-delivery-table thead th')).fontSize"), '14px');
  await screen('project-deliverables-from-tasks', 1440, 900);
  await click('#project-panel-stage ' + action('desk-deliverable', draft.id));
  assert.match(await evaluate("document.querySelector('#projectAgentDrawer').textContent"), /草稿 v1/);
  await click(drawer + action('close-desk'));
  await click('#pagePrdTrigger');
  await waitFor('#pagePrdDrawer.show');
  assert.match(await evaluate("document.querySelector('#pagePrdDrawer').textContent"), /阶段交付物页查看同一版本/);
  await click('#pagePrdDrawer header [data-act=close-page-prd]');
  await click('[data-act=return-work-project-list]');
  await waitFor('[data-p=projects].show [data-act=open-work-project][data-project-id=proj-agent-pilot]');
  await click('[data-p=projects].show #projectPortfolioHeading [data-page-prd-route=project-agent-technology]');
  await waitFor('#pagePrdDrawer.show');
  assert.match(await evaluate(sel('#pagePrdDrawer.show') + '.textContent'), /一期推荐[\s\S]+OpenProject 社区版[\s\S]+LangGraph/);
  await click('#pagePrdDrawer header [data-act=close-page-prd]');

  step = '主管创建轻量项目';
  await click('[data-p=projects].show [data-act=create-work-project]');
  await click('#modal [name=project-create-type][value=lightweight]');
  await click('#modal [data-mo]');
  await fill(drawer + '[name=name]', '内部试点项目二');
  await waitFor(drawer + '#pagePrdTrigger[data-page-prd-route="work-project-create"]');
  await click(drawer + '#pagePrdTrigger');
  await waitFor(drawer + ' #pagePrdDrawer.show');
  assert.match(await evaluate(sel('#pagePrdDrawer.show') + '.textContent'), /一期选型与试点/);
  await click('#pagePrdDrawer header [data-act=close-page-prd]');
  assert.equal(await evaluate(sel(drawer + '[name=name]') + '.value'), '内部试点项目二');
  await fill(drawer + '[name=title]', '确认验收清单');
  await fill(drawer + '[name=outcome]', '提交已确认清单');
  await click(drawer + submit);
  await waitFor('#projectAgentProject .pa-section');
  assert.ok(await evaluate("document.querySelector('#projectAgentProject').textContent.includes('确认验收清单')"));

  step = '手机任务详情读取 PC 改期结果';
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await goto('project-agent-mobile&actor=acct-employee-lin&item=integration');
  await waitFor(mobile + '.pa-grid');
  const movedText = await evaluate('(' + JSON.stringify(moved.due) + ').slice(5).replace("-", " 月 ")+" 日"');
  assert.ok(await evaluate(sel(mobile + '.pa-grid') + '.textContent.includes(' + JSON.stringify(movedText) + ')'));
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await goto('home');
  await waitFor(desktop + '.work-task-card');

  step = '三渠道应用关联与四项读取检查';
  await evaluate("setWorkHubAccount('acct-boss');go('channel-settings')");
  for (const [provider, names] of [['wecom', ['corp', 'app']], ['feishu', ['app']], ['dingtalk', ['corp', 'app']]]) {
    await click('[data-p=channel-settings].show [data-act=oa-select][data-provider=' + provider + ']');
    const selector = '#officeConnectionForm[data-provider=' + provider + ']';
    await waitFor(selector);
    const checks = await evaluate(`(() => {
      const form = ${sel(selector)};
      return { fields:[...form.querySelectorAll('input')].map(field=>field.name),
        rows:[...form.querySelectorAll('[aria-label="数据读取检查"] .project-row')].map(row=>[row.querySelector('b').textContent,row.querySelector('.bdg').textContent]) };
    })()`);
    assert.deepEqual(checks.fields, names);
    assert.deepEqual(checks.rows, ['组织架构','日报','审批','会议记录'].map(label => [label, '待关联']));
  }
  await screen('channel-settings-pilot', 1440, 900);

  step = '无权限角色和错误采集保护';
  await evaluate("setWorkHubAccount('acct-other-supervisor');go('home')");
  assert.equal(await evaluate("document.querySelector('#projectAgentDesk').hidden"), true);
  assert.ok(await evaluate("!canCurrentAccountAccessProject(WORK_HUB_PROJECTS.find(item=>item.id==='proj-agent-pilot'))"));
  const savedAccount = await evaluate("sessionStorage.getItem('workAccountId')");
  await cdp('Emulation.setDeviceMetricsOverride', { width: 320, height: 740, deviceScaleFactor: 1, mobile: true });
  await goto('project-agent-mobile&actor=acct-other-supervisor&project=proj-agent-journey');
  await waitFor(mobile + '[data-pa-account]');
  assert.equal(await evaluate(sel(mobile + '[data-pa-account]') + '.value'), '');
  assert.match(await evaluate(sel(mobile + '[data-pa-heading]') + '.textContent'), /选择演示账号/);
  assert.equal(await evaluate('!!' + sel(mobile + '.pa-project-hero')), false);
  assert.equal(await evaluate('!!' + sel(mobile + '.pa-mobile-strip a')), false);
  assert.equal(await evaluate("sessionStorage.getItem('workAccountId')"), savedAccount);
  await screen('invalid-mobile-account', 320, 740);
  await fill(mobile + '[data-pa-account]', 'acct-employee-zhou', true);
  assert.match(await evaluate(sel(mobile + '[data-pa-heading]') + '.textContent'), /我的待办/);
  await goto('project-agent-mobile&actor=acct-employee-zhou&project=proj-growth');
  await waitFor(mobile + '[role=status]');
  assert.match(await evaluate(sel(mobile + '[role=status]') + '.textContent'), /无权查看此项目/);
  await goto('project-agent-mobile&actor=acct-employee-lin&item=journey-sales');
  await waitFor(mobile + '[role=status]');
  assert.match(await evaluate(sel(mobile + '[role=status]') + '.textContent'), /无权查看此任务/);

  step = '查询历史日报、查看更正和附件、验证账号隔离';
  await goto('project-agent-mobile&actor=acct-employee-lin&tab=report');
  await waitFor(mobile + action('revise-report'));
  await click(mobile + action('report-history'));
  const reportLink = mobile + action('report-history-detail');
  const historyDate = mobile + '[data-pa-report-history-date]';
  const sampleDates = await evaluate(`[2, 3, 4].map(days => projectAgentPilot.shiftDay(projectAgentPilotView.read().day, -days))`);
  const displayedDates = () => evaluate('Array.from(document.querySelectorAll(' +
    JSON.stringify(reportLink) + '), row => row.dataset.ref)');
  assert.deepEqual((await displayedDates()).slice(1), sampleDates);
  await screen('employee-report-history-samples', 390, 844);
  await fill(historyDate, sampleDates[0], true);
  await click(mobile + action('report-history-detail', sampleDates[0]));
  assert.match(await evaluate(sel(mobile + '.pa-page-head p') + '.textContent'), /演示日报/);
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.pa-mobile-content > .pa-report-reading h2'), item => item.textContent)`),
    ['运营门户试点', '企业服务门户交付（全链路示例）']);
  await click(mobile + '.pa-report-versions summary');
  assert.match(await evaluate(sel(mobile + '.pa-report-versions [open]') + '.textContent'), /已验证正常和缺字段两类请求/);
  await click(mobile + action('view-report-file', 'sample-report-integration-checklist'));
  await waitFor('#projectAgentAttachment[open] a[download]');
  assert.match(await evaluate('fetch(' + sel('#projectAgentAttachment a[download]') + '.href).then(response => response.text())'),
    /核对测试账号的请求权限/);
  await click('#projectAgentAttachment ' + action('close-report-file'));
  await screen('employee-report-sample-detail', 390, 844);
  await goto('project-agent-mobile&actor=acct-employee-lin&tab=report');
  await waitFor(mobile + action('revise-report'));
  const reportDates = await evaluate(`(() => {
    const demo = projectAgentPilot;
    const currentDate = demo.reportWorkDate();
    const earlierDate = demo.shiftDay(currentDate, -2);
    const earlierSubmission = demo.shiftDay(earlierDate, 1) + 'T10:00:00+08:00';
    const updated = demo.apply(projectAgentPilotView.read(), {
      actor: demo.roles.employee, type: 'submit-report', at: earlierSubmission,
      rows: [{ id: 'archived-browser-fixture', project: demo.pilotId, text: '浏览器验证用的历史进展' }],
    });
    localStorage.setItem(demo.key, JSON.stringify(updated));
    return { currentDate, earlierDate, emptyDate: demo.shiftDay(currentDate, -10) };
  })()`);
  await click(mobile + action('revise-report'));
  await click(mobile + action('edit-report-row', 'codex-lin'));
  await fill(mobile + '.pa-report-editor textarea', '核对后更新联调进展。');
  await click(mobile + submit);
  await click(mobile + action('report-history'));
  assert.deepEqual(await displayedDates(), [reportDates.currentDate, ...sampleDates]);
  await screen('employee-report-history-narrow', 320, 740);
  await screen('employee-report-history', 390, 844);
  await fill(historyDate, reportDates.earlierDate, true);
  await click(mobile + action('report-history-detail', reportDates.earlierDate));
  assert.match(await evaluate(sel(mobile + '.pa-report-reading') + '.textContent'), /浏览器验证用的历史进展/);
  assert.doesNotMatch(await evaluate(sel(mobile + '.pa-page-head p') + '.textContent'), /演示日报/);
  await click(mobile + action('back'));
  assert.equal(await evaluate(sel(historyDate) + '.value'), reportDates.earlierDate);
  await fill(historyDate, reportDates.emptyDate, true);
  assert.match(await evaluate(sel(mobile + '.pa-report-history-list') + '.textContent'), /这一天没有已提交的日报/);
  await click(mobile + action('clear-report-history-date'));
  await click(mobile + action('report-history-detail', reportDates.currentDate));
  assert.match(await evaluate(sel(mobile + '.pa-report-reading') + '.textContent'), /核对后更新联调进展/);
  await click(mobile + '.pa-report-versions summary');
  assert.match(await evaluate(sel(mobile + '.pa-report-versions details[open]') + '.textContent'), /第 1 版/);
  await click(mobile + '.pa-report-versions ' + action('view-report-file', submittedAttachment.attachments[0].id));
  await waitFor('#projectAgentAttachment[open] img');
  await click('#projectAgentAttachment ' + action('close-report-file'));
  await screen('employee-report-history-detail', 390, 844);
  await fill(mobile + '[data-pa-account]', 'acct-employee-zhou', true);
  await click(mobile + action('nav-report'));
  await click(mobile + action('report-history'));
  assert.deepEqual(await displayedDates(), sampleDates.slice(0, 2));
  await click(mobile + action('report-history-detail', sampleDates[0]));
  assert.match(await evaluate(sel(mobile + '.pa-report-reading') + '.textContent'), /已根据开发反馈补充无权限校验用例/);
  await fill(mobile + '[data-pa-account]', 'acct-supervisor', true);
  await click(mobile + action('nav-report'));
  await click(mobile + action('report-history'));
  assert.match(await evaluate(sel(mobile + '.pa-report-history-list') + '.textContent'), /暂无已提交的日报/);
  assert.deepEqual(errors, []);
  writeFileSync(resolve(output, 'audit.json'), JSON.stringify({ status: 'PASS', source: server.sha256, step, errors }, null, 2));
  console.log(JSON.stringify({ status: 'PASS', source: server.sha256, output }, null, 2));
} catch (error) {
  const formStatus = await evaluate(`Array.from(document.querySelectorAll('[data-pa-form]')).filter(form => form.getClientRects().length).map(form => ({
    error: form.querySelector('[data-pa-error]')?.textContent,
    invalid: [...form.querySelectorAll(':invalid')].map(field => field.name),
  }))`).catch(() => []);
  console.error(JSON.stringify({ step, errors, formStatus }, null, 2));
  throw error;
} finally {
  socket.close();
  await stopManagedBrowser(browser);
}
