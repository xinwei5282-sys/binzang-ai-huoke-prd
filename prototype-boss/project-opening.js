(() => {
  const grants = window.projectGrant;
  const table = document.querySelector('#tenantTbl tbody');
  const safe = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const seedIds = ['fushoutang','anran','yonghuai','xiyuan','songhe','guiyuan'];
  [...table.rows].forEach((row,i) => row.dataset.tenantId = seedIds[i]);
  const pilot = document.createElement('tr');
  pilot.dataset.tenantId = grants.pilot;
  pilot.innerHTML = '<td><b class="tt">项目管理试点企业</b><div class="tm">主管 PC / 员工移动端</div></td><td>项目试点</td><td><span class="bdg ok np">已开通</span></td><td>—</td><td>—</td><td>试用中</td><td class="rowact"><button class="btn sm gho dng" data-act="toggle-tenant">停用</button></td>';
  pilot.dataset.industry='通用企业服务';
  const health=pilot.cloneNode(true);
  health.dataset.tenantId='health-demo';health.dataset.industry='大健康';
  health.querySelector('.tt').textContent='和康健康管理';health.querySelector('.tm').textContent='总部 · 行业演示商家';health.cells[1].textContent='行业试用';
  table.prepend(pilot,health);
  function decorate(row) {
    if (!row.dataset.tenantId) row.dataset.tenantId = crypto.randomUUID();
    row.dataset.industry ||= '殡葬服务';
    const id = row.dataset.tenantId;
    const actions = row.querySelector('.rowact');
    if (!actions || actions.querySelector('[data-project-grants]')) return;
    const button = document.createElement('button');
    button.className = 'btn sm gho'; button.dataset.projectGrants = ''; button.textContent = '项目能力';
    button.onclick = () => edit(row);
    actions.prepend(button);
    refreshSummary(row);
    const state = grants.read(id);
    const status = row.cells[2].querySelector('.bdg');
    const toggle = actions.querySelector('[data-act="toggle-tenant"]');
    if (toggle && !state.active) {status.textContent='已停用'; status.className='bdg mut np'; toggle.textContent='启用';}
  }
  function refreshSummary(row) {
    const id=row.dataset.tenantId;
    let summary=row.querySelector('[data-pg-summary]');
    if(!summary){summary=document.createElement('small');summary.dataset.pgSummary='';summary.className='tm';summary.style.display='block';row.cells[1].append(summary);}
    const flags=grants.read(id).flags;
    const count=grants.catalog.filter(([key])=>key!=='base' && flags[key]).length;
    summary.textContent=flags.base ? '手工项目'+(count?' + '+count+' 项 AI':'') : '项目未开通';
  }
  function edit(row, draft) {
    const id=row.dataset.tenantId, name=row.querySelector('.tt').textContent;
    const record=grants.read(id);
    const enabled=record.active && row.cells[2].textContent.trim()==='已开通';
    const history = record.history.slice(0,4).map(h=>'<li>v'+h.version+' · '+new Date(h.at).toLocaleString('zh-CN')+' · '+safe(h.changes.join('、'))+'</li>').join('');
    const demoLinks = id===grants.pilot ? '<p class="pg-links"><a target="_blank" rel="noopener" href="'+appLink('project-agent-pc')+'">主管 PC 工作台 ↗</a><a target="_blank" rel="noopener" href="'+appLink('project-agent-mobile')+'&amp;actor=acct-employee-lin">员工移动端 ↗</a></p>' : '';
    const inputs=grants.catalog.map(([key,label,desc])=>'<label class="pg-option"><input type="checkbox" value="'+key+'" '+((draft || record.flags)[key]?'checked':'')+'><span><b>'+label+'</b><small>'+desc+'</small></span></label>').join('');
    modal(safe(name)+' · 项目能力',(enabled ? '<div class="pg-links"><button type="button" class="btn sm" data-pg-preset="manual">仅手工项目</button><button type="button" class="btn sm" data-pg-preset="assist">手工 + AI 辅助</button></div>' : '') + '<div id="pgOptions">'+inputs+'</div><p id="pgState" class="mini" role="status"></p>'+demoLinks+(history?'<details><summary>变更记录 · v'+record.version+'</summary><ul>'+history+'</ul></details>':''),'预览变更',preview,true);
    const fields=[...document.querySelectorAll('#pgOptions input')], status=document.querySelector('#pgState'), ok=document.querySelector('#modal [data-mo]');
    function sync() {
      for(const field of fields){
        field.disabled = !enabled || (field.value!=='base' && !fields[0].checked) || (field.value==='write' && !fields.find(f=>f.value==='extract').checked);
        if(enabled && field.disabled) field.checked=false;
      }
      const different=fields.some(f=>f.checked!==record.flags[f.value]);
      ok.disabled=!enabled || !different;
      status.textContent=enabled?'当前版本 v'+record.version+' · 关闭手工项目管理会一并关闭附加能力。':'企业账号尚未启用，当前配置不可使用。';
    }
    for (const preset of document.querySelectorAll('[data-pg-preset]')) {
      preset.onclick = () => {
        fields.forEach(field => { field.checked = field.value==='base' || (preset.dataset.pgPreset==='assist' && field.value!=='write'); });
        sync();
      };
    }
    fields.forEach(f=>f.onchange=sync);sync();
    function preview(){
      const flags=Object.fromEntries(fields.map(f=>[f.value,f.checked]));
      const delta=grants.catalog.filter(([k])=>flags[k]!==record.flags[k]).map(([k,n])=>'<li>'+(flags[k]?'开通':'关闭')+' · '+n+'</li>').join('');
      modal('确认项目能力变更','<b>'+safe(name)+'</b><ul>'+delta+'</ul><p>确认后立即生效。商家成员仍受岗位和项目范围限制。</p>','确认生效',()=>{
        try {grants.save(id,record.version,flags,record.active);refreshSummary(row);closeModal();window.platformOps?.refresh();toast('项目能力已生效','ok');}
        catch(error){closeModal();toast(safe(error.message),'warn');}
      });
      document.querySelector('#modal [data-mc]').textContent='返回配置';
      document.querySelector('#modal [data-mc]').onclick=()=>edit(row,flags);
    }
  }
  function appLink(route){const path=location.pathname.includes('/prototype-boss/')?'../prototype/index.html':'../index.html';return path+'?review='+route;}
  [...table.rows].forEach(decorate);
  const newKey='yunjiazu.project.newCompanies.v1';
  const remembered=JSON.parse(localStorage.getItem(newKey)||'[]');
  for (const company of remembered) {
    const original = [...table.rows].find(row => row.dataset.tenantId === company.id);
    if (original) original.remove();
    const row=table.insertRow(0);row.dataset.tenantId=company.id;row.dataset.industry=company.industry||'殡葬服务';row.dataset.channel=company.channel||'';
    for (const value of company.cells) row.insertCell().textContent=value;
    const title=document.createElement('b');title.className='tt';title.textContent=company.cells[0];row.cells[0].replaceChildren(title);
    row.cells[2].innerHTML='<span class="bdg ok np">已开通</span>';
    row.insertCell().className='rowact';row.lastChild.innerHTML='<button class="btn sm gho" data-act="toggle-tenant">停用</button>';decorate(row);
  }
  const total=document.querySelector('[data-p="tenants"] .toolbar .mini');
  function count(){total.textContent='共 '+table.rows.length+' 家 · 已开通 '+[...table.rows].filter(row=>row.cells[2].textContent.trim()==='已开通').length+' 家';}count();
  new MutationObserver(records=>{for(const record of records)for(const row of record.addedNodes)if(row.tagName==='TR'){
    const previous=remembered.findIndex(company=>company.id===row.dataset.tenantId);
    if(previous>=0)remembered.splice(previous,1);
    remembered.push({id:row.dataset.tenantId,industry:row.dataset.industry,channel:row.dataset.channel||'',cells:[...row.cells].slice(0,6).map((c,i)=>i===0?row.querySelector('.tt').textContent:c.textContent)});
    decorate(row);remembered[remembered.length-1].id=row.dataset.tenantId;localStorage.setItem(newKey,JSON.stringify(remembered));count();if(row.dataset.next==='industry')window.platformOps.openIndustry(row.dataset.tenantId);else edit(row);
  }}).observe(table,{childList:true});
  table.addEventListener('click', e=>{
    const toggle=e.target.closest('[data-act="toggle-tenant"]');if(!toggle)return;
    e.stopPropagation();
    const row=toggle.closest('tr'),id=row.dataset.tenantId,old=grants.read(id),active=!old.active;
    grants.save(id,old.version,old.flags,active);
    const badge=row.cells[2].querySelector('.bdg');badge.textContent=active?'已开通':'已停用';badge.className='bdg '+(active?'ok':'mut')+' np';
    toggle.textContent=active?'停用':'启用';count();toast(active?'商家账号已启用':'商家账号已停用','ok');
  });
})();
