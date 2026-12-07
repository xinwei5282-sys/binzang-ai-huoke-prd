(() => {
  if (new URLSearchParams(location.search).get('preview') !== 'static') return;
  globalThis.projectAgentMeetingCaseOnly = true;
  globalThis.projectAgentUseLocalReports = true;

  const day = offset => globalThis.projectAgentPilot.shiftDay(
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date()), offset);
  const projects = [{ id: 1, name: '演示项目 · 服务门户' }, { id: 2, name: '演示项目 · 数据看板' }];
  const tasks = [
    [1, 1, 'product', '产品', '确认首页信息结构', -2, '评审超期，可能影响开发启动。'],
    [2, 1, 'staff', '技术', '梳理接口和字段清单', 2, ''],
    [3, 2, 'business', '商务', '核对交付范围', 3, ''],
    [4, 2, 'presales', '售前', '更新演示脚本', 1, ''],
  ].map(([id, project, role, assignee, title, due, risk]) => ({
    id, project, role, title, risk, assignee, case_role: assignee, due: day(due), status: 'In progress',
    project_name: projects.find(item => item.id === project).name,
    description: '与项目负责人核对范围，更新交付清单并反馈进度。',
  }));
  const recording = {
    id: 1, project: 1, meeting_title: '项目评审会议 · 示例',
    recorded_at: day(-2) + 'T10:00:00+08:00',
    audio_url: 'assets/demo/project-agent-meeting-sample.mp3',
  };
  const description = '会议纪要\n会议时间：' + day(-2) +
    '\n\n本次评审核对两个演示项目的交付范围。\n\n一、服务门户\n产品确认首页信息结构，技术整理接口。\n\n二、数据看板\n商务确认交付清单，售前更新演示脚本。';
  globalThis.projectAgentStaticRequest = async path => {
    const url = new URL(path, location.origin);
    const role = url.searchParams.get('actor');
    const visible = role === 'manager' ? tasks : role === 'leader' ? tasks.filter(task => task.risk) :
      tasks.filter(task => task.role === role);
    const list = visible.map(task => ({ ...task, assigned_to_current: task.role === role }));
    const reportProjects = projects.filter(project => list.some(task => task.project === project.id));
    const entries = reportProjects.map(project => ({
      project_hint: project.name,
      text: '今日进展\n' + list.filter(task => task.project === project.id).map(task => task.title).join('、') +
        '。\n\n下一步\n核对交付清单并同步项目进度。',
    }));
    const draft = { date: day(0), text: entries[0]?.text, entries };
    const project = projects.find(item => item.id === Number(url.searchParams.get('project')));
    const task = list.find(item => item.id === Number(url.searchParams.get('task')));
    const routes = {
      '/pilot/api/meeting-tasks': {
        tasks: list, projects: reportProjects, meeting_record: recording, report_draft: draft,
      },
      '/pilot/api/meeting-report-draft': { draft },
      '/pilot/api/project-info': project && reportProjects.includes(project)
        ? { name: project.name, editable: false, goal: '按评审确认的范围推进交付。', deadline: day(7) } : null,
      '/pilot/api/project-knowledge': project && reportProjects.includes(project) ? { documents: [] } : null,
      '/pilot/api/project-task': url.searchParams.get('view') === 'minutes'
        ? { description, sample_record: recording, action_items: list }
        : task,
    };
    const result = routes[url.pathname];
    return new Response(JSON.stringify(result || { error: '静态预览中暂无该内容。' }),
      { status: result ? 200 : 404, headers: { 'Content-Type': 'application/json' } });
  };
})();
