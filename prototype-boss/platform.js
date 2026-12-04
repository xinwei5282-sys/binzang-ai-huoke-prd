// Platform operations reads published capability metadata. Business records stay in the owning system.
(() => {
  const grant = window.projectGrant;
  const pilot = grant.pilot;
  const key = 'yunjiazu.platform.ops.v1.';
  const groups = ['大健康', '殡葬服务', '通用企业服务'];
  const names = {overview:'运营总览', channels:'渠道代开', industries:'行业包与 SOP', catalog:'功能目录', agents:'Agent 运营', connections:'数据与开放接口', audit:'调用与审计'};
  for (const [route,name] of Object.entries(names)) titles[route] = [name,'云家族企业 AI 平台'];
  const own = '企业大脑开放平台';
  const products = [
    ['kb','企业知识库','企业大脑','一企一库，总部授权人员维护上传、采集、分类、冲突审核和版本。'],
    ['industryKnowledge','行业知识引用','企业大脑','引用行业发布版本，企业私有资料按租户隔离。'],
    ['inference','行业模型推理','模型服务','调用已发布的行业模型版本，企业大脑维护评测和版本。'],
    ['leads','线索获客','AI 获客','工作台接收咨询，按商家设置移交授权销售岗位或 CRM。'],
    ['knowledge','企业知识问答','企业大脑','总部授权人员维护知识，成员使用获准内容。'],
    ['poster','营销海报','AI 获客','市场岗位调用企业品牌素材与海报 Skill。'],
    ['video','营销视频','AI 获客','市场岗位依据素材授权生成视频草稿。'],
    ['slides','演示文稿','AI 获客','市场岗位引用获准材料生成 PPT。'],
    ['data','经营数据服务','经营分析','总部绑定指标、组织范围与获准的数据源。'],
    ['brief','经营分析 Agent','经营分析','按企业规则查询经营指标，向有权接收人投递简报。'],
    ...grant.catalog.map(([id,name,hint])=>[id,name,'项目管理',hint]),
    ['api','开放 API / MCP','外部应用','应用绑定租户、调用范围、额度与到期时间。'],
    ['sales','AI 销售','销售服务','列入总体规划，另行排期。']
  ].map(([id,name,family,scope])=>({id,name,family,scope}));
  const product = id => products.find(item=>item.id===id);
  const isProject = id => grant.catalog.some(([key])=>key===id);
  const deps = {knowledge:['kb'],poster:['knowledge'],video:['knowledge'],slides:['knowledge'],brief:['data'],extract:['base'],report:['base'],analysis:['base'],write:['base','extract']};
  const agents = [
    ['项目管理 Agent','write','proj.follow','1.2','人工确认行动项后','项目任务、派工动作','有派工权的项目成员确认，项目系统复核并返回任务号。'],
    ['日报 Agent','report','proj.daily','1.1','员工发起或按企业日历','语言模型、授权工作记录','以本人身份整理，员工确认后主管按所管项目回读。'],
    ['会议 Agent','extract','proj.meeting','1.0','录音就绪后','语音识别、语言模型','录音与转写按材料授权，会议发起与任务派工分别验权。'],
    ['项目经营分析 Agent','analysis','proj.analysis','1.0','主管查看项目分析时','项目指标、风险分析','仅汇总该成员所管项目。'],
    ['经营分析 Agent','brief','biz.brief','1.1','定时简报或按需调用','经营指标、行业模型','按规则授权取数，投递时复核接收人权限。']
  ];
  const connectors=[
    ['商城 / CRM','业务连接器','订单、客户与商机','增量同步，源系统保留写入权','data'],
    ['代理系统','业务连接器','渠道层级、报单','绑定商家与组织，按映射汇总','data'],
    ['项目系统 / OpenProject','业务动作','项目、任务、工时','确认后写入，按请求号回查结果','base'],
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
  function openGrants(id){getRow(id)?.querySelector('[data-project-grants]')?.click();}
  function changeBundle(id,fromPack=false){
    const industry=currentIndustry(id), bundle=pack(industry), old=subscription(id);
    const options=products.filter(c=>!isProject(c.id)&&c.id!=='sales');
    const initial=new Set(fromPack?[...old.ids,...bundle.ids]:old.ids);
    const fields=options.map(c=>'<label class="pg-option"><input type="checkbox" data-cap="'+c.id+'" '+(initial.has(c.id)?'checked':'')+'><span><b>'+c.name+'</b><small>'+c.scope+'</small></span></label>').join('');
    modal('配置商家能力', '<p class="ops-sub">'+esc(tenantName(id))+' · '+esc(industry)+' · '+(fromPack?'应用行业包 v'+bundle.version:'单项开通')+'</p>'+fields+'<p data-feedback role="status"></p>','保存配置',()=>{
      if(!isActive(id)){toast('商家账号当前不可用','warn');return;}
      if(old.version!==subscription(id).version){toast('配置已变更，请重新打开','warn');return;}
      const selected=[...document.querySelectorAll('#modal [data-cap]:checked')].map(e=>e.dataset.cap);
      for(const cap of selected){
        const missing=(deps[cap]||[]).find(d=>!selected.includes(d));
        if(missing){document.querySelector('[data-feedback]').textContent=product(cap).name+'需要先开通'+product(missing).name;return;}
      }
      const changes=options.filter(c=>old.ids.includes(c.id)!==selected.includes(c.id)).map(c=>(selected.includes(c.id)?'开通':'关闭')+c.name);
      const packVersion=fromPack?bundle.version:old.packVersion;
      if(changes.length||packVersion!==old.packVersion){
        save('subscription.'+id,{ids:selected,version:old.version+1,packVersion});
        event('能力开通',id,[...changes,...(fromPack?['采用'+industry+'包 v'+packVersion]:[])].join('、'));
      }
      closeModal();refresh();toast('商家配置已保存','ok');
    },true);
    if(!isActive(id))document.querySelector('#modal [data-mo]').disabled=true;
  }
  function editPack(industry){
    const currentPack=pack(industry);
    const inputs=products.filter(c=>!isProject(c.id)&&c.id!=='sales').map(c=>'<label class="pg-option"><input data-pick="'+c.id+'" type="checkbox" '+(currentPack.ids.includes(c.id)?'checked':'')+'>'+c.name+'</label>').join('');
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
  function openingSource(){
    const next=document.querySelector('#ntNext'), box=document.createElement('div');
    box.className='field';box.innerHTML='<label for="ntChannel">开户来源</label><select id="ntChannel" class="inp"></select>';
    next.closest('.field').before(box);
    function choices(){
      const industry=document.querySelector('#ntIndustry').value;
      box.querySelector('select').innerHTML='<option value="">平台直开</option>'+channels().filter(c=>c.active&&c.industry===industry).map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+' · 授权代开</option>').join('');
    }
    choices();document.querySelector('#ntIndustry').addEventListener('change',choices);
  }
  function acceptSource(row){
    const id=document.querySelector('#ntChannel').value;
    if(id&&!channels().some(c=>c.id===id&&c.active&&c.industry===document.querySelector('#ntIndustry').value)){toast('渠道授权已变更，请重新选择开户来源','warn');return false;}
    row.dataset.channel=id;
    return true;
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
    const filter='<label class="ops-select">能力分类<select data-opchange="family">'+['全部',...new Set(products.map(c=>c.family))].map(f=>'<option '+(f===catalogGroup?'selected':'')+'>'+f+'</option>').join('')+'</select></label>';
    const entries=visible.map(c=>'<tr><td><b>'+c.name+'</b><small>'+c.id+'</small></td><td>'+c.family+'</td><td>'+((deps[c.id]||[]).map(id=>product(id).name).join('、')||'可单独开通')+'</td><td>'+(c.id==='sales'?badge('后续规划'):status(tenant,c.id))+'</td><td>'+btn('查看','cap',c.id)+'</td></tr>').join('');
    return lead('功能目录','按商家核对能力、依赖和开通状态。')+'<div class="card pad"><div class="ops-tools">'+tenantSelect(tenant)+filter+btn('应用行业包','apply',tenant)+btn('单项开通','bundle',tenant,'pri')+'</div>'+layoutList(['能力','模块','最小依赖','商家状态',''],entries)+'</div>';
  }
  function agentPage(){
    return lead('Agent 运营','查看企业大脑已发布的技术版本，按商家核验能力开通与使用条件。')+'<div class="card pad"><div class="ops-tools">'+tenantSelect(tenant)+btn('项目能力开通','project',tenant)+'</div>'+
      layoutList(['Agent / 版本','触发时机','调用能力','当前商家','操作'],agents.map(([name,cap,id,version,trigger,tools])=>'<tr><td><b>'+name+'</b><small>'+id+' · v'+version+'</small></td><td>'+trigger+'</td><td>'+tools+'</td><td>'+status(tenant,cap)+'</td><td>'+btn('运行条件','agent',id)+'</td></tr>').join(''))+'</div>';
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
  function showAgent(id){
    const agent=agents.find(a=>a[2]===id);
    const [name,cap,,version,trigger,tools,scope]=agent;
    modal(name,'<dl class="ops-dl"><dt>技术维护</dt><dd>'+own+' · v'+version+'</dd><dt>商家与开通条件</dt><dd>'+esc(tenantName(tenant))+' · '+product(cap).name+'</dd><dt>触发与工具</dt><dd>'+trigger+' · '+tools+'</dd><dt>业务端授权</dt><dd>'+scope+'</dd></dl><p class="ops-sub">本地校验只检查商家开通条件，正式调用还需核验使用者身份与数据范围。</p>','校验开通条件',()=>{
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
    readOnly('商家档案','<dl class="ops-dl"><dt>商家</dt><dd>'+esc(tenantName(id))+'</dd><dt>行业与组织模板</dt><dd>'+esc(currentIndustry(id))+' · '+esc(pack(currentIndustry(id)).org)+'</dd><dt>开户来源</dt><dd>'+esc(channels().find(c=>c.id===row.dataset.channel)?.name||'平台直开')+'</dd><dt>账号状态</dt><dd>'+esc(row.cells[2].textContent.trim())+'</dd><dt>已采用行业版本</dt><dd>'+ (subscription(id).packVersion?'v'+subscription(id).packVersion:'尚未应用')+(effective?' · '+esc(effective.sop):'')+'</dd><dt>已生效能力</dt><dd>'+ (products.filter(c=>enabled(id,c.id)).map(c=>c.name).join('、')||'暂无')+'</dd></dl><div class="ops-tools">'+btn('查看功能目录','navigate','catalog')+btn('查看 Agent','navigate','agents')+'</div>');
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
      if(!row.querySelector('[data-ops="tenant-record"]'))row.querySelector('.rowact').insertAdjacentHTML('afterbegin',btn('档案','tenant-record',row.dataset.tenantId));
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
    if(ops==='new'){go('tenants');document.querySelector('[data-p="tenants"] .lead [data-act="new-tenant"]').click();document.querySelector('#ntNext').value='industry';}
    if(ops==='channel-new'||ops==='channel-toggle')editChannel(value);
    if(ops==='tenant-record')record(value);
    if(ops==='project')openGrants(value);
    if(ops==='apply'||ops==='bundle')changeBundle(value,ops==='apply');
    if(ops==='pack')editPack(value);
    if(ops==='agent')showAgent(value);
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
  window.platformOps={render,refresh,openingSource,acceptSource,openIndustry(id){tenant=id;go('catalog');changeBundle(id,true);}};
})();
