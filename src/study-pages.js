import { eventPayload, eventTargets, httpUrl, matchName } from './study-data.js';
import './study.css';
import './study-workspace.css';

const PAGE_SIZE = 50;
const weekdayLabel = new Intl.DateTimeFormat('ru-RU', { weekday: 'long' });
const monthLabel = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' });
const fullDateLabel = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long' });
const timeLabel = new Intl.DateTimeFormat('ru-RU', { timeStyle: 'short' });
const loading = '<p class="study-state study-loading" role="status">Загружаем…</p>';

function empty(message) {
  return `<p class="study-state study-empty">${message}</p>`;
}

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
    <button class="ui-button ui-button-outline" type="button" data-retry="${action}">Повторить</button></div>`;
}

function option(esc, value, label) {
  return `<option value="${esc(value)}">${esc(label)}</option>`;
}

function mountGroups({ root, find, active, call, user, esc }) {
  const tutor = user.role === 'tutor';
  root.innerHTML = `<div class="study-page study-groups ${tutor ? '' : 'study-groups-student'}">
    <section class="study-panel" aria-label="Ваши учебные группы">
      ${tutor ? '<h2>Мои группы</h2>' : ''}
      <div data-group-list>${loading}</div>
      ${tutor ? `<details class="study-disclosure" data-group-creator>
        <summary>Создать группу</summary>
        <form data-create-group>
          <label for="group-name">Название группы</label>
          <input id="group-name" name="name" maxlength="120" required>
          <button class="ui-button ui-button-primary" type="submit">Создать</button>
        </form>
        <p class="study-feedback" data-create-feedback role="status"></p>
      </details>` : ''}
    </section>
    ${tutor ? `<section id="study-roster" class="study-panel study-roster" aria-labelledby="roster-title" aria-describedby="roster-group">
      <header class="study-panel-header">
        <h2 id="roster-title">Участники</h2>
        <p id="roster-group" class="study-muted" data-roster-group></p>
      </header>
      <div data-roster>${loading}</div>
      <div data-candidates></div>
      <p class="study-feedback" data-feedback role="status"></p>
    </section>` : ''}
  </div>`;

  const groupList = find('[data-group-list]');
  const notice = find('[data-feedback]');
  const rosterRegion = find('[data-roster]');
  const rosterGroup = find('[data-roster-group]');
  const candidateRegion = find('[data-candidates]');
  const create = find('[data-create-group]');
  const createNotice = find('[data-create-feedback]');
  let owned = [];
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
      candidateRegion.innerHTML = '<p class="study-muted">Добавить можно ученика, с которым у вас взаимный мэтч. Сейчас таких учеников нет.</p>';
      return;
    }
    candidateRegion.innerHTML = `<form data-add-member>
      <label for="study-candidate">Добавить из взаимных мэтчей</label>
      <select id="study-candidate" name="student" required ${busy ? 'disabled' : ''}>
        <option value="">Выберите ученика</option>
        ${candidates.map((match) => option(esc, match.user_id, matchName(match))).join('')}
      </select>
      <button class="ui-button ui-button-outline" type="submit" ${busy ? 'disabled' : ''}>Добавить ученика</button>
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
    rosterGroup.textContent = owned.find(({ id }) => String(id) === selected)?.name ?? '';
    if (!selected) {
      rosterRegion.innerHTML = empty('Создайте группу, чтобы добавить учеников.');
      return;
    }
    const controller = new AbortController();
    rosterRequest = controller;
    rosterRegion.innerHTML = loading;
    try {
      const result = await call(`/api/groups/${selected}/members`, { signal: controller.signal });
      if (!active() || controller.signal.aborted) return;
      roster = result;
      rosterRegion.innerHTML = roster.length ? `<ul class="study-list study-members">
        ${roster.map((member) => `<li><span>${esc(member.display_name)}</span>
          <button class="ui-button ui-button-outline" type="button" data-remove-member="${esc(member.user_id)}"
            aria-label="Удалить участника ${esc(member.display_name)}" ${busy ? 'disabled' : ''}>Удалить</button></li>`).join('')}
      </ul>` : empty('В группе пока нет учеников.');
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
      if (!tutor) {
        groupList.innerHTML = result.length ? `<ul class="study-list study-group-list">
          ${result.map(({ name }) => `<li><strong>${esc(name)}</strong></li>`).join('')}</ul>`
          : empty('Вы пока не состоите ни в одной группе.');
        return;
      }
      owned = result.filter((group) => group.tutor_id === user.user_id);
      selected = String(owned.find(({ id }) => String(id) === String(preferred))?.id ?? owned[0]?.id ?? '');
      const activeGroup = (id) => String(id) === selected;
      if (!owned.length) {
        groupList.innerHTML = empty('У вас пока нет групп.');
      } else {
        groupList.innerHTML = `<ul class="study-list study-group-list">
          ${owned.map(({ id, name }) => `<li><button type="button" class="study-group-choice"
            data-group-choice="${esc(id)}" aria-pressed="${activeGroup(id)}" aria-controls="study-roster"
            ${busy ? 'disabled' : ''}>${esc(name)}</button></li>`).join('')}
          </ul>`;
      }
      await loadRoster();
    } catch (error) {
      if (active() && current === groupRequest) {
        groupList.innerHTML = retryMarkup(esc, error, 'groups');
        if (tutor && !selected) rosterRegion.innerHTML = empty('Состав группы появится после загрузки списка.');
      }
    }
  }

  function lockControls(locked) {
    root.querySelectorAll('[data-group-choice], [data-create-group] button, [data-add-member] select, [data-add-member] button, [data-remove-member]')
      .forEach((control) => { control.disabled = locked; });
  }

  async function mutate(run, message, status = notice) {
    if (busy) return;
    busy = true;
    lockControls(true);
    feedback(status, 'Сохраняем…');
    try {
      await run();
      if (active()) feedback(status, message);
    } catch (error) {
      if (active()) feedback(status, error.message, true);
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
    const choice = button.dataset.groupChoice;
    if (choice && choice !== selected && owned.some(({ id }) => String(id) === choice)) {
      selected = choice;
      groupList.querySelectorAll('[data-group-choice]').forEach((item) => {
        item.setAttribute('aria-pressed', String(item === button));
      });
      feedback(notice, '');
      loadRoster();
    }
    const student = Number(button.dataset.removeMember);
    if (tutor && selected && roster?.some((member) => member.user_id === student)) {
      const group = selected;
      mutate(async () => {
        await call(`/api/groups/${group}/members/${student}`, { method: 'DELETE' });
        if (active()) await loadRoster();
      }, 'Ученик удалён из группы.');
    }
  });
  create?.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = create.elements.name.value.trim();
    if (!name || Array.from(name).length > 120) {
      feedback(createNotice, 'Введите название группы длиной до 120 символов.', true);
      return;
    }
    mutate(async () => {
      const group = await call('/api/groups', { method: 'POST', body: JSON.stringify({ name }) });
      if (!active()) return;
      create.reset();
      feedback(notice, '');
      await loadGroups(group.id);
    }, 'Группа создана.', createNotice);
  });
  candidateRegion?.addEventListener('submit', (event) => {
    event.preventDefault();
    const student = Number(event.target.elements.student.value);
    if (!selected || !roster || roster.some(({ user_id }) => user_id === student)
      || !matches?.some((match) => match.role === 'student' && match.user_id === student)) return;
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
    <section class="study-panel study-agenda" aria-labelledby="study-agenda-title">
      <header class="study-panel-header study-agenda-header">
        <div>
          <h2 id="study-agenda-title">Расписание</h2>
          <p class="study-muted" data-today>Сегодня, ${esc(fullDateLabel.format(new Date()))}</p>
        </div>
        <button class="ui-button ui-button-outline study-agenda-action" type="button" data-focus-event>Новое событие</button>
      </header>
      <div data-event-list>${loading}</div>
      <div data-event-more></div>
      <div data-event-history></div>
    </section>
    <section class="study-panel study-event-editor" aria-labelledby="study-editor-title">
      <h2 id="study-editor-title">Новое событие</h2>
      <form data-event-form>
        <fieldset>
          <label for="event-title">Название</label>
          <input id="event-title" name="title" maxlength="160" required>
          <label for="event-type">Тип</label>
          <select id="event-type" name="event_type">
            <option value="lesson">Урок</option><option value="homework">Домашнее задание</option>
          </select>
          <label for="event-target">Для кого</label>
          <select id="event-target" name="target" aria-describedby="event-target-feedback" required disabled>
            <option value="">Группа или личный мэтч</option>
          </select>
          <div id="event-target-feedback" data-target-feedback>${loading}</div>
          <label for="event-date" data-date-label>Дата и время урока (местное время)</label>
          <input id="event-date" name="date" type="datetime-local" required>
          <label for="event-resource">Ссылка на материалы (необязательно)</label>
          <input id="event-resource" name="resource" type="url" maxlength="2048">
          <button class="ui-button ui-button-primary" type="submit" disabled>Добавить событие</button>
        </fieldset>
        <p class="study-feedback" data-feedback role="status"></p>
      </form>
    </section>
  </div>`;
  const form = find('[data-event-form]');
  const list = find('[data-event-list]');
  const more = find('[data-event-more]');
  const history = find('[data-event-history]');
  const targetFeedback = find('[data-target-feedback]');
  const notice = find('[data-feedback]');
  const fieldset = form.querySelector('fieldset');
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
    const target = describeTarget(event);
    return `<li class="study-event ${homework ? 'study-homework' : 'study-lesson'}">
      ${date ? `<time class="study-event-time" datetime="${date.toISOString()}">
        ${timeLabel.format(date)}${homework ? '<span>срок</span>' : ''}</time>` : ''}
      <div class="study-event-text">
        <span class="study-event-type">${homework ? 'Домашнее задание' : 'Урок'}</span>
        <strong>${esc(event.title)}</strong>
        ${target ? `<small>${esc(target)}</small>` : ''}
        ${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer"
          aria-label="Материалы к событию «${esc(event.title)}» (в новой вкладке)">Материалы <span aria-hidden="true">↗</span></a>` : ''}
      </div>
    </li>`;
  }

  function drawEvents() {
    const all = [...new Map([...newlyAdded, ...events].map((event) => [event.id, event])).values()];
    if (!all.length) {
      list.innerHTML = empty('В расписании пока нет событий.');
      history.replaceChildren();
      return;
    }
    const now = new Date();
    find('[data-today]').textContent = `Сегодня, ${fullDateLabel.format(now)}`;
    const today = now.setHours(0, 0, 0, 0);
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
      const day = new Date(date).setHours(0, 0, 0, 0);
      const days = day < today ? past : upcoming;
      if (!days.has(day)) days.set(day, []);
      days.get(day).push(eventMarkup(event, date));
    }
    const daysMarkup = (days) => days.map(([day, rows]) => {
      const date = new Date(day);
      return `<section class="study-day"><h3 class="study-day-heading">
        <span class="study-day-number">${date.getDate()}</span>
        <span class="study-day-label">${day === today ? 'Сегодня' : esc(weekdayLabel.format(date))}
          <span>${esc(monthLabel.format(date))}</span></span>
      </h3><ul class="study-list study-events">${rows.join('')}</ul></section>`;
    }).join('');
    const open = history.querySelector('details')?.open;
    const noUpcoming = canContinue ? 'В загруженных событиях нет записей на сегодня и позже.'
      : 'Сегодня и в ближайшие дни в расписании пусто.';
    list.innerHTML = upcoming.size ? daysMarkup([...upcoming]) : empty(noUpcoming);
    history.innerHTML = `${past.size ? `<details class="study-disclosure study-past" ${open ? 'open' : ''}>
        <summary>Прошедшие дни</summary>${daysMarkup([...past].reverse())}</details>` : ''}
      ${undated.length ? `<section class="study-day study-undated"><h3>Без даты</h3>
        <ul class="study-list study-events">${undated.join('')}</ul></section>` : ''}`;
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
      more.innerHTML = canContinue ? '<button class="ui-button ui-button-outline" type="button" data-more>Показать ещё</button>'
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
      targetSelect.innerHTML = `<option value="">Группа или личный мэтч</option>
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
      fieldset.disabled = true;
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
      if (active()) {
        fieldset.disabled = false;
        submit.disabled = !targets.length;
      }
    }
  });
  root.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-focus-event')) form.elements.title.focus();
    if (button.dataset.retry === 'targets') loadTargets();
    if (button.dataset.retry === 'events') loadEvents(true);
    if (button.dataset.retry === 'more' || button.hasAttribute('data-more')) loadEvents();
  });
  loadEvents(true);
  loadTargets();
}
