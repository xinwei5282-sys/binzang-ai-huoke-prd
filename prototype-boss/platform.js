// Platform operations reads published capability metadata. Business records stay in the owning system.
(() => {
  const grant = window.projectGrant;
  const pilot = grant.pilot;
  const key = 'yunjiazu.platform.ops.v1.';
  const groups = ['大健康', '殡葬服务', '通用企业服务'];
  const names = {overview:'运营总览', channels:'渠道代开', industries:'行业包与 SOP', catalog:'功能目录', agents:'Agent 运营', connections:'数据与开放接口', audit:'调用与审计'};
  for (const [route,name] of Object.entries(names)) titles[route] = [name,'云家族企业 AI 平台'];
  const own = '企业大脑开放平台';
  const modules = [
    {name:'企业大脑与知识库', sections:[
      {name:'', items:[
        ['kb','企业知识库','一企一库，总部授权人员维护上传、采集、分类、冲突审核和版本。'],
        ['knowledge','企业知识问答','总部授权人员维护知识，成员使用获准内容。'],
        ['industryKnowledge','行业知识引用','引用行业发布版本，企业私有资料按租户隔离。'],
      ]},
    ]},
    {name:'品牌与内容营销', sections:[
      {name:'品牌', items:[
        ['brand','品牌规划与 VI','管理品牌定位、标识与视觉规范。'],
      ]},
      {name:'图文与演示', items:[
        ['poster','营销海报','市场岗位调用企业品牌素材与海报 Skill。'],
        ['moments','朋友圈图文','生成、编辑和导出朋友圈图文草稿。'],
        ['wechat','公众号文章','创作与复核公众号文章，发布取决于渠道授权。'],
        ['slides','PPT 演示文稿','市场岗位引用获准材料生成 PPT。'],
      ]},
      {name:'视频', items:[
        ['video','营销视频','市场岗位依据素材授权生成视频草稿。'],
        ['remix','AI 混剪','组合脚本、片段、口播和字幕。'],
        ['avatar','数字人','管理数字人形象及其口播素材。'],
      ]},
    ]},
    {name:'AI 获客', sections:[
      {name:'', items:[
        ['acquisitionPlan','获客计划','制定渠道计划与交付排期。'],
        ['viralTrack','爆款追踪','追踪热门内容并整理选题。'],
        ['leads','线索获客','工作台接收咨询，按商家设置移交授权销售岗位或 CRM。'],
        ['sales','AI 销售','列入总体规划，另行排期。'],
      ]},
    ]},
    {name:'项目管理', sections:[
      {name:'', items:[
        ...grant.catalog,
        ['supervision','督办','配置独立交办及项目事项督办。当前为开通配置演示。'],
      ]},
    ]},
    {name:'企业经营分析', sections:[
      {name:'', items:[
        ['diagnosis','企业诊断','整理企业画像并生成经营诊断。'],
        ['brief','经营分析 Agent','调用经营分析智能体生成经营简报；使用前由总部绑定数据源与指标授权范围。'],
      ]},
      {name:'配套数据服务', items:[
        ['data','经营数据服务','总部绑定指标、组织范围与获准的数据源。'],
      ]},
    ]},
    {name:'开放服务', sections:[
      {name:'', items:[
        ['inference','行业模型推理','调用已发布的行业模型版本，企业大脑维护评测和版本。'],
        ['api','开放 API / MCP','应用绑定租户、调用范围、额度与到期时间。'],
      ]},
    ]},
  ];
  const capabilityGroups = modules.map(module=>module.name);
  const products = modules.flatMap(module=>module.sections.flatMap(section=>
    section.items.map(([id,name,scope])=>({id,name,scope,family:module.name,section:section.name}))));
  const product = id => products.find(item=>item.id===id);
  const isProject = id => grant.catalog.some(([key])=>key===id);
  const deps = {knowledge:['kb'],poster:['knowledge'],video:['knowledge'],slides:['knowledge'],brief:['data'],...grant.dependencies};
  const agents = [
    ['项目管理 Agent','write','proj.follow','1.2','人工确认行动项后','项目任务、派工动作','有派工权的项目成员确认，项目系统复核并返回任务号。'],
    ['日报 Agent','report','proj.daily','1.1','员工发起或按企业日历','语言模型、授权工作记录','以本人身份整理，员工确认后主管按所管项目回读。'],
    ['会议纪要 Agent','extract','proj.meeting','1.0','录音就绪后','语音识别、语言模型','录音与转写按材料授权，会议发起与任务派工分别验权。'],
    ['项目经营分析 Agent','analysis','proj.analysis','1.0','主管查看项目分析时','项目指标、风险分析','仅汇总该成员所管项目。'],
    ['经营分析 Agent','brief','biz.brief','1.1','定时简报或按需调用','经营指标、行业模型','按规则授权取数，投递时复核接收人权限。']
  ];
  const projectScenes = [
    ['meeting-dispatch','会议派发待办',['extract'],false],
    ['project-supervision','项目事项催办',['base','supervision'],true],
    ['daily-report','日报辅助',['base','report'],false],
    ['project-analysis','项目分析',['base','analysis'],false]
  ];
  const promptSeeds = {
    'proj.follow':'从已确认的会议纪要提取行动要求。给出标题、负责人和协办人候选、截止日期、办结要求及原文时间点。缺项标记待确认。派发前由有权限的人员核对。',
    'proj.daily':'依据当前员工有权查看的任务、会议及工作记录，按项目整理进展、问题和下一步，并附来源。由本人确认后提交。',
    'proj.meeting':'基于原话整理结论和行动项，保留说话人和时间点。身份与责任归属不明确时交人工核对。',
    'proj.analysis':'在授权项目范围内汇总完成情况、逾期和卡点。区分已知事实与建议，列出支持依据。',
    'biz.brief':'在授权范围内读取已配置指标，说明统计周期和口径，整理经营变化并附数据来源。'
  };
  const connectors=[
    ['商城 / CRM','业务连接器','订单、客户与商机','增量同步，源系统保留写入权','data'],
    ['代理系统','业务连接器','渠道层级、报单','绑定商家与组织，按映射汇总','data'],
    ['云家族项目服务','业务动作','项目、任务、排期与督办','自研接口待接入，正式运行时记录写入回执和请求编号','base'],
    ['官网 / 公众号','知识采集','已授权公开资料','归档来源，冲突按企业策略处理','knowledge'],
    ['WorkBuddy / 外部应用','API / MCP','已发布的模型、工具与 Agent','应用携带租户、调用身份和用途','api']
  ];
  const packDefault=[
    {ids:['kb','knowledge','poster','data','brief'],sop:'资质核验 → 内容审核 → 渠道简报',org:'总部 → 代理商 → 员工'},
    {ids:['kb','knowledge','poster','video'],sop:'客户受理 → 服务确认 → 交付回访',org:'平台 → 渠道商 → 一条龙 → 员工'},
    {ids:['kb','knowledge','data'],sop:'需求受理 → 项目交接 → 验收',org:'总部 → 部门 → 员工'}
  ];
  const sample=[
    {id:'DEMO-041',tenant:pilot,agent:'proj.meeting',version:'1.0',at:'2026-12-04T01:42:00Z',status:'失败',code:'ASR_TIMEOUT',detail:'转写服务超时。按调用编号核对服务状态，由获准发起人在业务端重试。'},
    {id:'DEMO-040',tenant:pilot,agent:'proj.daily',version:'1.1',at:'2026-12-04T01:15:00Z',status:'成功',code:'OK',detail:'日报草稿已返回调用方。'},
    {id:'DEMO-039',tenant:'health-demo',agent:'biz.brief',version:'1.1',at:'2026-12-04T01:00:00Z',status:'成功',code:'OK',detail:'指标查询完成，已执行接收范围检查。'}
  ];
  function read(part,fallback){return JSON.parse(localStorage.getItem(key+part)||'null')??fallback;}
  function save(part,value){localStorage.setItem(key+part,JSON.stringify(value));}
  const esc = value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const btn=(label,action,value='',style='')=>'<button class="btn sm '+style+'" data-ops="'+action+'" data-value="'+esc(value)+'">'+esc(label)+'</button>';
  const badge=(label,tone='mut')=>'<span class="bdg '+tone+'">'+esc(label)+'</span>';
  const lead=(title,sub,actions='')=>'<div class="lead"><div><div class="t">'+title+'</div><div class="s">'+sub+'</div></div>'+actions+'</div>';
  const rows=()=>[...document.querySelectorAll('#tenantTbl tbody tr')];
  const getRow=id=>rows().find(row=>row.dataset.tenantId===id);
  const tenantName=id=>getRow(id)?.querySelector('.tt')?.textContent||id;
  const currentIndustry=id=>getRow(id)?.dataset.industry||groups[2];
  const isActive=id=>getRow(id)?.cells[2].textContent.trim()==='已开通'&&grant.read(id).active;
  const date=value=>new Date(value).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
  const pack=industry=>read('pack.'+industry,{...packDefault[groups.indexOf(industry)],version:1});
  function subscription(id){
    const initial=id==='health-demo'?packDefault[0].ids:[];
    return read('subscription.'+id,{ids:initial,version:0,packVersion:id==='health-demo'?1:null});
  }
  function enabled(id,cap){
    if(!isActive(id))return false;
    return isProject(cap)?grant.allows(id,cap):subscription(id).ids.includes(cap);
  }
  function event(type,tenant,summary){
    const logs=read('changes',[]);
    logs.unshift({id:crypto.randomUUID(),at:new Date().toISOString(),type,tenant,summary});
    save('changes',logs);
  }
  let tenant=pilot, auditTenant='*', auditType='runs', failedOnly=false, query='', catalogGroup='全部';
  let current='overview';
  function tenantSelect(id,all=false){
    const select=(value,name)=>'<option value="'+esc(value)+'" '+(id===value?'selected':'')+'>'+esc(name)+'</option>';
    return '<label class="ops-select">商家<select data-opchange="tenant" aria-label="查看商家">'+(all?select('*','全部商家'):'')+
      rows().map(r=>select(r.dataset.tenantId,r.querySelector('.tt').textContent)).join('')+'</select></label>';
  }
  function status(id,cap){return enabled(id,cap)?badge('已开通','ok'):badge(isActive(id)?'未开通':'账号不可用');}
  function readOnly(title,body){
    modal(title,body,'关闭',closeModal,true);document.querySelector('#modal [data-mc]').hidden=true;
  }
  function layoutList(headers,body){
    return '<div class="ops-scroll"><table><thead><tr>'+headers.map(t=>'<th>'+t+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>';
  }
  function modulePanels(options, row, initial) {
    return capabilityGroups.map(family=>{
      const items=options.filter(c=>c.family===family);
      if(!items.length)return '';
      const sections=[...new Set(items.map(c=>c.section))].map(section=>{
        const subset=items.filter(c=>c.section===section);
        return (section?'<h6>'+esc(section)+'</h6>':'')+'<div class="nt-items">'+subset.map(row).join('')+'</div>';
      }).join('');
      const count=items.filter(c=>initial.includes(c.id)).length;
      return '<details class="nt-options" data-family="'+esc(family)+'" '+(count&&family!=='开放服务'?'open':'')+'><summary><b>'+esc(family)+'</b><small>已选 '+count+' / '+items.length+'</small></summary>'+sections+'</details>';
    }).join('');
  }
  function syncPanelCounts(container) {
    for(const panel of container.querySelectorAll('.nt-options')){
      const boxes=[...panel.querySelectorAll('input[type=checkbox]')];
      panel.querySelector('summary small').textContent='已选 '+boxes.filter(box=>box.checked).length+' / '+boxes.length;
    }
  }
  function openGrants(id){getRow(id)?.querySelector('[data-project-grants]')?.click();}
  function changeBundle(id,fromPack=false){
    const industry=currentIndustry(id), bundle=pack(industry), old=subscription(id);
    const options=products.filter(c=>c.id!=='sales');
    const previousProject=grant.read(id);
    const previous=[...old.ids,...grant.catalog.filter(([cap])=>previousProject.flags[cap]).map(([cap])=>cap)];
    const initial=fromPack?[...previous,...bundle.ids]:previous;
    const fields=modulePanels(options,c=>'<label class="pg-option"><input type="checkbox" data-cap="'+c.id+'" '+(initial.includes(c.id)?'checked':'')+'><span><b>'+c.name+'</b><small>'+c.scope+'</small></span></label>',initial);
    modal('配置商家能力', '<p class="ops-sub">'+esc(tenantName(id))+' · '+esc(industry)+' · '+(fromPack?'应用行业包 v'+bundle.version:'单项开通')+'</p>'+fields+'<p data-feedback role="status"></p>','保存配置',()=>{
      if(!isActive(id)){toast('商家账号当前不可用','warn');return;}
      if(old.version!==subscription(id).version||grant.read(id).version!==previousProject.version||(fromPack&&pack(industry).version!==bundle.version)){toast('配置已变更，请重新打开','warn');return;}
      const selected=[...document.querySelectorAll('#modal [data-cap]:checked')].map(e=>e.dataset.cap);
      for(const cap of selected){
        const missing=(deps[cap]||[]).find(d=>!selected.includes(d));
        if(missing){document.querySelector('[data-feedback]').textContent=product(cap).name+'需要先开通'+product(missing).name;return;}
      }
      const changes=options.filter(c=>previous.includes(c.id)!==selected.includes(c.id)).map(c=>(selected.includes(c.id)?'开通':'关闭')+c.name);
      const packVersion=fromPack?bundle.version:old.packVersion;
      if(changes.length||packVersion!==old.packVersion){
        const keys=[grant.prefix+id,key+'subscription.'+id,key+'changes'];
        const before=keys.map(k=>localStorage.getItem(k));
        try {
          grant.save(id,previousProject.version,Object.fromEntries(grant.catalog.map(([cap])=>[cap,selected.includes(cap)])),previousProject.active);
          save('subscription.'+id,{ids:selected.filter(cap=>!isProject(cap)),version:old.version+1,packVersion});
          event('能力开通',id,[...changes,...(fromPack?['采用'+industry+'包 v'+packVersion]:[])].join('、'));
        } catch(error) {
          keys.forEach((k,i)=>{if(before[i]===null)localStorage.removeItem(k);else localStorage.setItem(k,before[i]);});
          document.querySelector('#modal [data-feedback]').textContent='保存失败，请重试。';return;
        }
        window.projectOpening.refreshSummary(getRow(id));
      }
      closeModal();refresh();toast('商家配置已保存','ok');
    },true);
    if(!isActive(id))document.querySelector('#modal [data-mo]').disabled=true;
  }
  function editPack(industry){
    const currentPack=pack(industry);
    const inputs=modulePanels(products.filter(c=>c.id!=='sales'),c=>'<label class="pg-option"><input data-pick="'+c.id+'" type="checkbox" '+(currentPack.ids.includes(c.id)?'checked':'')+'>'+c.name+'</label>',currentPack.ids);
    modal('发布'+industry+'行业包','<label class="field">标准 SOP<input class="inp" id="opsSop" value="'+esc(currentPack.sop)+'" maxlength="140"></label>'+inputs+'<p data-feedback role="status">发布后由运营为指定商家应用新版本。</p>','发布 v'+(currentPack.version+1),()=>{
      const sop=document.querySelector('#opsSop').value.trim();
      const ids=[...document.querySelectorAll('#modal [data-pick]:checked')].map(c=>c.dataset.pick);
      const missing=ids.flatMap(id=>(deps[id]||[]).filter(d=>!ids.includes(d)));
      if(!sop||!ids.length||missing.length){document.querySelector('[data-feedback]').textContent=missing.length?'还需包含依赖能力：'+product(missing[0]).name:'请填写 SOP 并选择能力。';return;}
      if(pack(industry).version!==currentPack.version){toast('行业包已更新，请重新打开','warn');return;}
      save('pack.'+industry+'.v'+currentPack.version,currentPack);
      save('pack.'+industry,{...currentPack,ids,sop,version:currentPack.version+1});
      event('行业发布','',industry+' v'+(currentPack.version+1)+' · '+ids.length+' 项能力');
      closeModal();refresh();toast('行业包版本已发布','ok');
    },true);
  }
  document.addEventListener('change',event=>{
    if(event.target.matches('#modal [data-cap], #modal [data-pick]'))syncPanelCounts(document.querySelector('#modal'));
  });
  function calls(){return [...read('checks',[]),...sample];}
  function overview(){
    const list=rows(),active=list.filter(r=>isActive(r.dataset.tenantId)).length;
    const incident=calls().filter(c=>c.status==='失败').length;
    const stats=[['已开通商家',active,'共 '+list.length+' 家','tenants'],['行业发布包',groups.length,'可查看标准 SOP','industries'],['运营中的 Agent',agents.length,'已登记技术版本','agents'],['异常调用',incident,'含演示调用记录','failures']];
    const cards=stats.map(([label,num,sub,route])=>'<button class="ops-metric" data-ops="navigate" data-value="'+route+'"><span>'+label+'</span><strong>'+num+'</strong><small>'+sub+'　↗</small></button>').join('');
    const pending=list.filter(r=>['待开通','已到期'].includes(r.cells[2].textContent.trim()));
    const work=pending.map(r=>'<div class="ops-line"><div><b>'+esc(r.querySelector('.tt').textContent)+'</b><small>'+esc(r.cells[2].textContent.trim())+' · '+esc(r.dataset.industry)+'</small></div>'+btn('查看商家','tenant-record',r.dataset.tenantId)+'</div>').join('');
    const counts=groups.map(g=>list.filter(r=>r.dataset.industry===g).length);
    const distribution=groups.map((g,i)=>'<div class="ops-line"><div><b>'+g+'</b><small>'+esc(pack(g).org)+'</small></div><strong>'+counts[i]+' 家</strong></div>').join('');
    return lead('运营总览','商家开通、行业交付与调用情况',btn('开通新公司','new','','pri'))+'<div class="ops-metrics">'+cards+'</div><div class="ops-grid"><section class="card pad"><div class="ops-heading"><h3>待处理事项</h3>'+badge(pending.length+incident+' 项','warn')+'</div>'+work+
      (incident?'<div class="ops-line"><div><b>Agent 调用失败</b><small>按调用编号查看原因和处理方式</small></div>'+btn('排查异常','navigate','failures')+'</div>':'')+'</section><section class="card pad"><div class="ops-heading"><h3>商家行业分布</h3>'+btn('行业包','navigate','industries')+'</div><div class="ops-bars">'+counts.map((n,i)=>'<i style="flex:'+n+';background:var(--sector'+i+')"></i>').join('')+'</div>'+distribution+'</section></div>';
  }
  function channels(){
    return read('channels',[{id:'geyou',name:'格优渠道商（演示）',industry:'殡葬服务',active:true}]);
  }
  function channelPage(){
    return lead('渠道代开','平台按行业授予渠道代开资格，每次开户记录所属渠道。',btn('授权渠道','channel-new','','pri'))+
      '<div class="card pad">'+layoutList(['受托渠道','允许行业','已代开商家','资格','操作'],channels().map(c=>'<tr><td><b>'+esc(c.name)+'</b></td><td>'+esc(c.industry)+'</td><td>'+rows().filter(r=>r.dataset.channel===c.id).length+' 家</td><td>'+badge(c.active?'可代开':'已暂停',c.active?'ok':'mut')+'</td><td>'+btn(c.active?'暂停':'恢复','channel-toggle',c.id)+'</td></tr>').join(''))+'</div>';
  }
  function openAccount(pending, editing=false) {
    const companyKey='yunjiazu.project.newCompanies.v1';
    const id=pending?.dataset.tenantId||crypto.randomUUID();
    const stored=()=>JSON.parse(localStorage.getItem(companyKey)||'[]').find(company=>company.id===id);
    const original=stored();
    const subscriptionAtOpen=subscription(id);
    const projectAtOpen=grant.read(id);
    const originalCaps=editing?[...subscriptionAtOpen.ids,...grant.catalog.filter(([cap])=>projectAtOpen.flags[cap]).map(([cap])=>cap)]:[];
    const title=editing?'编辑商家账号':'开通商家账号';
    const field=(id,label,control)=>'<div class="field"><label for="'+id+'">'+label+'</label>'+control+'</div>';
    const input=(id,label,type='text',hint='')=>field(id,label,'<input class="inp" id="'+id+'" type="'+type+'" placeholder="'+hint+'">');
    const select=(id,label,options)=>field(id,label,'<select class="inp" id="'+id+'">'+options+'</select>');
    const icons=['M3 12h4l2-6 4 12 2-6h6','M12 19c-6 0-9-5-9-10 4 0 7 2 9 5 2-3 5-5 9-5 0 5-3 10-9 10Zm0-5c-1-2-2-4-2-6l2-4 2 4c0 2-1 4-2 6Z','M3 21h18M5 20V5l9-2v17m0-12h5v12M8 8h2m-2 4h2m-2 4h2'];
    const icon=path=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
    const industries=groups.map((g,i)=>'<label class="nt-sector"><input type="radio" name="ntIndustry" value="'+esc(g)+'">'+icon(icons[i])+'<span>'+esc(g)+'</span></label>').join('');
    const first='<section id="ntAccount"><fieldset class="nt-sectors"><legend>所属行业 <i>*</i></legend><div>'+industries+'</div></fieldset>'+
      '<h3>商家资料</h3><div class="nt-grid">'+input('ntName','公司名称 *','text','输入企业全称')+select('ntChannel','开户来源','')+
      select('ntPkg','服务套餐 *','<option>标准版</option><option>旗舰版</option>')+input('ntExpiry','服务到期日 *','date')+'</div>'+
      '<h3>管理员账号</h3><div class="nt-grid">'+input('ntAdmin','管理员姓名 *','text','输入姓名')+input('ntPhone','登录手机号','tel','输入手机号码')+
      (editing?'':field('ntPwd','初始密码','<div class="nt-password"><input class="inp" id="ntPwd"><button class="btn" data-act="gen-pwd">重新生成</button></div>'))+'</div></section>';
    const review='<aside class="nt-review"><details id="ntReview" open><summary>'+(editing?'账号摘要':'开户摘要')+'</summary><div id="ntReceipt"></div></details></aside>';
    let bundle, step=1;
    const opener=document.activeElement;
    modal(title,'<div class="nt-work"><main class="nt-main">'+first+'<section id="ntFeatures" hidden></section></main>'+review+'</div>','下一步：配置功能',advance,true);
    const form=document.querySelector('#modal'),get=id=>form.querySelector('#'+id);
    form.classList.add('nt-wizard');
    const heading=form.querySelector('h4'), footer=form.querySelector('.mf'),next=footer.querySelector('[data-mo]');
    heading.innerHTML='<span>'+icon('M3 21h18M5 20V6l9-3v17m0-10h5v10M8 9h2m-2 4h2')+title+'</span><span class="nt-steps"><b>1　账号与行业</b><i></i><b>2　配置功能</b></span>';
    footer.insertAdjacentHTML('afterbegin','<p class="nt-feedback" data-feedback role="status"></p>');
    const feedback=footer.querySelector('[data-feedback]');
    const back=document.createElement('button');back.className='btn';back.textContent='上一步';back.hidden=true;next.before(back);
    const features=get('ntFeatures'), account=get('ntAccount'),radios=[...account.querySelectorAll('[name=ntIndustry]')];
    const industryValue=()=>radios.find(r=>r.checked)?.value||'';
    if(!editing)get('ntPwd').value='Lc@'+crypto.randomUUID().slice(0,8);
    const end=new Date();end.setFullYear(end.getFullYear()+1);get('ntExpiry').value=end.toLocaleDateString('sv-SE');
    if(pending){get('ntName').value=pending.querySelector('.tt').textContent;const known=radios.find(r=>r.value===pending.dataset.industry);if(known)known.checked=true;get('ntPkg').value=pending.cells[1].querySelector('.bdg')?.textContent||'标准版';}
    if(editing){
      for(const radio of radios)radio.disabled=true;
      const packageName=pending.cells[1].querySelector('.bdg')?.textContent||pending.cells[1].firstChild.textContent.trim();
      if(![...get('ntPkg').options].some(option=>option.value===packageName)) get('ntPkg').add(new Option(packageName,packageName));
      get('ntPkg').value=packageName;
      get('ntExpiry').value=pending.cells[5].textContent.trim();
      get('ntAdmin').value=original?.admin||'';
      get('ntPhone').value=pending.cells[4].textContent.trim().replace(/^—$/,'');
    }
    function selectedCaps(){return [...features.querySelectorAll('[data-opening-cap]:checked')].map(el=>el.dataset.openingCap);}
    function updateSummary(){
      const industry=industryValue(), details=industry&&pack(industry);
      const selected=bundle?selectedCaps():(editing?originalCaps:(details?.ids||[]));
      const term=step===1&&!editing?'行业推荐':'已选功能';
      const summary=capabilityGroups.map(family=>{
        const items=products.filter(c=>c.family===family&&selected.includes(c.id));
        return items.length?'<h5>'+esc(family)+'</h5><ul>'+items.map(c=>'<li>'+esc(c.name)+'</li>').join('')+'</ul>':'';
      }).join('');
      syncPanelCounts(features);
      get('ntReceipt').innerHTML='<h3>'+esc(get('ntName').value.trim()||'待填写商家')+'</h3><dl>'+
        [['所属行业',industry||'待选择'],['服务套餐',get('ntPkg').value],['服务到期',get('ntExpiry').value||'待填写']].map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>'+
        '<div class="nt-review-title"><b>'+term+'</b><span>'+selected.length+' 项</span></div>'+
        (selected.length?summary:'<p>'+(industry?'暂无已选功能':'选定行业后显示推荐功能')+'</p>');
      get('ntReview').querySelector('summary').dataset.count=step===2?'已选 '+selected.length+' 项':(industry||'待选行业');
    }
    function resetIndustry(){
      bundle=null;features.replaceChildren();feedback.textContent='';
      get('ntChannel').innerHTML='<option value="">平台直开</option>'+channels().filter(c=>c.active&&c.industry===industryValue()).map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+' · 授权代开</option>').join('');
      updateSummary();
    }
    account.oninput=()=>{feedback.textContent='';updateSummary();};
    radios.forEach(r=>r.onchange=resetIndustry);resetIndustry();
    if(editing){
      const source=get('ntChannel');
      source.replaceChildren(new Option(channels().find(c=>c.id===pending.dataset.channel)?.name||'平台直开',pending.dataset.channel||''));
      source.disabled=true;
    }
    function showStep(n){
      step=n;account.hidden=n!==1;features.hidden=n!==2;back.hidden=n!==2;
      form.dataset.step=n;heading.querySelectorAll('b').forEach((item,i)=>item.setAttribute('aria-current',i+1===n?'step':'false'));
      next.textContent=n===1?'下一步：配置功能':(editing?'保存修改':'确认开通');feedback.textContent='';
      form.querySelector('.mb').scrollTop=0;form.querySelector('.nt-main').scrollTop=0;updateSummary();
    }
    showStep(1);radios.find(r=>r.checked)?.focus();
    if(!industryValue())radios[0].focus();
    back.onclick=()=>{showStep(1);radios.find(r=>r.checked)?.focus();};
    const cancel=footer.querySelector('[data-mc]');
    cancel.onclick=()=>{closeModal();opener?.focus();};
    form.onkeydown=e=>{
      if(!form.classList.contains('nt-wizard'))return;
      if(e.key==='Escape'){e.preventDefault();cancel.click();return;}
      if(e.key!=='Tab')return;
      const controls=[...form.querySelectorAll('button, input, select, summary')].filter(el=>el.offsetWidth&&!el.disabled);
      if(e.shiftKey&&e.target===controls[0]){e.preventDefault();controls.at(-1)?.focus();}
      else if(!e.shiftKey&&e.target===controls.at(-1)){e.preventDefault();controls[0]?.focus();}
    };
    function showFeatures(){
      bundle=pack(industryValue());
      const available=products.filter(c=>c.id!=='sales');
      const row=c=>{
        const recommended=bundle.ids.includes(c.id),hint=(deps[c.id]||[]).map(d=>product(d).name).join('、');
        return '<label class="nt-option" data-family="'+esc(c.family)+'"><input type="checkbox" data-opening-cap="'+c.id+'" '+((editing?originalCaps.includes(c.id):recommended)?'checked':'')+'><span><b>'+esc(c.name)+'</b>'+(recommended?' <em class="nt-recommended">行业推荐</em>':'')+'<small>'+esc(c.id==='brief'?'生成经营简报，需开通经营数据服务并绑定授权数据源。':hint?'需要'+hint:c.scope)+'</small></span></label>';
      };
      const families=capabilityGroups;
      features.innerHTML='<div class="nt-feature-head"><div><h3>商家功能</h3><p>'+esc(industryValue())+'行业包 · v'+bundle.version+'</p></div><label>功能分类<select id="ntFilter"><option value="">全部分类</option>'+families.map(f=>'<option>'+esc(f)+'</option>').join('')+'</select></label></div>'+
        modulePanels(available,row,editing?originalCaps:bundle.ids);
      get('ntFilter').onchange=()=>{
        const family=get('ntFilter').value;
        for(const panel of features.querySelectorAll('.nt-options')){
          panel.hidden=Boolean(family&&family!==panel.dataset.family);
          if(family&&!panel.hidden)panel.open=true;
        }
      };
      features.onchange=()=>{feedback.textContent='';updateSummary();};
    }
    function advance(){
      if(step===1){
        for(const [id,message] of [['ntName','请填写公司名'],['ntAdmin','请填写管理员姓名']]){
          if((!editing||id!=='ntAdmin')&&!get(id).value.trim()){feedback.textContent=message;get(id).focus();return;}
        }
        if(!industryValue()){feedback.textContent='请选择所属行业';radios[0].focus();return;}
        if(!editing&&(!get('ntExpiry').value||get('ntExpiry').value<new Date().toLocaleDateString('sv-SE'))){feedback.textContent='请选择有效的到期时间';get('ntExpiry').focus();return;}
        if(!bundle)showFeatures();
        showStep(2);get('ntFilter').focus();return;
      }
      if(!editing&&bundle.version!==pack(industryValue()).version){showFeatures();feedback.textContent='行业包已更新，请重新核对功能后开通。';return;}
      const selected=selectedCaps();
      if(!editing&&!selected.length){feedback.textContent='请至少选择一项开通功能';return;}
      for(const id of selected){
        const missing=(deps[id]||[]).find(dep=>!selected.includes(dep));
        if(missing){
          feedback.textContent=product(id).name+'需要先勾选'+product(missing).name;
          const fix=document.createElement('button');fix.className='btn sm';fix.textContent='补全所需功能';
          fix.onclick=()=>{
            const required=new Set(selected);
            for(const cap of required)for(const dep of deps[cap]||[])required.add(dep);
            for(const box of features.querySelectorAll('[data-opening-cap]'))box.checked=required.has(box.dataset.openingCap);
            feedback.textContent='依赖已补全，请核对后确认。';updateSummary();next.focus();
          };
          feedback.append(' ',fix);return;
        }
      }
      const channel=get('ntChannel').value;
      if(!editing&&channel&&!channels().some(c=>c.id===channel&&c.active&&c.industry===industryValue())){showStep(1);resetIndustry();feedback.textContent='渠道授权已变更，请重新选择开户来源';return;}
      const companies=JSON.parse(localStorage.getItem(companyKey)||'[]');
      if(!editing&&companies.some(c=>c.id===id)){feedback.textContent='该商家已开通，请刷新后查看档案';return;}
      const cells=[get('ntName').value.trim(),get('ntPkg').value,'已开通',editing?pending.cells[3].textContent.trim():'1',get('ntPhone').value.trim()||'—',get('ntExpiry').value||(editing?pending.cells[5].textContent.trim():'—')];
      const company={id,industry:industryValue(),channel,cells,admin:get('ntAdmin').value.trim()};
      if(editing&&(JSON.stringify(stored())!==JSON.stringify(original)||subscription(id).version!==subscriptionAtOpen.version||grant.read(id).version!==projectAtOpen.version)){feedback.textContent='商家配置已更新，请刷新后重新编辑';return;}
      const keys=[grant.prefix+id,key+'subscription.'+id,key+'changes',companyKey];
      const before=keys.map(k=>localStorage.getItem(k));
      try {
        const project=grant.read(id);
        grant.save(id,project.version,Object.fromEntries(grant.catalog.map(([cap])=>[cap,selected.includes(cap)])),true);
        save('subscription.'+id,{ids:selected.filter(cap=>!isProject(cap)),version:subscription(id).version+1,packVersion:editing?subscriptionAtOpen.packVersion:bundle.version});
        event(editing?'商家编辑':'商家开户',id,(editing?'保存资料与功能':'开通 '+industryValue()+' v'+bundle.version)+' · '+(selected.map(cap=>product(cap).name).join('、')||'暂无功能'));
        localStorage.setItem(companyKey,JSON.stringify([...companies.filter(c=>c.id!==id),company]));
      } catch(error){
        keys.forEach((k,i)=>{if(localStorage.getItem(k)!==before[i]){if(before[i]===null)localStorage.removeItem(k);else localStorage.setItem(k,before[i]);}});
        feedback.textContent='保存失败，请重试。';return;
      }
      window.projectOpening.showCompany(company,pending);
      refresh();record(id);toast(editing?'商家账号已更新':'商家账号及所选功能已开通','ok');
    }
  }
  function editChannel(id){
    const list=channels(), channel=list.find(c=>c.id===id);
    if(channel){
      modal((channel.active?'暂停':'恢复')+'渠道代开','<p>'+esc(channel.name)+' · '+esc(channel.industry)+'</p><p class="ops-sub">变更仅作用于后续开户，已开商家保留各自订阅。</p>','确认',()=>{
        const latest=channels();latest.find(c=>c.id===id).active=!channel.active;save('channels',latest);event('渠道授权','',(channel.active?'暂停':'恢复')+channel.name);closeModal();refresh();
      });return;
    }
    modal('授权渠道','<label class="field">渠道名称<input id="opChannelName" class="inp" maxlength="64"></label><label class="field">允许代开行业<select id="opChannelIndustry">'+groups.map(g=>'<option>'+g+'</option>').join('')+'</select></label>','保存授权',()=>{
      const name=document.querySelector('#opChannelName').value.trim(), industry=document.querySelector('#opChannelIndustry').value, latest=channels();
      if(!name||latest.some(c=>c.name===name&&c.industry===industry)){toast('请填写同一行业内唯一的渠道名称','warn');return;}
      latest.push({id:crypto.randomUUID(),name,industry,active:true});save('channels',latest);event('渠道授权','','授权'+name+'代开'+industry+'商家');closeModal();refresh();
    });
  }
  function industries(){
    return lead('行业包与 SOP','选择行业维护发布包，再由运营应用到指定商家。')+'<div class="ops-pack-grid">'+groups.map((g,i)=>{
      const b=pack(g);
      return '<article class="card pad ops-pack" style="--stripe:var(--sector'+i+')"><div class="ops-heading"><h3>'+g+'</h3>'+badge('v'+b.version,'brd')+'</div><dl><dt>组织模板</dt><dd>'+esc(b.org)+'</dd><dt>标准 SOP</dt><dd>'+esc(b.sop)+'</dd><dt>可开通能力</dt><dd>'+b.ids.map(id=>'<span class="ops-pill">'+product(id).name+'</span>').join('')+'</dd></dl>'+btn('配置并发布','pack',g)+'</article>';
    }).join('')+'</div>';
  }
  function catalog(){
    const visible=products.filter(c=>catalogGroup==='全部'||c.family===catalogGroup);
    const filter='<label class="ops-select">能力分类<select data-opchange="family">'+['全部',...capabilityGroups].map(f=>'<option '+(f===catalogGroup?'selected':'')+'>'+f+'</option>').join('')+'</select></label>';
    const entries=visible.map(c=>'<tr><td><b>'+c.name+'</b><small>'+c.id+'</small></td><td>'+c.family+'</td><td>'+((deps[c.id]||[]).map(id=>product(id).name).join('、')||'可单独开通')+'</td><td>'+(c.id==='sales'?badge('后续规划'):status(tenant,c.id))+'</td><td>'+btn('查看','cap',c.id)+'</td></tr>').join('');
    return lead('功能目录','按商家核对能力、依赖和开通状态。')+'<div class="card pad"><div class="ops-tools">'+tenantSelect(tenant)+filter+btn('应用行业包','apply',tenant)+btn('单项开通','bundle',tenant,'pri')+'</div>'+layoutList(['能力','模块','最小依赖','商家状态',''],entries)+'</div>';
  }
  let agentTab='templates';
  const projectAgentId='proj.follow';
  const companyAgentConfig=id=>read('agent.scenes.'+id,{revision:0,flags:{},templateVersion:null,rules:{}});
  const sceneMissing=(id,required)=>required.filter(cap=>!enabled(id,cap)).map(cap=>product(cap).name);
  const sceneEnabled=(flags,scene,id)=>flags[scene[0]]??(scene[0]==='meeting-dispatch'&&flags['project-write']===false&&flags['minutes-supervision']!==true?false:undefined)??(!scene[3]&&!sceneMissing(id,scene[2]).length);
  const enterpriseRules=[
    ['lead','主办与协办规则'],['reviewer','复核人规则'],['notice','临期提醒规则'],['escalation','逾期升级规则']
  ];
  function agentPage(){
    const tabs='<nav class="ops-agent-tabs" aria-label="Agent 配置范围">'+
      [['templates','Agent 模板'],['enterprise','企业配置']].map(([id,label])=>
        '<button type="button" class="btn '+(agentTab===id?'pri':'gho')+'" data-ops="agent-tab" data-value="'+id+'" aria-pressed="'+(agentTab===id)+'">'+label+'</button>').join('')+'</nav>';
    if(agentTab==='enterprise')return lead('Agent 运营','')+tabs+enterpriseAgentPage();
    const entries=agents.map(([name,,id,version])=>{
      const configuration=agentConfiguration(id);
      const active=configuration.releases[0];
      const adopted=id===projectAgentId?rows().filter(row=>companyAgentConfig(row.dataset.tenantId).templateVersion).length:null;
      return '<tr><td><b>'+name+'</b><small>技术 v'+version+'</small></td><td>v'+active.version+'</td><td>'+
        (configuration.draft?badge('有未发布草稿','warn'):'—')+'</td><td>'+esc(adopted??'—')+'</td><td>'+
        btn('维护模板','agent-maintain',id)+'</td></tr>';
    }).join('');
    return lead('Agent 运营','')+tabs+'<div class="card pad">'+layoutList(['Agent','已发布配置','草稿','采用企业数','操作'],entries)+'</div>';
  }
  function enterpriseAgentPage(){
    const config=companyAgentConfig(tenant);
    const version=agentConfiguration(projectAgentId).releases[0].version;
    const rowsHtml=projectScenes.map(scene=>{
      const [,,required,planned]=scene;
      const unavailable=sceneMissing(tenant,required);
      const selected=sceneEnabled(config.flags,scene,tenant);
      return '<tr><td><b>'+scene[1]+'</b></td><td>'+required.map(id=>product(id).name).join('、')+'</td><td>'+
        (unavailable.length?badge('缺少 '+unavailable.join('、'),'warn'):badge(selected?'已启用':'未启用',selected?'ok':'mut'))+'</td><td>'+
        (scene[0]==='meeting-dispatch'?'项目选填 · 督办按权益启用':planned?'项目侧独立催办待接入':'原型配置')+'</td></tr>';
    }).join('');
    const versionLabel=config.templateVersion?'项目管理 Agent v'+config.templateVersion:'尚未采用模板';
    const rules=config.rules||{};
    return '<div class="card pad ops-agent-enterprise"><div class="ops-tools">'+tenantSelect(tenant)+btn('查看开通项','navigate','catalog')+'</div>'+
      '<div class="ops-heading"><div><h3>'+esc(tenantName(tenant))+'</h3><p class="ops-sub">'+esc(versionLabel)+
      (config.templateVersion!==version?' · 平台可用 v'+version:'')+'</p></div>'+btn('配置企业场景','agent-scenes',tenant,'pri')+'</div>'+
      layoutList(['场景','需开通能力','状态','执行范围'],rowsHtml)+
      '<h3 class="ops-agent-rule-title">企业规则</h3><dl class="ops-agent-rules">'+enterpriseRules.map(([key,label])=>
        '<div><dt>'+label+'</dt><dd>'+esc(rules[key]||'采用模板默认规则')+'</dd></div>').join('')+'</dl></div>';
  }
  function connectionPage(){
    return lead('数据与开放接口','运营核对商家接入资格，企业总部在工作台绑定数据源和数据范围。')+'<div class="card pad"><div class="ops-tools">'+tenantSelect(tenant)+'</div>'+layoutList(['连接对象','接入方式','对象范围','所需能力',''],connectors.map(([name,method,scope,policy,cap],i)=>'<tr><td><b>'+name+'</b></td><td>'+method+'</td><td>'+scope+'</td><td>'+status(tenant,cap)+'</td><td>'+btn('接入详情','connection',i)+'</td></tr>').join(''))+'</div>';
  }
  function changes(){
    return [...read('changes',[]),...rows().flatMap(r=>grant.read(r.dataset.tenantId).history.map(h=>({at:h.at,tenant:r.dataset.tenantId,type:'项目配置',summary:h.changes.join('、')})))].sort((a,b)=>b.at.localeCompare(a.at));
  }
  function audit(){
    const match=c=>auditTenant==='*'||c.tenant===auditTenant;
    const list=calls().filter(c=>match(c)&&(!failedOnly||c.status==='失败'));
    const data=auditType==='runs'?layoutList(['调用编号','商家','能力 / 版本','时间','状态',''],list.map(c=>'<tr><td>'+esc(c.id)+'</td><td>'+esc(tenantName(c.tenant))+'</td><td>'+esc(c.agent)+' · v'+esc(c.version)+'</td><td>'+date(c.at)+'</td><td>'+badge(c.status,c.status==='失败'?'dng':'ok')+'</td><td>'+btn('诊断','diagnose',c.id)+'</td></tr>').join('')||'<tr><td colspan="6">当前条件下没有调用记录</td></tr>'):
      layoutList(['时间','变更类型','商家 / 平台','变更内容'],changes().filter(match).map(c=>'<tr><td>'+date(c.at)+'</td><td>'+esc(c.type)+'</td><td>'+esc(c.tenant?tenantName(c.tenant):'平台')+'</td><td>'+esc(c.summary)+'</td></tr>').join('')||'<tr><td colspan="4">暂无配置变更</td></tr>');
    return lead('调用与审计','按调用编号排障，按商家追溯配置变更。')+'<div class="card pad"><div class="ops-tools">'+btn('调用记录','audit-type','runs',auditType==='runs'?'pri':'')+btn('配置变更','audit-type','changes',auditType==='changes'?'pri':'')+tenantSelect(auditTenant,true)+(auditType==='runs'?'<input type="search" class="inp ops-query" data-query aria-label="搜索调用编号" placeholder="搜索调用编号" value="'+esc(query)+'"><label><input type="checkbox" data-opchange="fail" '+(failedOnly?'checked':'')+'> 仅失败</label>':'')+'</div>'+data+'</div>';
  }
  function agentConfiguration(id){
    const agent=agents.find(row=>row[2]===id);
    const steps=id==='proj.follow'?['读取授权会议纪要','提取行动项并匹配项目任务','人工确认负责人、协办人和期限','项目服务校验后建单或关联任务']:
      ['读取授权输入','生成带依据的结果草稿','核对后提交'];
    const initial={version:1,prompt:promptSeeds[id],trigger:agent[4],steps,confirmation:agent[6]};
    return read('agent.config.'+id,{revision:0,draft:null,releases:[initial]});
  }
  function configureAgentScenes(id, pending=null){
    const part='agent.scenes.'+id, previous=companyAgentConfig(id);
    const releases=agentConfiguration(projectAgentId).releases;
    const current= pending||previous;
    const fields=projectScenes.map(scene=>{
      const [key,name,required,planned]=scene;
      const unavailable=sceneMissing(id,required), checked=sceneEnabled(current.flags,scene,id);
      return '<label class="pg-option"><input type="checkbox" data-agent-scene="'+key+'" '+(checked?'checked ':'')+
        (!checked&&unavailable.length?'disabled':'')+'><span><b>'+name+'</b><small>'+
        esc(unavailable.length?'缺少 '+unavailable.join('、'):'已具备开通条件')+
        (planned?' · 督办执行待接入':'')+'</small></span></label>';
    }).join('');
    const versions=releases.map(release=>'<option value="'+release.version+'" '+(release.version===(current.templateVersion??releases[0].version)?'selected':'')+
      '>项目管理 Agent v'+release.version+'</option>').join('');
    const rules=enterpriseRules.map(([key,label])=>'<label class="field">'+label+
      '<input class="inp" maxlength="180" data-enterprise-rule="'+key+'" placeholder="采用模板默认规则" value="'+esc(current.rules?.[key]||'')+'"></label>').join('');
    const root=()=>document.querySelector('#modal');
    const feedback=message=>{root().querySelector('[data-feedback]').textContent=message;};
    modal('企业配置 · '+esc(tenantName(id)),'<label class="field">采用模板版本<select id="enterpriseAgentVersion" class="inp">'+versions+'</select></label>'+
      fields+'<h3 class="ops-agent-rule-title">企业规则</h3>'+rules+
      '<p class="ops-sub">企业规则将随本商家配置保存，执行服务接入后按结构化规则运行。</p><p data-feedback role="status"></p>','预览变更',()=>{
      if(!isActive(id)||companyAgentConfig(id).revision!==previous.revision){feedback('账号或配置已更新，请重新打开。');return;}
      const flags=Object.fromEntries([...root().querySelectorAll('[data-agent-scene]')].map(input=>[input.dataset.agentScene,input.checked]));
      const blocked=projectScenes.find(([key,,required])=>flags[key]&&sceneMissing(id,required).length);
      if(blocked){feedback(blocked[1]+'缺少 '+sceneMissing(id,blocked[2]).join('、'));return;}
      const templateVersion=Number(root().querySelector('#enterpriseAgentVersion').value);
      const nextRules=Object.fromEntries([...root().querySelectorAll('[data-enterprise-rule]')].map(input=>[input.dataset.enterpriseRule,input.value.trim()]));
      const next={revision:previous.revision+1,flags,templateVersion,rules:nextRules};
      const updates=projectScenes.filter(scene=>flags[scene[0]]!==sceneEnabled(previous.flags,scene,id)).map(([key,name])=>(flags[key]?'启用 ':'停用 ')+name);
      if(templateVersion!==previous.templateVersion)updates.unshift((previous.templateVersion?'更换模板版本至 v':'采用模板 v')+templateVersion);
      const ruleChanges=enterpriseRules.filter(([key])=>nextRules[key]!==String(previous.rules?.[key]||''));
      if(!updates.length&&!ruleChanges.length){feedback('当前配置没有改动。');return;}
      const before=releases.find(release=>release.version===previous.templateVersion);
      const after=releases.find(release=>release.version===templateVersion);
      const versionDiff=before&&after&&before!==after?'<p class="ops-sub">模板差异 · '+[
        before.trigger===after.trigger?'':'触发条件',
        before.prompt===after.prompt?'':'系统提示词',
        JSON.stringify([before.steps,before.stepPoints])===JSON.stringify([after.steps,after.stepPoints])?'':'执行流程',
        before.confirmation===after.confirmation?'':'人工确认与权限'
      ].filter(Boolean).join('、')+'</p>':'';
      const ruleDiff=ruleChanges.map(([key,label])=>'<li><b>'+label+'</b><div>'+esc(previous.rules?.[key]||'跟随模板')+' → '+esc(nextRules[key]||'跟随模板')+'</div></li>').join('');
      modal('确认企业配置 · '+esc(tenantName(id)),'<ul class="ops-agent-diff">'+updates.map(line=>'<li>'+esc(line)+'</li>').join('')+ruleDiff+
        '</ul>'+versionDiff+'<p data-feedback role="status"></p>','确认保存',()=>{
        if(!isActive(id)||companyAgentConfig(id).revision!==previous.revision){feedback('账号或配置已更新，请重新打开。');return;}
        if(projectScenes.some(([key,,required])=>flags[key]&&sceneMissing(id,required).length)){feedback('开通项已变化，请返回修改。');return;}
        save(part,next);event('Agent 场景配置',id,[...updates,...ruleChanges.map(([,label])=>'更新'+label)].join('、'));
        closeModal();refresh();toast('企业配置已保存','ok');
      },true);
      const back=root().querySelector('[data-mc]');back.textContent='返回修改';back.onclick=()=>configureAgentScenes(id,next);
    },true);
  }
  function maintainAgent(id){
    const [name]=agents.find(row=>row[2]===id);
    const part='agent.config.'+id;
    const previous=agentConfiguration(id), active=previous.releases[0];
    const draft=previous.draft||active;
    const modalRoot=()=>document.querySelector('#modal');
    const field=(label,markup)=>'<label class="field"><span>'+label+'</span>'+markup+'</label>';
    const input=(key,value)=>'<input class="inp" id="'+key+'" maxlength="300" value="'+esc(value)+'">';
    const textarea=(key,value,rows)=>'<textarea class="inp" id="'+key+'" rows="'+rows+'" maxlength="12000">'+esc(value)+'</textarea>';
    const versions=previous.releases.map(release=>'<option value="'+release.version+'">v'+release.version+(release===active?' · 当前发布':'')+'</option>').join('');
    const stepRow=(text='',point='system')=>'<tr data-agent-step><td><input class="inp" data-step-text aria-label="执行动作" value="'+esc(text)+'"></td>'+
      '<td><select class="inp" data-step-point aria-label="处理方式"><option value="system">系统执行</option><option value="human" '+(point==='human'?'selected':'')+'>人工确认</option></select></td>'+
      '<td><button type="button" class="btn sm gho" data-move-step="up" aria-label="上移步骤">上移</button> <button type="button" class="btn sm gho" data-remove-step aria-label="删除步骤">删除</button></td></tr>';
    const points=version=>version.stepPoints||version.steps.map(step=>step.startsWith('人工确认')?'human':'system');
    const stepRows=version=>version.steps.map((step,index)=>stepRow(step,points(version)[index])).join('');
    const contents='<p class="ops-sub">当前发布 v'+active.version+(previous.draft?' · 有已保存草稿':'')+'。提示词和流程在原型中按同一版本保存。</p>'+
      field('触发条件',input('agentTrigger',draft.trigger))+
      field('系统提示词',textarea('agentPrompt',draft.prompt,6))+
       '<section aria-label="执行流程"><h3 class="ops-agent-rule-title">执行流程</h3><div id="agentSteps">'+layoutList(['执行动作','处理方式','排序与操作'],stepRows(draft))+'</div>'+
      '<button type="button" class="btn sm" id="agentAddStep">添加步骤</button></section>'+
      field('人工确认与权限',textarea('agentConfirmation',draft.confirmation,2))+
      '<div class="ops-tools"><label class="ops-select">历史版本<select id="agentHistory">'+versions+'</select></label>'+
      '<button type="button" class="btn sm" id="agentLoadHistory">载入编辑区</button>'+
      '<button type="button" class="btn sm" id="agentPublish" '+(previous.draft?'':'disabled')+'>发布已保存草稿</button></div><p data-feedback role="status"></p>';
    modal(name+' · 提示词与流程',contents,'保存草稿',()=>{
      const next=readForm();
      if(!next.prompt||!next.trigger||!next.steps.length||!next.confirmation){feedback('请填齐提示词、触发条件、流程步骤和人工确认要求。');return;}
      if(agentConfiguration(id).revision!==previous.revision){feedback('配置已有更新，请重新打开。');return;}
      save(part,{...previous,revision:previous.revision+1,draft:next});
      event('Agent 草稿保存','',name+' · 基于 v'+active.version);
      maintainAgent(id);feedback('草稿已保存，可发布新版本。');
    },true);
    function feedback(message){modalRoot().querySelector('[data-feedback]').textContent=message;}
    function readForm(){
      const value=key=>modalRoot().querySelector('#'+key).value.trim();
      const steps=[...modalRoot().querySelectorAll('[data-agent-step]')].map(row=>({
        action:row.querySelector('[data-step-text]').value.trim(),point:row.querySelector('[data-step-point]').value
      })).filter(step=>step.action);
      return {trigger:value('agentTrigger'),prompt:value('agentPrompt'),steps:steps.map(step=>step.action),
        stepPoints:steps.map(step=>step.point),confirmation:value('agentConfirmation')};
    }
    const stepBody=modalRoot().querySelector('#agentSteps tbody');
    modalRoot().querySelector('#agentAddStep').onclick=()=>{
      stepBody.insertAdjacentHTML('beforeend',stepRow());stepBody.lastElementChild.querySelector('input').focus();
    };
    stepBody.onclick=event=>{
      const row=event.target.closest('[data-agent-step]');
      if(!row)return;
      if(event.target.matches('[data-remove-step]'))row.remove();
      if(event.target.matches('[data-move-step]'))row.previousElementSibling?.before(row);
    };
    modalRoot().querySelector('#agentLoadHistory').onclick=()=>{
      const version=Number(modalRoot().querySelector('#agentHistory').value);
      const release=previous.releases.find(row=>row.version===version);
      for(const [field,value] of Object.entries({agentTrigger:release.trigger,agentPrompt:release.prompt,agentConfirmation:release.confirmation})){
        modalRoot().querySelector('#'+field).value=value;
      }
      stepBody.innerHTML=stepRows(release);
      feedback('已载入 v'+version+'，保存草稿后可重新发布。');
    };
    modalRoot().querySelector('#agentPublish').onclick=()=>{
      const saved=previous.draft;
      if(JSON.stringify(readForm())!==JSON.stringify({trigger:saved.trigger,prompt:saved.prompt,steps:saved.steps,stepPoints:points(saved),confirmation:saved.confirmation})){feedback('编辑区有未保存的改动，请先保存草稿。');return;}
      const nextVersion=active.version+1;
      modal('发布 '+name+' v'+nextVersion,'<p>提示词、触发条件、执行流程和人工确认要求将一起记录为 v'+nextVersion+'。</p><p data-feedback role="status"></p>','确认发布',()=>{
        if(agentConfiguration(id).revision!==previous.revision){feedback('配置已有更新，请重新打开。');return;}
        const release={...previous.draft,version:nextVersion,at:new Date().toISOString()};
        save(part,{revision:previous.revision+1,draft:null,releases:[release,...previous.releases]});
        event('Agent 配置发布','',name+' · v'+nextVersion);
        closeModal();refresh();toast('配置版本 v'+nextVersion+' 已发布到原型','ok');
      });
    };
  }
  function showAgent(id){
    const agent=agents.find(a=>a[2]===id);
    const [name,cap,,version,,tools]=agent;
    const active=agentConfiguration(id).releases[0];
    modal(name,'<dl class="ops-dl"><dt>技术维护</dt><dd>'+own+' · v'+version+'</dd><dt>商家与开通条件</dt><dd>'+esc(tenantName(tenant))+' · '+product(cap).name+'</dd><dt>触发与工具</dt><dd>' +esc(active.trigger)+' · '+tools+'</dd><dt>业务端授权</dt><dd>'+esc(active.confirmation)+'</dd></dl><p class="ops-sub">本地校验只检查商家开通条件，正式调用还需核验使用者身份与数据范围。</p>','校验开通条件',()=>{
      const ok=enabled(tenant,cap);
      const entry={id:'CHECK-'+crypto.randomUUID().slice(0,8),tenant,agent:id,version,at:new Date().toISOString(),status:ok?'通过':'失败',code:ok?'GRANT_OK':'GRANT_DENIED',detail:ok?'商家能力已开通。正式调用需在业务端继续验权。':'请检查商家账号状态以及能力开通项。'};
      save('checks',[entry,...read('checks',[])]);closeModal();auditType='runs';auditTenant=tenant;failedOnly=false;query='';go('audit');diagnose(entry.id);
    },true);
  }
  function diagnose(id){
    const c=calls().find(x=>x.id===id);
    readOnly('调用诊断','<dl class="ops-dl"><dt>编号</dt><dd>'+esc(c.id)+'</dd><dt>记录来源</dt><dd>'+(c.id.startsWith('DEMO')?'演示调用样例':'本地开通条件校验')+'</dd><dt>商家 · 能力</dt><dd>'+esc(tenantName(c.tenant))+' · '+esc(c.agent)+' v'+esc(c.version)+'</dd><dt>结果 · 代码</dt><dd>'+esc(c.status)+' · '+esc(c.code)+'</dd><dt>处理说明</dt><dd>'+esc(c.detail)+'</dd></dl>');
  }
  function record(id){
    tenant=id;const row=getRow(id);
    const industry=currentIndustry(id), version=subscription(id).packVersion;
    const effective=version && (version===pack(industry).version?pack(industry):read('pack.'+industry+'.v'+version,null));
    readOnly('商家档案','<dl class="ops-dl"><dt>商家</dt><dd>'+esc(tenantName(id))+'</dd><dt>行业与组织模板</dt><dd>'+esc(currentIndustry(id))+' · '+esc(pack(currentIndustry(id)).org)+'</dd><dt>开户来源</dt><dd>'+esc(channels().find(c=>c.id===row.dataset.channel)?.name||'平台直开')+'</dd><dt>服务套餐</dt><dd>'+esc(row.cells[1].querySelector('.bdg')?.textContent||row.cells[1].firstChild.textContent.trim())+'</dd><dt>服务到期</dt><dd>'+esc(row.cells[5].textContent.trim())+'</dd><dt>账号状态</dt><dd>'+esc(row.cells[2].textContent.trim())+'</dd><dt>已采用行业版本</dt><dd>'+ (subscription(id).packVersion?'v'+subscription(id).packVersion:'尚未应用')+(effective?' · '+esc(effective.sop):'')+'</dd><dt>已生效能力</dt><dd>'+ (products.filter(c=>enabled(id,c.id)).map(c=>c.name).join('、')||'暂无')+'</dd></dl><div class="ops-tools">'+btn('查看功能目录','navigate','catalog')+btn('查看 Agent','navigate','agents')+'</div>');
  }
  function render(v){
    current=v;
    const pages={overview,channels:channelPage,industries,catalog,agents:agentPage,connections:connectionPage,audit};
    if(pages[v])document.querySelector('[data-p="'+v+'"]').innerHTML=pages[v]();
    if(pages[v])for(const table of document.querySelectorAll('[data-p="'+v+'"] .ops-scroll table')){
      const labels=[...table.querySelectorAll('th')].map(th=>th.textContent);
      for(const row of table.tBodies[0].rows)for(const cell of row.cells)cell.dataset.label=labels[cell.cellIndex]||'';
    }
    if(v==='audit'&&auditType==='runs')filterCalls();
    if(v==='tenants')decorateTenants();
  }
  function refresh(){render(current);}
  function decorateTenants(){
    for(const row of rows()){
      if(!row.querySelector('[data-ops="tenant-edit"]'))row.querySelector('.rowact').insertAdjacentHTML('afterbegin',btn('编辑','tenant-edit',row.dataset.tenantId));
      row.querySelector('[data-ops=tenant-edit]').hidden=!isActive(row.dataset.tenantId);
    }
    const [state,pkg,search]=document.querySelector('[data-p="tenants"] .toolbar').querySelectorAll('select,input');
    const filter=()=>{for(const r of rows())r.hidden=(state.selectedIndex>0&&r.cells[2].textContent.trim()!==state.value)||(pkg.selectedIndex>0&&!r.cells[1].textContent.includes(pkg.value))||!r.textContent.includes(search.value.trim());};
    state.onchange=pkg.onchange=search.oninput=filter;filter();
  }
  function filterCalls(){
    const body=document.querySelector('[data-p="audit"] tbody');
    if(!body)return;
    body.querySelector('[data-no-match]')?.remove();
    for(const row of body.rows)row.hidden=!row.cells[0].hasAttribute('colspan') && !row.cells[0].textContent.toLowerCase().includes(query.toLowerCase());
    if([...body.rows].every(row=>row.hidden))body.insertAdjacentHTML('beforeend','<tr data-no-match><td colspan="6">没有匹配的调用编号</td></tr>');
  }
  document.addEventListener('input',e=>{if(e.target.matches('[data-query]')){query=e.target.value.trim();filterCalls();}});
  document.addEventListener('change',e=>{
    const control=e.target.dataset.opchange;if(!control)return;
    if(control==='tenant'){if(current==='audit')auditTenant=e.target.value;else tenant=e.target.value;}
    if(control==='family')catalogGroup=e.target.value;
    if(control==='fail')failedOnly=e.target.checked;
    refresh();
  });
  document.addEventListener('click',e=>{
    const el=e.target.closest('[data-ops]');if(!el)return;
    const {ops,value}=el.dataset;
    if(ops==='navigate'){closeModal();if(value==='failures'){query='';auditTenant='*';auditType='runs';failedOnly=true;go('audit');}else go(value);}
    if(ops==='new'){go('tenants');document.querySelector('[data-p="tenants"] .lead [data-act="new-tenant"]').click();}
    if(ops==='channel-new'||ops==='channel-toggle')editChannel(value);
    if(ops==='tenant-record')record(value);
    if(ops==='tenant-edit'&&isActive(value))openAccount(getRow(value),true);
    if(ops==='project')openGrants(value);
    if(ops==='apply'||ops==='bundle')changeBundle(value,ops==='apply');
    if(ops==='pack')editPack(value);
    if(ops==='agent-tab'){agentTab=value;refresh();}
    if(ops==='agent')showAgent(value);
    if(ops==='agent-maintain')maintainAgent(value);
    if(ops==='agent-scenes')configureAgentScenes(value);
    if(ops==='diagnose')diagnose(value);
    if(ops==='audit-type'){auditType=value;refresh();}
    if(ops==='cap'){
      const c=product(value);
      if(c.id==='sales'){readOnly(c.name,c.scope);return;}
      modal(c.name,'<dl class="ops-dl"><dt>使用范围</dt><dd>'+c.scope+'</dd><dt>当前商家</dt><dd>'+esc(tenantName(tenant))+' · '+status(tenant,c.id)+'</dd></dl>','配置开通',()=>isProject(c.id)?openGrants(tenant):changeBundle(tenant));
    }
    if(ops==='connection'){
      const [name,method,scope,policy,cap]=connectors[Number(value)];
      readOnly(name,'<dl class="ops-dl"><dt>商家与所需能力</dt><dd>'+esc(tenantName(tenant))+' · '+product(cap).name+'</dd><dt>接口与数据对象</dt><dd>'+method+' · '+scope+'</dd><dt>授权与回执</dt><dd>'+policy+'</dd><dt>联调状态</dt><dd>待企业绑定与接口联调</dd></dl>');
    }
  });
  new MutationObserver(()=>{if(current==='tenants')decorateTenants();}).observe(document.querySelector('#tenantTbl tbody'),{childList:true});
  window.addEventListener('storage',refresh);
  window.addEventListener('hashchange',()=>{if(document.querySelector('#login').style.display==='none')go(location.hash.slice(1));});
  for (const table of document.querySelectorAll('.page table')) {
    const viewport=document.createElement('div');
    viewport.className='ops-table-wrap';
    viewport.tabIndex=0;
    viewport.setAttribute('role','region');
    viewport.setAttribute('aria-label',titles[table.closest('.page').dataset.p][0]+'表格');
    table.before(viewport);
    viewport.append(table);
  }
  window.platformOps={render,refresh,openAccount};
})();
