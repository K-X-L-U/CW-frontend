export async function mockApi(page, base, errors) {
  const subjects = ['Биология', 'Химия', 'Английский язык', 'Экономика', 'Физика', 'История', 'География', 'Алгебра', 'Математика']
    .map((name, i) => ({ name, slug: 's' + i }));
  const state = { role: 'student', count: 1, swipes: 0, modern: false, writes: [], conflicts: false };
  const capabilities = ['events_v2', 'group_info', 'group_chat', 'homework', 'attachments'];
  const student = { user_id: 2, display_name: 'Полина', role: 'student', avatar_url: base + 'study-together-small.webp' };
  const tutor = { user_id: 1, display_name: 'Преподаватель с очень длинным именем', role: 'tutor' };
  const members = [student, { ...student, user_id: 3, display_name: 'Иван' }];
  const groups = [{ id: 8, name: 'Биология и химия', tutor_id: 1, member_count: 3, members },
    { id: 9, name: 'Подготовка к итоговой аттестации по биологии', tutor_id: 1, member_count: 2, members: [student] }];
  const now = new Date();
  const when = n => new Date(now.getTime() + n * 86400000).toISOString();
  const lesson = { id: 4, title: 'Основы генетики', event_type: 'lesson', source_name: groups[0].name, group_id: 8,
    created_by: 1, scheduled_at: when(0), ends_at: new Date(+now + 3600000).toISOString(), targets: [{ group_id: 8 }] };
  const homework = { id: 5, title: 'Клетка', event_type: 'homework', due_date: when(2), group_id: 8,
    created_by: 1, source_name: groups[0].name, description: 'Опиши строение клетки', targets: [{ group_id: 8 }],
    attachments: [{ id: 76, name: 'Задание.txt', size: 2, type: 'text/plain' }] };
  const events = [lesson, homework, ...[3,4,5,6].map(n => ({ ...lesson, id: n + 4, scheduled_at: when(n), ends_at: null }))];
  const work = { id: 31, student_id: 2, display_name: student.display_name, status: 'pending', version: 1 };
  const messages = [{ id: 41, sender_id: 1, sender_name: 'Мария', text: 'Начинаем занятие', created_at: when(0) },
    { id: 42, event: homework, created_at: when(0) }];
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(base).origin) {
      errors.push('Внешний запрос');
      return route.abort();
    }
    if (!url.pathname.startsWith('/test-api/')) return route.continue();
    const path = url.pathname.substring('/test-api'.length);
    const json = data => route.fulfill({ json: data });
    const profile = { education_level: 'oge', subjects: subjects.map(s => s.slug), display_name: 'Тест анкет', hours_per_week: 3 };
    const self = state.role === 'tutor' ? tutor : student;
    const matches = [{ id: 6, ...(self === tutor ? student : tutor) }];
    const req = route.request();
    const method = req.method();
    const body = req.postData() && req.headers()['content-type']?.startsWith('application/json') ? req.postDataJSON() : null;
    if (method !== 'GET' && !path.endsWith('/preview')) state.writes.push({ method, path, body });
    if (path === '/api/me') return json({ ...self, capabilities: state.modern ? capabilities : undefined });
    if (path === '/api/profile') return json(profile);
    if (path === '/api/subjects') return json(subjects);
    if (path === '/api/feed') return json([{ ...profile, role: state.role === 'student' ? 'tutor' : 'student', user_id: 2,
      bio: 'Длинное описание анкеты. '.repeat(15), matched_subjects: profile.subjects.slice(0, state.count) }]);
    if (path === '/api/swipes') {
      state.swipes++;
      return json({ matched: false });
    }
    if (path === '/api/matches') return json(matches);
    if (path === '/api/groups' && method === 'POST') {
      const created = { id: 10, name: body.name, tutor_id: 1, member_count: 1, members: [] };
      groups.push(created);
      return json(created);
    }
    if (path === '/api/groups') return json(state.revoked ? [] : groups);
    if (path === '/api/groups/10' && state.modern) {
      const group = groups.find(row => row.id === 10);
      return json({ ...group, members: [tutor, ...group.members] });
    }
    if (path === '/api/groups/10/members' && method === 'POST' && body.student_id === 2) {
      groups.at(-1).members.push(student);
      groups.at(-1).member_count = 2;
      return route.fulfill({ status: 204 });
    }
    if (path === '/api/groups/10/messages') return json([]);
    if (path === '/api/groups/8' && state.modern) return json({ ...groups[0], members: [tutor, ...members] });
    if (path === '/api/groups/8/members') return json(members);
    if (path === '/api/notifications') return json([{ id: 14, title: 'Выдано задание', created_at: when(0),
      is_read: true, type: 'event', entity_type: 'event', entity_id: 5 }]);
    if (path.startsWith('/api/chats/6/') || (state.modern && path.startsWith('/api/groups/8/'))) {
      if (state.revoked) return route.fulfill({ status: 403, json: { error: 'Доступ закрыт' } });
      if (path.endsWith('/read')) return route.fulfill({ status: 204 });
      if (path.endsWith('/messages')) {
        if (state.offline) return route.abort();
        if (method === 'GET') return json(messages);
        const message = { id: 43, sender_id: self.user_id, text: body.text, created_at: when(0) };
        messages.push(message);
        return json(message);
      }
    }
    if (path === '/api/events' && method === 'GET') return json(events);
    if (path === '/api/events' && method === 'POST') return json({ ...body, id: 54, created_by: self.user_id });
    if (state.modern && path.startsWith('/api/v2/')) {
      if (path === '/api/v2/attachments/76') {
        return state.closed ? route.fulfill({ status: 410 }) : route.fulfill({ body: 'ok', contentType: 'text/plain' });
      }
      const decorate = item => ({ ...item, can_manage: self === tutor, ...(item.id === 4 &&
        { series_id: 12, recurrence: { unit: 'week', weekdays: [1, 4], interval: 1, timezone: 'Asia/Krasnoyarsk' } }),
        ...(item.id === 5 && self === student &&
        { assignment_status: work.status, effective_due_date: work.effective_due_date }) });
      if (path === '/api/v2/recipients') return json({ groups, matches });
      if (path === '/api/v2/events/preview') {
        const next = { ...lesson, id: 21, scheduled_at: when(3), ends_at: null };
        return json({ conflicts: state.conflicts ? [lesson] : [], lessons: [lesson, next], next_lesson: next });
      }
      if (path === '/api/v2/events') {
        if (method === 'POST') return json({ ...body, id: 53, created_by: self.user_id });
        const view = url.searchParams.get('view');
        const next = url.searchParams.get('cursor');
        const items = view === 'calendar' ? events : view === 'past' ? [{ ...lesson, id: 26, scheduled_at: when(-1) }]
          : next ? events.slice(4) : events.slice(0, 4);
        return json({ items: items.map(decorate), next_cursor: view === 'upcoming' && !next ? 'second' : null,
          attention: view === 'upcoming' && self === tutor ? [decorate(homework)] : [] });
      }
      const selected = events.find(item => path === '/api/v2/events/' + item.id);
      if (selected) {
        if (method === 'PUT') Object.assign(selected, body);
        return json(decorate(selected));
      }
      if (path === '/api/v2/events/4/cancel') return route.fulfill({ status: 204 });
      if (path === '/api/v2/events/5/homework') return json({ assignments: self === student ? [work] : [work,
        { id: 32, student_id: 3, display_name: 'Иван', status: 'pending' }] });
      if (path === '/api/v2/assignments/31/submissions') {
        Object.assign(work, { status: 'submitted', submission: body, submitted_at: when(0), version: work.version + 1 });
        return route.fulfill({ status: 204 });
      }
      if (path === '/api/v2/assignments/31/review') {
        Object.assign(work, { status: body.decision === 'accept' ? 'accepted' : 'returned',
          reviewed_at: when(0), comment: body.comment, version: work.version + 1 });
        return route.fulfill({ status: 204 });
      }
      if (path === '/api/v2/events/5/extensions') {
        work.effective_due_date = body.due_date;
        return route.fulfill({ status: 204 });
      }
    }
    errors.push(path);
    await route.fulfill({ status: 404, json: { error: 'Неизвестный маршрут' } });
  });
  return state;
}
