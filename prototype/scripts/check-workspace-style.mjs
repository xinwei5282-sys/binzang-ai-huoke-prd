import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { waitForPrototypeTarget } from './lib/managed-browser.mjs';

const { values } = parseArgs({ options: {
  port: { type: 'string' }, width: { type: 'string' }, height: { type: 'string' },
  url: { type: 'string', default: 'http://127.0.0.1:8010/index.html' },
} });
const width = Number(values.width);
const height = Number(values.height);
const mobile = width <= 760;
const size = { title: '24px', section: '18px', body: mobile ? '16px' : '14px', meta: mobile ? '14px' : '12px' };
const target = await waitForPrototypeTarget(Number(values.port), 8000, values.url);
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

const pending = new Map();
const runtimeErrors = [];
let requestId = 0;
socket.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.method === 'Runtime.exceptionThrown') {
    runtimeErrors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
  }
  const request = pending.get(message.id);
  if (!request) return;
  clearTimeout(request.timer);
  pending.delete(message.id);
  if (message.error) request.reject(new Error(message.error.message));
  else request.resolve(message.result);
});

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`${method} timed out`));
    }, 8000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression, awaitPromise = false) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}

async function click(selector) {
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
}

async function checkFonts(area, expectations) {
  for (const [selector, role] of Object.entries(expectations)) {
    const actual = await evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})]
      .filter(element => element.getClientRects().length)
      .map(element => getComputedStyle(element).fontSize)`);
    assert.ok(actual.length, `${width}px ${area}: no rendered match for ${selector}`);
    assert.deepEqual([...new Set(actual)], [size[role]], `${width}px ${area}: ${selector} must use ${role} (${size[role]})`);
  }
}

async function checkOperationsControls() {
  const result = await evaluate(`(async () => {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:99999';
    const loaded = new Promise(resolve => frame.onload = resolve);
    frame.src = new URL('operations/index.html#tenants', location.href);
    document.body.append(frame);
    try {
      await Promise.race([loaded, new Promise(resolve => setTimeout(resolve, 4500))]);
      const page = frame.contentDocument;
      const app = frame.contentWindow;
      if (innerWidth <= 880) {
        return { desktopOnly: page.querySelector('.desktop-notice').getClientRects().length > 0 &&
          !page.querySelector('#login').getClientRects().length };
      }
      page.querySelector('[data-act=do-login]').click();
      const actual = [];
      const measure = (area, selector) => {
        const controls = [...page.querySelectorAll(selector)].filter(el => el.getClientRects().length);
        for (const el of controls) {
          const style = app.getComputedStyle(el);
          const title = el.labels?.[0]?.textContent.trim() || el.id || el.getAttribute('aria-label') || el.tagName;
          actual.push({ area, title, font: style.fontSize, height: el.offsetHeight, radius: style.borderRadius, arrow: el.tagName === 'SELECT' ? [style.backgroundPositionX, style.paddingInlineEnd] : null });
        }
        return controls.length;
      };
      const gaps = [];
      const pages = [];
      for (const route of [...page.querySelectorAll('#nav [data-v]')].map(link => link.dataset.v)) {
        app.go(route);
        const heading = page.querySelector('.page.show .lead .t');
        if (heading) pages.push({ route, title: app.getComputedStyle(heading).fontSize,
          overflow: page.documentElement.scrollWidth - app.innerWidth });
      }
      for (const route of ['tenants', 'catalog', 'agents', 'audit', 'modelcfg']) {
        app.go(route);
        if(route==='agents')page.querySelector('[data-ops=agent-tab][data-value=enterprise]').click();
        if (!measure(route, '.page.show select')) gaps.push(route);
      }
      app.go('tenants');
      page.querySelector('.page.show .lead [data-act=new-tenant]').click();
      if (!measure('开户资料', '#ntAccount select, #ntAccount .inp')) gaps.push('开户资料');
      page.querySelector('[name=ntIndustry]').click();
      page.querySelector('#ntName').value = '回归验证';
      page.querySelector('#ntAdmin').value = '管理员';
      page.querySelector('#modal [data-mo]').click();
      if (!measure('功能配置', '#ntFilter')) gaps.push('功能配置');
      const panels=[...page.querySelectorAll('#ntFeatures .nt-options')];
      const capabilityGroups=panels.map(panel=>panel.dataset.family);
      const projectOptions=[...page.querySelectorAll('#ntFeatures [data-family="项目管理"].nt-options [data-opening-cap]')]
        .map(box=>[box.dataset.openingCap,box.labels[0].querySelector('b').textContent]);
      const openServices=panels.at(-1);
      const collapsed=!openServices.open;
      openServices.querySelector('summary').click();
      openServices.querySelector('[data-opening-cap=api]').click();
      const filter=page.querySelector('#ntFilter');
      filter.value='项目管理';
      filter.dispatchEvent(new app.Event('change',{bubbles:true}));
      const retained=openServices.hidden && openServices.querySelector('[data-opening-cap=api]').checked &&
        openServices.querySelector('summary small').textContent==='已选 1 / 2' &&
        page.querySelector('#ntReceipt').textContent.includes('开放 API / MCP');
      const listedArchive=Boolean(page.querySelector('#tenantTbl [data-ops=tenant-record]'));
      const editCount=page.querySelectorAll('#tenantTbl tr[data-tenant-id=health-demo] [data-ops=tenant-edit]').length;
      const content = [...page.querySelectorAll('#ntFeatures [data-opening-cap]')].map(node=>node.dataset.openingCap);
      const confirm=()=>page.querySelector('#modal [data-mo]').click();
      confirm();
      const tenantRow=[...page.querySelectorAll('#tenantTbl tbody tr')].find(r=>r.querySelector('.tt').textContent==='回归验证');
      const newId=tenantRow.dataset.tenantId;
      app.closeModal();app.go('tenants');
      tenantRow.querySelector('[data-ops=tenant-edit]').click();confirm();
      const apiBox=page.querySelector('[data-opening-cap=api]');
      const reopened=apiBox.checked;
      apiBox.closest('details').open=true;apiBox.click();confirm();
      app.closeModal();
      const subscription=JSON.parse(app.localStorage.getItem('yunjiazu.platform.ops.v1.subscription.'+newId));
      const editSaved=reopened && !subscription.ids.includes('api') && subscription.ids.includes('brief');
      app.go('industries');
      page.querySelector('[data-ops=pack]').click();
      const packModules=page.querySelectorAll('#modal .nt-options').length;
      const projectPanel=page.querySelector('[data-pick=base]').closest('details');
      projectPanel.open=true;
      const minutes=page.querySelector('[data-pick=extract]');
      minutes.click();confirm();
      app.go('catalog');
      let merchant=page.querySelector('[data-p=catalog] [data-opchange=tenant]');
      merchant.value=newId;merchant.dispatchEvent(new app.Event('change',{bubbles:true}));
      page.querySelector('[data-p=catalog] [data-ops=apply]').click();confirm();
      const minutesOnly=app.projectGrant.allows(newId,'extract')&&!app.projectGrant.allows(newId,'base');
      app.go('industries');page.querySelector('[data-ops=pack]').click();
      page.querySelector('[data-pick=base]').closest('details').open=true;
      page.querySelector('[data-pick=base]').click();
      page.querySelector('[data-pick=report]').click();confirm();
      app.go('catalog');
      const tenantSelector=page.querySelector('[data-p=catalog] [data-opchange=tenant]');
      tenantSelector.value=newId;tenantSelector.dispatchEvent(new app.Event('change',{bubbles:true}));
      page.querySelector('[data-p=catalog] [data-ops=apply]').click();confirm();
      const applied=app.projectGrant.allows(newId,'report');
      app.go('overview');
      const metrics = app.getComputedStyle(page.querySelector('.ops-metric strong'));
      return { actual, gaps, pages, capabilityGroups, content, collapsed, retained, listedArchive, editCount, editSaved, packModules, minutesOnly, applied, projectOptions, uiFont: app.getComputedStyle(page.body).fontFamily,
        metricsFont: metrics.fontFamily, metricsDigits: metrics.fontVariantNumeric };
    } finally {
      frame.remove();
    }
  })()`, true);
  if (width <= 880) {
    assert.equal(result.desktopOnly, true, '运营后台窄屏应提示使用电脑');
    return;
  }
  assert.deepEqual(result.capabilityGroups, ['企业大脑与知识库','品牌与内容营销','AI 获客','项目管理','企业经营分析','开放服务']);
  assert.ok(result.collapsed && result.retained, '开放服务默认收起，筛选后保留勾选、计数和摘要');
  assert.equal(result.listedArchive,false);
  assert.deepEqual(result.projectOptions,[['base','项目管理'],['extract','会议纪要'],['report','日报辅助'],['analysis','项目经营分析'],['write','AI 建单与回写'],['supervision','督办']]);
  assert.equal(result.editCount,1);
  assert.ok(result.editSaved, '编辑商家回填并保存已有授权');
  assert.equal(result.packModules,6);
  assert.ok(result.minutesOnly,'行业包允许单独开通会议纪要');
  assert.ok(result.applied, '行业包中选择的项目功能应写入商家项目授权');
  assert.ok(!result.content.includes('sales'));
  for (const cap of ['moments','wechat','avatar','remix','acquisitionPlan','viralTrack','report']) {
    assert.ok(result.content.includes(cap), `开户缺少功能 ${cap}`);
  }
  assert.match(result.uiFont, /PingFang SC.*HarmonyOS Sans SC.*Microsoft YaHei/);
  assert.match(result.metricsFont, /^Sora,/);
  assert.equal(result.metricsDigits, 'tabular-nums');
  assert.deepEqual(result.gaps, [], '运营后台缺少预期控件');
  assert.ok(result.pages.length >= 8, '运营后台页面缺少检查覆盖');
  for (const { route, title, overflow } of result.pages) {
    assert.equal(title, size.title, `运营后台 ${route} 页面标题`);
    assert.ok(overflow <= 2, `运营后台 ${route} 页面横向溢出 ${overflow}px`);
  }
  for (const { area, title, font, height, radius, arrow } of result.actual) {
    assert.deepEqual([font, height, radius], [size.body, mobile ? 44 : 36, '4px'],
      `${width}px 运营后台 ${area} / ${title} 控件样式偏离规范`);
    if (arrow) assert.deepEqual(arrow, ['calc(100% - 11px)', '32px'], `${area} / ${title} 下拉箭头间距偏离全局样式`);
  }
  console.log(`PASS ${width}x${height}: 运营后台 ${result.actual.length} 个表单控件`);
}

async function checkMobileReportProject() {
  for (const viewport of [320, 390]) {
    const result = await evaluate(`(async () => {
      const frame = document.createElement('iframe');
      frame.style.cssText = 'position:fixed;left:0;top:0;height:100%;border:0;z-index:99999';
      frame.style.width = '${viewport}px';
      const route = new URL(location.pathname, location.href);
      route.search = 'review=project-agent-mobile&actor=acct-employee-lin&preview=static&tab=report';
      frame.src = route;
      document.body.append(frame);

      try {
        const rowSelector = '[data-report-row-key="collected-portal-progress"]';
        const selectSelector = '.pa-report-progress-head select';
        const deadline = Date.now() + 6000;
        const ready = () => frame.contentDocument?.querySelector(rowSelector)?.querySelector(selectSelector)?.getClientRects().length;
        while (!ready() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
        if (!ready()) return null;

        const page = frame.contentDocument;
        const app = frame.contentWindow;
        const measure = () => {
          const row = page.querySelector(rowSelector);
          const select = row.querySelector(selectSelector);
          const bounds = select.getBoundingClientRect();
          const group = row.closest('[data-pa-report-project]');
          const headline = group.querySelector('.pa-section-head').getBoundingClientRect();
          const field = row.querySelector('.pa-report-progress-head').getBoundingClientRect();
          const body = row.querySelector('.pa-report-item');
          const contentStart = body.getBoundingClientRect().top + parseFloat(app.getComputedStyle(body).paddingBlockStart);
          const style = app.getComputedStyle(select);
          const identityStyle = app.getComputedStyle(page.querySelector('#projectAgentMobile [data-pa-account]'));
          const selectStyle = computed => [computed.appearance, computed.backgroundImage, computed.backgroundPosition, computed.paddingInlineEnd];
          return {
            width: app.innerWidth,
            project: group.dataset.paReportProject,
            topGap: Math.round(bounds.top - Math.max(headline.bottom, field.top)),
            bottomGap: Math.round(contentStart - bounds.bottom),
            height: Math.round(bounds.height),
            overflow: page.documentElement.scrollWidth - page.documentElement.clientWidth,
            sharedSelect: style.backgroundImage !== 'none' &&
              JSON.stringify(selectStyle(style)) === JSON.stringify(selectStyle(identityStyle)),
          };
        };

        const before = measure();
        const select = page.querySelector(rowSelector).querySelector(selectSelector);
        select.value = 'proj-agent-journey';
        select.dispatchEvent(new app.Event('change', { bubbles: true }));
        return { before, after: measure() };
      } finally {
        frame.remove();
      }
    })()`, true);

    const area = `${viewport}px 移动端日报项目下拉`;
    assert.ok(result, `${area}：找不到可见的演示日报下拉，请核对路由和数据`);
    const expected = { width: viewport, topGap: 8, bottomGap: 8, height: 44, overflow: 0, sharedSelect: true };
    assert.deepEqual(result.before, { ...expected, project: 'proj-agent-pilot' }, `${area}：默认状态偏离规范`);
    assert.deepEqual(result.after, { ...expected, project: 'proj-agent-journey' }, `${area}：切换项目后偏离规范`);
    console.log(`PASS ${area}：标准箭头、上下各 8px、44px 高，切换项目后复测通过`);
  }
}

try {
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  const deadline = Date.now() + 8000;
  while (!await evaluate("typeof reviewState === 'function' && typeof renderWorkProjectList === 'function'")) {
    if (Date.now() >= deadline) throw new Error('Prototype workspace did not finish loading');
    await delay(100);
  }
  await checkOperationsControls();
  if (mobile) await checkMobileReportProject();
  await evaluate("reviewState('home');setWorkHubAccount('acct-boss');clearWorkTaskFilters()");
  assert.equal(await evaluate("document.body.classList.contains('login-active')"), false);
  await click('[data-act=filter-work-task-status][data-status=pending]');
  const tasks = '#homeWorkTaskWorkspace';
  await checkFonts('工作台待办', {
    [`${tasks} .work-task-card-copy b`]: 'body',
    [`${tasks} .work-task-due`]: 'body',
    [`${tasks} .work-task-card .bdg`]: 'meta',
    [`${tasks} .workbench-status-toggle span`]: 'body',
    [`${tasks} .workbench-status-toggle b`]: 'meta',
    [`${tasks} .work-calendar-time`]: 'meta',
    [`${tasks} .work-calendar-day span`]: 'meta',
  });
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('.work-task-card-top')].slice(0,2).map(card=>card.querySelector('.bdg:last-child')?.textContent)`), ['待决策', '待审批']);
  assert.equal(await evaluate("document.querySelector('.workbench-heading-tools [data-act=open-customer-management-projects]').textContent"), '管理项目');
  const taskDropdown = await evaluate("getComputedStyle(document.querySelector('#workTaskFilter')).backgroundImage");
  assert.notEqual(taskDropdown, 'none');

  await click('.workbench-heading-tools [data-act=open-customer-management-projects]');
  await click('[data-view-key=portfolio][data-view-value=list]');
  const table = '.project-list-table';
  await checkFonts('项目管理列表', {
    ...(!mobile && { [`${table} thead th`]: 'body' }),
    [`${table} tbody td`]: 'body',
    [`${table} tbody td:first-child b`]: 'body',
    '.schedule-portfolio .schedule-switch .btn': 'body',
    [`${table} .project-list-deadlines`]: 'body',
    [`${table} .bdg`]: 'meta',
    [`${table} .rowact>.btn`]: 'body',
  });
  assert.equal(await evaluate("getComputedStyle(document.querySelector('#projectFilterMenu summary')).backgroundImage"), taskDropdown);
  await click('#projectFilterMenu summary');
  assert.equal(await evaluate("document.querySelector('#projectFilterMenu').open"), true);
  await click('#projectFilterMenu summary');

  await click('[data-view-key=portfolio][data-view-value=gantt]');
  await checkFonts('项目甘特图', {
    '.schedule-row-title': 'body',
    '.schedule-axis time': 'meta',
    '.schedule-legend': 'meta',
  });
  await click('[data-view-key=portfolio][data-view-value=calendar]');
  await checkFonts('项目日历', {
    '.schedule-calendar-head h4': 'section',
    '.schedule-calendar>b': 'meta',
    '.schedule-day time': 'meta',
    '.schedule-calendar-head .schedule-switch .btn': 'body',
  });
  await click('[data-view-key=portfolio][data-view-value=list]');
  await click('.project-list-table [data-act=open-work-project][data-project-id=proj-growth]');
  await click('[data-project-tab=decisions]');
  await checkFonts('项目审批与决策', { '#project-panel-decisions .perm': 'meta' });
  await click('[data-project-tab=overview]');
  await checkFonts('项目概览', { '.project-detail-heading h2': 'title', '#project-panel-overview small': 'meta' });
  const detailTabs = [
    ['overview', '.project-summary-main h3', 'section'],
    ['work-items', '.project-current-tasks h4', 'section'],
    ['schedule', '.schedule-heading h4', 'section'],
    ['reports', '.pr-section-title h3', 'section'],
    ['decisions', '.project-panel h3', 'section'],
    ['stage', '.project-delivery-summary h3', 'section'],
  ];
  for (const [tab, heading, role] of detailTabs) {
    await click(`[data-project-tab=${tab}]`);
    const panel = `#project-panel-${tab}:not([hidden])`;
    await checkFonts(`详情 ${tab}`, {
      [`${panel} ${heading}`]: role,
      [`${panel} .btn`]: 'body',
    });
    assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth + 2'), true, tab);
  }
  await click('#pagePrdTrigger');
  await checkFonts('项目详情 PRD', {
    '#pagePrdDrawer.show .page-prd-head h2': 'section',
    '#pagePrdDrawer.show .page-prd-overview dt': 'meta',
    '#pagePrdDrawer.show .page-prd-overview dd': 'body',
    '#pagePrdDrawer.show .page-prd-table td': 'body',
  });
  await click('#pagePrdDrawer [data-act=close-page-prd]');
  await click('.top-path-back');
  assert.equal(await evaluate("document.querySelector('#projectPortfolioHeading').hidden"), false);

  await click('[data-act=create-work-project]');
  await click('#modal [name=project-create-type][value=standard]');
  await click('#modal [data-mo]');
  await checkFonts('创建项目', {
    '#mask.show #modal h4': 'section',
    '#modal .project-create-progress span': 'body',
    '#modal .field label': 'meta',
    '#modal input.inp': 'body',
  });
  await click('#modal [data-mc]');

  await click('.project-list-table [data-act=open-work-project][data-project-id=proj-eight-stage-acceptance-demo]');
  assert.equal(await evaluate(`document.querySelectorAll('#project-panel-overview [data-tab="work-items"],#project-panel-overview [data-tab="schedule"]').length`), 0);
  await click('[data-project-tab=work-items]');
  assert.equal(await evaluate("document.querySelectorAll('#project-panel-work-items [data-act=open-project-task-list]').length"), 0);
  if (mobile) {
    assert.equal(await evaluate(`(() => {
      const trigger = document.querySelector('#pagePrdTrigger');
      const workspace = document.querySelector('.project-detail-workspace');
      return getComputedStyle(trigger).position === 'fixed' &&
        workspace.getBoundingClientRect().right < trigger.getBoundingClientRect().left;
    })()`), true, 'right-side PRD must not overlap project content');
  }
  await click('[data-project-tab=stage]');
  await evaluate(`(() => {
    const jump = document.querySelector('#projectDeliveryJump');
    jump.value = 'project-delivery-acceptance';
    jump.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  assert.equal(await evaluate("document.activeElement.id"), 'project-delivery-acceptance');
  await click('.top-path-back');

  await evaluate("go('channel-settings')");
  for (const provider of ['wecom', 'feishu', 'dingtalk']) {
    await click(`[data-act=oa-select][data-provider=${provider}]`);
    await checkFonts(`渠道设置 ${provider}`, {
      '#officeConnectionForm .field input': 'body',
      '#officeConnectionForm .field label': 'meta',
      '#officeConnectionForm .mini': 'meta',
    });
  }
  assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth + 2'), true);
  assert.deepEqual(runtimeErrors, []);
  console.log(`PASS ${width}x${height}: workbench, project list, Gantt, project detail and three channel settings`);
} finally {
  socket.close();
}
