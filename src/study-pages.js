import { eventPayload, eventTargets, httpUrl, matchName } from './study-data.js';
import './study.css';

const PAGE_SIZE = 50;
const dateLabel = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'full' });
const timeLabel = new Intl.DateTimeFormat('ru-RU', { timeStyle: 'short' });
const loading = '<p class="study-muted" role="status">Загружаем…</p>';

export function mountStudyPage(root, page, { request, user, esc }) {
  const lifetime = new AbortController();
  const active = () => !lifetime.signal.aborted;
  const call = (path, options = {}) => request(path, { signal: lifetime.signal, ...options });
  const find = (selector) => root.querySelector(selector);
  const shared = { root, find, active, call, user, esc };
  const cleanup = page === 'groups' ? mountGroups(shared) : mountCalendar(shared);
  return () => {
    lifetime.abort();
    cleanup?.();
  };
}

function feedback(node, message, error = false) {
  node.textContent = message;
  node.dataset.kind = error ? 'error' : 'info';
}

function retryMarkup(esc, error, action) {
  return `<div class="study-error"><p role="alert">${esc(error.message)}</p>
    <button class="ghost-btn" type="button" data-retry="${action}">Повторить</button></div>`;
}

function option(esc, value, label) {
  return `<option value="${esc(value)}">${esc(label)}</option>`;
}

