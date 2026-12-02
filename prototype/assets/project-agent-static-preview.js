(() => {
  if (new URLSearchParams(location.search).get('preview') !== 'static') return;
  globalThis.projectAgentMeetingCaseOnly = true;
  const snapshot = fetch(new URL('project-workbench-case.json?v=1', document.currentScript.src))
    .then(response => {
      if (!response.ok) throw new Error('暂时无法读取会议演示。');
      return response.json();
    });
  globalThis.projectAgentStaticRequest = async path => {
    const url = new URL(path, location.origin);
    const { roles, minutes } = await snapshot;
    const role = roles[url.searchParams.get('actor')];
    const project = url.searchParams.get('project');
    const task = url.searchParams.get('task');
    const isMinutes = url.searchParams.get('view') === 'minutes';
    const routes = {
      '/pilot/api/meeting-tasks': role?.payload,
      '/pilot/api/meeting-report-draft': { draft: role?.payload.report_draft },
      '/pilot/api/project-info': role?.projects[project],
      '/pilot/api/project-knowledge': role?.projects[project] ? { documents: [] } : null,
      '/pilot/api/project-task': isMinutes && role?.payload.meeting_record ? minutes : role?.details[task],
    };
    const value = routes[url.pathname];
    return new Response(JSON.stringify(value || { error: '该内容在预览中不可用。' }),
      { status: value ? 200 : 404, headers: { 'Content-Type': 'application/json' } });
  };
})();
