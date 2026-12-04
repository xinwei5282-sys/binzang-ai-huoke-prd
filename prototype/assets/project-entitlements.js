// Local prototype contract shared by the operator and project workbench.
(() => {
  const prefix = 'yunjiazu.project.grant.v1/';
  const pilot = 'project-pilot';
  const catalog = [
    ['base', '手工项目管理', '项目列表、派工、排期与验收'],
    ['extract', '会议与资料提取', '从录音或项目资料提取建议，供人员核对'],
    ['report', '日报辅助', '根据当前账号可见任务整理日报草稿'],
    ['analysis', '项目经营分析', '按当前账号可见范围汇总任务完成与逾期情况'],
    ['write', 'AI 建单与回写', '确认提取建议后创建任务或关联原任务']
  ];
  function read(id) {
    const item = localStorage.getItem(prefix + id);
    if (item) return JSON.parse(item);
    return { version: 0, active: true, flags: Object.fromEntries(catalog.map(([key]) => [key, id === pilot])), history: [] };
  }
  function allows(id, key) {
    const {active, flags} = read(id);
    return Boolean(active && flags.base && flags[key] && (key !== 'write' || flags.extract));
  }
  function save(id, version, flags, active) {
    const old = read(id);
    if (old.version !== version) throw new Error('配置已更新，请重新打开此商家的配置。');
    const normalized = Object.fromEntries(catalog.map(([key]) => [key, Boolean(flags.base && flags[key] && (key !== 'write' || flags.extract))]));
    const changes = catalog.filter(([key]) => old.flags[key] !== normalized[key]).map(([key,name]) => (normalized[key] ? '开通' : '关闭') + name);
    if (active !== old.active) changes.unshift(active ? '启用商家' : '停用商家');
    if (!changes.length) return old;
    const entry = {at: new Date().toISOString(), version: version + 1, changes};
    const record = {active, flags: normalized, version: entry.version, history: [entry, ...old.history]};
    localStorage.setItem(prefix + id, JSON.stringify(record));
    return record;
  }
  window.projectGrant = {catalog, pilot, prefix, read, allows, save};
})();