function mountGroups({ root, find, active, call, user, esc }) {
  const tutor = user.role === 'tutor';
  root.innerHTML = `<div class="study-page study-groups">
    <section class="study-panel">
      <h2>Мои группы</h2>
      <div data-group-list>${loading}</div>
      ${tutor ? `<form data-create-group>
        <label for="group-name">Название новой группы</label>
        <input id="group-name" name="name" maxlength="120" required>
        <button class="primary-btn" type="submit">Создать группу</button>
      </form>` : ''}
      <p class="study-feedback" data-feedback role="status"></p>
    </section>
    ${tutor ? `<section class="study-panel" aria-labelledby="roster-title">
      <h2 id="roster-title">Участники</h2>
      <div data-roster><p class="study-muted">Выберите группу.</p></div>
      <div data-candidates></div>
    </section>` : ''}
  </div>`;

  const groupList = find('[data-group-list]');
  const notice = find('[data-feedback]');
  const rosterRegion = find('[data-roster]');
  const candidateRegion = find('[data-candidates]');
  const create = find('[data-create-group]');
  let groups = [];
  let roster;
  let rosterRequest;
  let candidateError;
  let matches;
  let selected = '';
  let groupRequest = 0;
  let busy = false;

  function drawCandidates() {
    if (!selected || !roster) {
      candidateRegion.innerHTML = '';
      return;
    }
    if (candidateError) {
      candidateRegion.innerHTML = retryMarkup(esc, candidateError, 'matches');
      return;
    }
    if (!matches) {
      candidateRegion.innerHTML = loading;
      return;
    }
    const memberIds = new Set(roster.map(({ user_id }) => user_id));
    const candidates = [...new Map(matches
      .filter(({ role, user_id }) => role === 'student' && !memberIds.has(user_id))
      .map((match) => [match.user_id, match])).values()];
    if (!candidates.length) {
      candidateRegion.innerHTML = '<p class="study-muted">Среди ваших взаимных мэтчей нет учеников для добавления.</p>';
      return;
    }
    candidateRegion.innerHTML = `<form data-add-member>
      <label for="study-candidate">Ученик из взаимных мэтчей</label>
      <select id="study-candidate" name="student" required ${busy ? 'disabled' : ''}>
        <option value="">Выберите ученика</option>
        ${candidates.map((match) => option(esc, match.user_id, matchName(match))).join('')}
      </select>
      <button class="primary-btn" type="submit" ${busy ? 'disabled' : ''}>Добавить ученика</button>
    </form>`;
  }

  async function loadMatches() {
    matches = undefined;
    candidateError = undefined;
    drawCandidates();
    try {
      const result = await call('/api/matches');
      if (!active()) return;
      matches = result;
    } catch (error) {
      if (!active()) return;
      candidateError = error;
    }
    drawCandidates();
  }

  async function loadRoster() {
    rosterRequest?.abort();
    roster = undefined;
    drawCandidates();
    if (!selected) {
      rosterRegion.innerHTML = '<p class="study-muted">Выберите группу.</p>';
      return;
    }
    const controller = new AbortController();
    rosterRequest = controller;
    rosterRegion.innerHTML = loading;
    try {
      const result = await call(`/api/groups/${selected}/members`, { signal: controller.signal });
      if (!active() || controller.signal.aborted) return;
      roster = result;
      rosterRegion.innerHTML = roster.length ? `<ul class="study-list">
        ${roster.map((member) => `<li><span>${esc(member.display_name)}</span>
          <button class="ghost-btn" type="button" data-remove-member="${esc(member.user_id)}"
            aria-label="Удалить участника ${esc(member.display_name)}" ${busy ? 'disabled' : ''}>Удалить</button></li>`).join('')}
      </ul>` : '<p class="study-muted">В группе пока нет учеников.</p>';
      drawCandidates();
    } catch (error) {
      if (active() && !controller.signal.aborted) rosterRegion.innerHTML = retryMarkup(esc, error, 'roster');
    }
  }

  async function loadGroups(preferred = selected) {
    const current = ++groupRequest;
    groupList.innerHTML = loading;
    try {
      const result = await call('/api/groups');
      if (!active() || current !== groupRequest) return;
      groups = result;
      if (!tutor) {
        groupList.innerHTML = groups.length ? `<ul class="study-list">
          ${groups.map(({ name }) => `<li>${esc(name)}</li>`).join('')}</ul>`
          : '<p class="study-muted">Вы пока не состоите ни в одной группе.</p>';
        return;
      }
      const owned = groups.filter((group) => group.tutor_id === user.user_id);
      selected = owned.some((group) => String(group.id) === String(preferred)) ? String(preferred) : '';
      if (!owned.length) {
        groupList.innerHTML = '<p class="study-muted">У вас пока нет групп.</p>';
      } else {
        groupList.innerHTML = `<label for="study-group">Выберите группу</label>
          <select id="study-group" ${busy ? 'disabled' : ''}>
            <option value="">Группа</option>
            ${owned.map(({ id, name }) => option(esc, id, name)).join('')}
          </select>`;
        find('#study-group').value = selected;
      }
      await loadRoster();
    } catch (error) {
      if (active() && current === groupRequest) groupList.innerHTML = retryMarkup(esc, error, 'groups');
    }
  }

  function lockControls(locked) {
    root.querySelectorAll('#study-group, [data-create-group] button, [data-add-member] select, [data-add-member] button, [data-remove-member]')
      .forEach((control) => { control.disabled = locked; });
  }

  async function mutate(run, message) {
    if (busy) return;
    busy = true;
    lockControls(true);
    feedback(notice, 'Сохраняем…');
    try {
      await run();
      if (active()) feedback(notice, message);
    } catch (error) {
      if (active()) feedback(notice, error.message, true);
    } finally {
      busy = false;
      if (active()) lockControls(false);
    }
  }

  root.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || busy) return;
    if (button.dataset.retry === 'groups') loadGroups();
    if (button.dataset.retry === 'roster') loadRoster();
    if (button.dataset.retry === 'matches') loadMatches();
    const student = Number(button.dataset.removeMember);
    if (tutor && selected && roster?.some((member) => member.user_id === student)) {
      const group = selected;
      mutate(async () => {
        await call(`/api/groups/${group}/members/${student}`, { method: 'DELETE' });
        if (active()) await loadRoster();
      }, 'Ученик удалён из группы.');
    }
  });
  groupList.addEventListener('change', (event) => {
    if (!tutor || busy || event.target.id !== 'study-group') return;
    selected = event.target.value;
    feedback(notice, '');
    loadRoster();
  });
  create?.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = create.elements.name.value.trim();
    if (!name || Array.from(name).length > 120) {
      feedback(notice, 'Введите название группы длиной до 120 символов.', true);
      return;
    }
    mutate(async () => {
      const group = await call('/api/groups', { method: 'POST', body: JSON.stringify({ name }) });
      if (!active()) return;
      create.reset();
      await loadGroups(group.id);
    }, 'Группа создана.');
  });
  candidateRegion?.addEventListener('submit', (event) => {
    event.preventDefault();
    const student = Number(event.target.elements.student.value);
    if (!selected || !matches?.some((match) => match.role === 'student' && match.user_id === student)) return;
    const group = selected;
    mutate(async () => {
      await call(`/api/groups/${group}/members`, { method: 'POST', body: JSON.stringify({ student_id: student }) });
      if (active()) await loadRoster();
    }, 'Ученик добавлен в группу.');
  });
  loadGroups();
  if (tutor) loadMatches();
  return () => rosterRequest?.abort();
}

