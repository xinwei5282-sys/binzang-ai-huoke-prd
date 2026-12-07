(() => {
  'use strict';

  const statusLabels = { New: '待开始', 'In progress': '进行中', 'On hold': '暂缓', Closed: '已完成' };
  let active;

  function deadlineDays(task) {
    if (!task.due || ['Closed', '已完成'].includes(task.status)) return null;
    const parts = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts();
    const datePart = key => Number(parts.find(part => part.type === key).value);
    const today = Date.UTC(datePart('year'), datePart('month') - 1, datePart('day'));
    const due = Date.parse(task.due);
    return Number.isFinite(due) ? (due - today) / 86400000 : null;
  }
  const overdueDays = task => Math.max(0, -(deadlineDays(task) ?? 0));
  function deadlineReminder(task) {
    const days = deadlineDays(task);
    if (days === null || days > 2) return '';
    if (days < 0) return '已逾期 ' + -days + ' 天';
    return days === 0 ? '今天截止' : days === 1 ? '明天截止' : '2 天后截止';
  }
  globalThis.projectPilotOverdueDays = overdueDays;
  globalThis.projectPilotDeadlineReminder = deadlineReminder;


  function renderMinutes(body, data) {
    const [minutes, transcript] = (data.description || '').split('\n\n录音转写\n', 2);
    const lines = (minutes.replace(/^会议纪要\n/, '').trim() || '').split('\n');
    const isHeading = line => /^[一二三四五六七八九十]+、/.test(line);
    const meta = /^会议时间[：:]/.test(lines[0]) ? lines.shift() : '';
    while (lines.length && !lines[0].trim()) lines.shift();
    const overview = lines[0] && !isHeading(lines[0]) ? lines.shift() : '';
    const topics = [];
    let topic;
    for (const raw of lines) {
      const line = raw.trim();
      if (isHeading(line)) {
        topic = { title: line.replace(/^[一二三四五六七八九十]+、/, '').replace(/（[^）]+）$/, ''), excerpt: '' };
        topics.push(topic);
      } else if (line && topic && !topic.excerpt) {
        const sentences = line.match(/[^。！？]+[。！？]?/g) || [line];
        topic.excerpt = sentences.slice(0, sentences[0].length < 22 ? 2 : 1).join('').trim();
      }
    }
    const keyPoints = topics.filter(item => item.excerpt && !/^(尚需|待确认|待核对)/.test(item.title)).slice(0, 3);
    if (keyPoints.length || overview) {
      const highlights = document.createElement('section');
      highlights.className = 'pa-meeting-highlights';
      const label = document.createElement('h3');
      label.textContent = '会议重点';
      highlights.append(label);
      if (keyPoints.length) {
        const points = document.createElement('ol');
        for (const point of keyPoints) {
          const item = document.createElement('li');
          const title = document.createElement('h4');
          const excerpt = document.createElement('p');
          title.textContent = point.title;
          excerpt.textContent = point.excerpt;
          item.append(title, excerpt);
          points.append(item);
        }
        highlights.append(points);
      } else {
        const text = document.createElement('p');
        text.textContent = overview;
        highlights.append(text);
      }
      body.append(highlights);
    }
    if (meta || data.project_name) {
      const project = document.createElement('p');
      project.className = 'pa-meeting-project';
      project.textContent = meta || data.project_name;
      body.append(project);
    }

    const text = document.createElement('details');
    text.className = 'pa-meeting-document';
    const heading = document.createElement('summary');
    heading.textContent = '详细纪要';
    text.append(heading);
    if (overview && keyPoints.length) {
      const intro = document.createElement('p');
      intro.textContent = overview;
      text.append(intro);
    }

    let list;
    for (const raw of (lines.some(line => line.trim()) ? lines : overview ? [] : ['暂无会议纪要'])) {
      const line = raw.trim();
      if (!line) { list = null; continue; }
      const bullet = line.match(/^[-•·]\s+(.+)$/);
      if (bullet) {
        if (!list) {
          list = document.createElement('ul');
          text.append(list);
        }
        const item = document.createElement('li');
        item.textContent = bullet[1];
        list.append(item);
      } else {
        list = null;
        const paragraph = document.createElement(isHeading(line) ? 'h4' : 'p');
        paragraph.textContent = line;
        text.append(paragraph);
      }
    }
    if (text.childElementCount > 1) body.append(text);
    if (transcript) {
      const original = document.createElement('details');
      original.className = 'pa-meeting-transcript';
      const label = document.createElement('summary');
      label.textContent = '查看录音转写';
      const content = document.createElement('p');
      content.textContent = transcript;
      original.append(label, content);
      body.append(original);
    }
  }

  document.addEventListener('click', async event => {
    const trigger = event.target.closest('[data-project-task]');
    if (!trigger || active?.open) return;
    const { task, project, actor, source, meetingTitle, risk } = trigger.dataset;
    const query = new URLSearchParams({ task, project, actor });
    if (source) query.set('source', source);
    if (meetingTitle && globalThis.projectAgentMeetingCaseOnly === true) query.set('view', 'minutes');
    const dialog = document.createElement('dialog');
    dialog.className = 'pa-task-dialog';
    dialog.setAttribute('aria-labelledby', 'paTaskDialogTitle');
    dialog.innerHTML = '<header><h2 id="paTaskDialogTitle">任务详情</h2>' +
      '<form method="dialog"><button type="submit" aria-label="关闭任务详情">关闭</button></form></header>' +
      '<p class="pa-task-dialog-status" role="status">正在读取任务…</p><div class="pa-task-dialog-content"></div>';
    const title = dialog.querySelector('h2');
    const status = dialog.querySelector('[role="status"]');
    const body = dialog.querySelector('.pa-task-dialog-content');
    if (meetingTitle) {
      dialog.classList.add('pa-meeting-dialog');
      title.textContent = meetingTitle;
      status.textContent = '正在读取会议纪要…';
      title.className = 'pa-meeting-title';
      dialog.querySelector('header').after(title);
      const back = dialog.querySelector('header button');
      back.textContent = '返回';
      back.setAttribute('aria-label', '返回会议记录');
    }
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (trigger.isConnected) trigger.focus();
      if (active === dialog) active = null;
    });
    active = dialog;
    document.body.append(dialog);
    dialog.showModal();
    try {
      const response = await (globalThis.projectAgentStaticRequest || fetch)('/pilot/api/project-task?' + query);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '暂时无法读取任务。');
      if (meetingTitle) {
        renderMinutes(body, data);
        globalThis.projectAgentPilotView?.renderSampleMeetingActions(body, data);
        status.hidden = true;
        return;
      }
      title.textContent = data.title;
      const fields = document.createElement('dl');
      const days = overdueDays(data);
      const progress = statusLabels[data.status] || data.status || '待确认';
      const reminder = deadlineReminder(data);
      const schedule = data.start && data.due ? data.start + ' 至 ' + data.due :
        data.due ? data.due + ' 截止' : data.start ? data.start + ' 开始' : '待排期';
      for (const [label, value] of [
        ['项目', data.project_name],
        ['状态', reminder ? reminder + ' · ' + progress : progress],
        ['负责人', data.assignee || '待分派'],
        ['排期', schedule],
      ]) {
        const key = document.createElement('dt');
        const detail = document.createElement('dd');
        key.textContent = label;
        detail.textContent = value;
        if (label === '状态' && reminder) detail.className = 'pa-task-overdue';
        fields.append(key, detail);
      }
      const heading = document.createElement('h3');
      heading.textContent = '任务说明';
      const description = document.createElement('div');
      description.className = 'pa-task-dialog-description';
      description.textContent = data.description || '暂无任务说明';
      body.replaceChildren(fields);
      if (days && risk) {
        const impact = document.createElement('p');
        impact.className = 'pa-task-overdue';
        impact.textContent = risk;
        body.append(impact);
      }
      if (!days || !risk || data.description !== risk) body.append(heading, description);
      status.hidden = true;
    } catch (error) {
      status.textContent = error.message;
    }
  });
})();