function eventDate(event) {
  const raw = event.event_type === 'homework'
    ? event.due_date ?? event.scheduled_at : event.scheduled_at ?? event.due_date;
  const date = raw ? new Date(raw) : null;
  return date && Number.isFinite(date.getTime()) ? date : null;
}

function mountCalendar({ root, find, active, call, user, esc }) {
  root.innerHTML = `<div class="study-page study-calendar">
    <section class="study-panel">
      <h2>Расписание</h2>
      <div data-event-list>${loading}</div>
      <div data-event-more></div>
    </section>
    <section class="study-panel">
      <h2>Новое событие</h2>
      <form data-event-form>
        <label for="event-title">Название</label>
        <input id="event-title" name="title" maxlength="160" required>
        <label for="event-type">Тип</label>
        <select id="event-type" name="event_type">
          <option value="lesson">Урок</option><option value="homework">Домашнее задание</option>
        </select>
        <label for="event-target">Группа или личный мэтч</label>
        <select id="event-target" name="target" required disabled></select>
        <div data-target-feedback aria-live="polite">${loading}</div>
        <label for="event-date" data-date-label>Дата и время урока (местное время)</label>
        <input id="event-date" name="date" type="datetime-local" required>
        <label for="event-resource">Ссылка на материалы (необязательно)</label>
        <input id="event-resource" name="resource" type="url" maxlength="2048">
        <button class="primary-btn" type="submit" disabled>Добавить событие</button>
        <p class="study-feedback" data-feedback role="status"></p>
      </form>
    </section>
  </div>`;
  const form = find('[data-event-form]');
  const list = find('[data-event-list]');
  const more = find('[data-event-more]');
  const targetFeedback = find('[data-target-feedback]');
  const notice = find('[data-feedback]');
  const submit = form.querySelector('button[type="submit"]');
  const targetSelect = form.elements.target;
  let groups = [];
  let matches = [];
  let targets = [];
  let events = [];
  let newlyAdded = [];
  let offset = 0;
  let eventRequest = 0;
  let fetching = false;
  let canContinue = false;
  let busy = false;

  function describeTarget(event) {
    const group = groups.find(({ id }) => id === event.group_id);
    const match = matches.find(({ id }) => id === event.match_id);
    return [
      event.group_id != null ? (group ? `Группа · ${group.name}` : 'Группа') : '',
      event.match_id != null ? (match ? `Личный мэтч · ${matchName(match)}` : 'Личный мэтч') : '',
    ].filter(Boolean).join(' · ');
  }

  function eventMarkup(event, date) {
    const homework = event.event_type === 'homework';
    const link = httpUrl(event.resource_link);
    return `<li class="study-event">
      <div><strong>${esc(event.title)}</strong><small>${esc(describeTarget(event))}</small></div>
      <div><span>${homework ? 'Домашнее задание' : 'Урок'}</span>
      ${date ? `<time datetime="${date.toISOString()}">${homework ? 'Срок · ' : ''}${timeLabel.format(date)}</time>` : ''}
      ${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">Материалы</a>` : ''}</div>
    </li>`;
  }

  function drawEvents() {
    const all = [...new Map([...newlyAdded, ...events].map((event) => [event.id, event])).values()];
    if (!all.length) {
      list.innerHTML = '<p class="study-muted">Событий пока нет.</p>';
      return;
    }
    const now = new Date();
    const past = new Map();
    const upcoming = new Map();
    const undated = [];
    const ordered = all.map((event) => ({ event, date: eventDate(event) }))
      .sort((left, right) => (left.date ?? Infinity) - (right.date ?? Infinity) || left.event.id - right.event.id);
    for (const { event, date } of ordered) {
      if (!date) {
        undated.push(eventMarkup(event, null));
        continue;
      }
      const days = date < now ? past : upcoming;
      const label = dateLabel.format(date);
      if (!days.has(label)) days.set(label, []);
      days.get(label).push(eventMarkup(event, date));
    }
    const daysMarkup = (days) => [...days].map(([day, rows]) =>
      `<section class="study-day"><h3>${esc(day)}</h3><ul class="study-list">${rows.join('')}</ul></section>`).join('');
    const open = list.querySelector('details')?.open;
    list.innerHTML = `${upcoming.size ? daysMarkup(upcoming) : '<p class="study-muted">Предстоящих событий пока нет.</p>'}
      ${past.size ? `<details class="study-past" ${open ? 'open' : ''}><summary>Прошедшие события</summary>${daysMarkup(past)}</details>` : ''}
      ${undated.length ? `<section class="study-day"><h3>Без даты</h3><ul class="study-list">${undated.join('')}</ul></section>` : ''}`;
  }

  async function loadEvents(reset = false) {
    if (!reset && (fetching || !canContinue)) return;
    const current = ++eventRequest;
    fetching = true;
    const start = reset ? 0 : offset;
    if (reset && !events.length && !newlyAdded.length) {
      list.innerHTML = loading;
      more.innerHTML = '';
    } else {
      more.innerHTML = loading;
    }
    try {
      const batch = await call(`/api/events?limit=${PAGE_SIZE}&offset=${start}`);
      if (!active() || current !== eventRequest) return;
      events = reset ? batch : [...events, ...batch];
      offset = start + batch.length;
      canContinue = batch.length === PAGE_SIZE && offset <= 10_000;
      drawEvents();
      more.innerHTML = canContinue ? '<button class="ghost-btn" type="button" data-more>Показать ещё</button>'
        : batch.length === PAGE_SIZE ? '<p class="study-muted">Достигнут предел выдачи календаря.</p>' : '';
    } catch (error) {
      if (active() && current === eventRequest) {
        if (!events.length && !newlyAdded.length) list.innerHTML = '';
        more.innerHTML = retryMarkup(esc, error, reset ? 'events' : 'more');
      }
    } finally {
      if (current === eventRequest) fetching = false;
    }
  }

  async function loadTargets() {
    targetFeedback.innerHTML = loading;
    targetSelect.disabled = true;
    submit.disabled = true;
    try {
      const result = await Promise.all([call('/api/groups'), call('/api/matches')]);
      if (!active()) return;
      [groups, matches] = result;
      targets = eventTargets(user, groups, matches);
      targetSelect.innerHTML = `<option value="">Выберите цель</option>
        ${targets.map(({ key, label }) => option(esc, key, label)).join('')}`;
      targetSelect.disabled = !targets.length;
      submit.disabled = busy || !targets.length;
      targetFeedback.innerHTML = targets.length ? '' : '<p class="study-muted">Чтобы создать событие, нужна своя группа или взаимный мэтч.</p>';
      if (events.length || newlyAdded.length) drawEvents();
    } catch (error) {
      if (active()) targetFeedback.innerHTML = retryMarkup(esc, error, 'targets');
    }
  }

  function updateDateLabel() {
    find('[data-date-label]').textContent = form.elements.event_type.value === 'homework'
      ? 'Срок сдачи (местное время)' : 'Дата и время урока (местное время)';
  }
  form.elements.event_type.addEventListener('change', updateDateLabel);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    try {
      const payload = eventPayload(Object.fromEntries(new FormData(form)), targets);
      busy = true;
      submit.disabled = true;
      feedback(notice, 'Сохраняем…');
      const saved = await call('/api/events', { method: 'POST', body: JSON.stringify(payload) });
      if (!active()) return;
      newlyAdded.push(saved);
      drawEvents();
      form.reset();
      updateDateLabel();
      feedback(notice, 'Событие добавлено.');
      await loadEvents(true);
    } catch (error) {
      if (active()) feedback(notice, error.message, true);
    } finally {
      busy = false;
      if (active()) submit.disabled = !targets.length;
    }
  });
  root.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.retry === 'targets') loadTargets();
    if (button.dataset.retry === 'events') loadEvents(true);
    if (button.dataset.retry === 'more' || button.hasAttribute('data-more')) loadEvents();
  });
  loadEvents(true);
  loadTargets();
}
