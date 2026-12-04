import {
  calendarDateKey, calendarEventDate, calendarEventOrder, calendarMonthDays,
  eventPayload, eventTargets, httpUrl, matchName,
} from './study-data.js';
import './study.css';
import './study-workspace.css';

const PAGE_SIZE = 50;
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

function mountCalendar({ root, find, active, call, user, esc }) {
  root.innerHTML = `<div class="study-page study-calendar">
    <section class="study-panel study-agenda" aria-labelledby="study-agenda-title">
      <header class="study-panel-header study-agenda-header">
        <div>
          <h2 id="study-agenda-title" data-calendar-month aria-live="polite"></h2>
        </div>
        <div class="study-calendar-controls">
          <button class="ui-button ui-button-outline" type="button" data-calendar-month-step="-1" aria-label="Предыдущий месяц">‹</button>
          <button class="ui-button ui-button-outline" type="button" data-calendar-today>Сегодня</button>
          <button class="ui-button ui-button-outline" type="button" data-calendar-month-step="1" aria-label="Следующий месяц">›</button>
        </div>
      </header>
      <div class="study-calendar-week" aria-hidden="true">
        ${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((day) => `<span>${day}</span>`).join('')}
      </div>
      <div class="study-calendar-grid" data-calendar-grid role="group" aria-labelledby="study-agenda-title"></div>
      <div class="study-calendar-legend" aria-hidden="true"><span><i></i> Урок</span><span><i></i> Домашнее задание</span></div>
      <div data-event-more tabindex="-1"></div>
      <details class="study-disclosure study-past" data-event-history hidden>
        <summary>Все загруженные события</summary>
        <div data-event-history-list></div>
      </details>
    </section>
    <section class="study-panel study-calendar-day" aria-labelledby="study-selected-date">
      <header class="study-panel-header study-agenda-header">
        <h2 id="study-selected-date" data-selected-date aria-live="polite" tabindex="-1"></h2>
        <button class="ui-button ui-button-primary" type="button" data-focus-event>Новое событие</button>
      </header>
      <p class="study-feedback" data-calendar-feedback role="status"></p>
      <div data-event-list>${loading}</div>
      <div data-calendar-next></div>
    </section>
    <dialog class="study-panel study-event-editor" aria-labelledby="study-editor-title" data-calendar-editor>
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
          <label for="event-time" data-time-label>Время урока (местное время)</label>
          <input id="event-time" name="time" type="time" required>
          <label for="event-resource">Ссылка на материалы (необязательно)</label>
          <input id="event-resource" name="resource" type="url" maxlength="2048">
          <div class="study-calendar-controls">
            <button class="ui-button ui-button-primary" type="submit" disabled>Добавить событие</button>
            <button class="ui-button ui-button-outline" type="button" data-close-editor>Отмена</button>
          </div>
        </fieldset>
        <p class="study-feedback" data-feedback role="status"></p>
      </form>
    </dialog>
  </div>`;
  const form = find('[data-event-form]');
  const list = find('[data-event-list]');
  const more = find('[data-event-more]');
  const history = find('[data-event-history]');
  const historyList = find('[data-event-history-list]');
  const targetFeedback = find('[data-target-feedback]');
  const notice = find('[data-feedback]');
  const fieldset = form.querySelector('fieldset');
  const submit = form.querySelector('button[type="submit"]');
  const targetSelect = form.elements.target;
  const editor = find('[data-calendar-editor]');
  const grid = find('[data-calendar-grid]');
  const next = find('[data-calendar-next]');
  const create = find('[data-focus-event]');
  let selectedDate = new Date();
  let editorDateKey;
  let groups = [];
  let matches = [];
  let targets = [];
  const events = new Map();
  let visibleDays = new Map();
  let offset = 0;
  let eventRequest = 0;
  let fetching = false;
  let complete = false;
  let reachedLimit = false;
  let loadError;
  let frontier = -Infinity;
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

  function startOfNextDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
  }

  function monthCovered() {
    const lastCell = calendarMonthDays(selectedDate).at(-1);
    // Граница выдачи использует сортировку API, а день домашнего задания — срок сдачи.
    return complete || frontier >= startOfNextDay(lastCell);
  }

  function eventRows(rows) {
    return `<ul class="study-list study-events">${rows.map(({ event, date }) => eventMarkup(event, date)).join('')}</ul>`;
  }

  function drawHistory() {
    if (!history.open) return;
    const today = calendarDateKey(new Date());
    const days = [...visibleDays];
    const upcoming = days.filter(([key]) => key >= today);
    const past = days.filter(([key]) => key && key < today).reverse();
    const dated = [...upcoming, ...past].map(([key, rows]) => `<section class="study-day"><h3>
      <button type="button" class="ui-button ui-button-outline" data-calendar-jump="${key}">${esc(fullDateLabel.format(rows[0].date))}</button>
      </h3>${eventRows(rows)}</section>`).join('');
    const undated = visibleDays.get('');
    historyList.innerHTML = dated + (undated
      ? `<section class="study-day study-undated"><h3>Без даты</h3>${eventRows(undated)}</section>`
      : '');
  }
  history.addEventListener('toggle', drawHistory);

  function drawEvents() {
    const selectedKey = calendarDateKey(selectedDate);
    const now = new Date();
    const today = calendarDateKey(now);
    const ordered = [...events.values()].map((event) => ({ event, date: calendarEventDate(event) }))
      .sort((left, right) => (left.date?.getTime() ?? Infinity) - (right.date?.getTime() ?? Infinity)
        || left.event.id - right.event.id);
    const days = new Map();
    for (const row of ordered) {
      const key = row.date ? calendarDateKey(row.date) : '';
      if (!days.has(key)) days.set(key, []);
      days.get(key).push(row);
    }
    visibleDays = days;

    const focusedDay = grid.contains(document.activeElement);
    const monthName = monthLabel.format(selectedDate);
    find('[data-calendar-month]').textContent = monthName[0].toLocaleUpperCase('ru-RU') + monthName.slice(1);
    find('[data-selected-date]').textContent = `${selectedKey === today ? 'Сегодня, ' : ''}${fullDateLabel.format(selectedDate)}`;
    grid.innerHTML = calendarMonthDays(selectedDate).map((date) => {
      const key = calendarDateKey(date);
      const rows = days.get(key) ?? [];
      const lesson = rows.some(({ event }) => event.event_type === 'lesson');
      const homework = rows.some(({ event }) => event.event_type === 'homework');
      const eventsLabel = [lesson ? 'есть уроки' : '', homework ? 'есть домашние задания' : ''].filter(Boolean).join(', ');
      return `<button type="button" class="study-calendar-cell${date.getMonth() === selectedDate.getMonth() ? '' : ' is-adjacent'}"
        data-calendar-day="${key}" tabindex="${key === selectedKey ? '0' : '-1'}" aria-pressed="${key === selectedKey}"
        ${key === today ? 'aria-current="date"' : ''} aria-label="${esc(fullDateLabel.format(date))}${eventsLabel ? `, ${eventsLabel}` : ''}">
        <span>${date.getDate()}</span><span class="study-calendar-markers" aria-hidden="true">
        ${lesson ? '<i data-marker="lesson"></i>' : ''}${homework ? '<i data-marker="homework"></i>' : ''}</span></button>`;
    }).join('');
    if (focusedDay) grid.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });

    const selectedRows = days.get(selectedKey);
    list.innerHTML = selectedRows ? eventRows(selectedRows) : fetching ? loading : empty(complete
      ? 'На этот день событий нет.'
      : 'Среди загруженных событий на этот день записей нет.');

    const nearest = ordered.find(({ date }) => date && date >= now);
    next.innerHTML = nearest && calendarDateKey(nearest.date) !== selectedKey ? `<div class="study-calendar-nearest">
      <p class="study-muted">${complete ? 'Ближайшее событие' : 'Ближайшее из загруженных'}</p>
      <button class="ui-button ui-button-outline" type="button" data-calendar-jump="${calendarDateKey(nearest.date)}">
      ${esc(fullDateLabel.format(nearest.date))} · ${timeLabel.format(nearest.date)}<strong>${esc(nearest.event.title)}</strong></button></div>` : '';

    history.hidden = days.size === 0;
    drawHistory();

    more.innerHTML = fetching ? loading : loadError ? retryMarkup(esc, loadError, 'events')
      : reachedLimit ? '<p class="study-muted">Достигнут предел выдачи расписания.</p>'
      : !complete ? '<button class="ui-button ui-button-outline" type="button" data-more>Загрузить ещё события</button>' : '';
  }

  async function loadEvents({ reset = false, manual = false } = {}) {
    if (!reset && (fetching || complete || reachedLimit || (loadError && !manual))) return;
    const current = ++eventRequest;
    fetching = true;
    loadError = null;
    if (reset) {
      offset = 0;
      complete = false;
      reachedLimit = false;
      frontier = -Infinity;
    }
    drawEvents();
    try {
      for (let page = 0; page < 4; page += 1) {
        const batch = await call(`/api/events?limit=${PAGE_SIZE}&offset=${offset}`);
        if (!active() || current !== eventRequest) return;
        for (const event of batch) events.set(event.id, event);
        offset += batch.length;
        complete = batch.length < PAGE_SIZE;
        reachedLimit = !complete && offset > 10_000;
        if (batch.length) frontier = calendarEventOrder(batch.at(-1));
        if (complete || reachedLimit || monthCovered()) break;
      }
    } catch (error) {
      if (active() && current === eventRequest) loadError = error;
    } finally {
      if (current === eventRequest) {
        fetching = false;
        if (active()) {
          drawEvents();
          if (document.activeElement === more) {
            (more.querySelector('button') ?? history.querySelector('summary')).focus({ preventScroll: true });
          }
        }
      }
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
      if (events.size) drawEvents();
    } catch (error) {
      if (active()) targetFeedback.innerHTML = retryMarkup(esc, error, 'targets');
    }
  }

  function updateTimeLabel() {
    find('[data-time-label]').textContent = form.elements.event_type.value === 'homework'
      ? 'Время сдачи (местное время)' : 'Время урока (местное время)';
  }

  function chooseDate(date, focusDay = false) {
    selectedDate = date;
    drawEvents();
    if (focusDay) grid.querySelector('[aria-pressed="true"]').focus();
    if (!monthCovered()) loadEvents();
  }

  function moveMonth(step) {
    const year = selectedDate.getFullYear();
    const month = selectedDate.getMonth() + step;
    const lastDay = new Date(year, month + 1, 0).getDate();
    return new Date(year, month, Math.min(lastDay, selectedDate.getDate()));
  }

  grid.addEventListener('keydown', (event) => {
    if (!event.target.matches('[data-calendar-day]') || event.altKey || event.ctrlKey || event.metaKey) return;
    const day = selectedDate.getDate();
    const weekday = (selectedDate.getDay() + 6) % 7;
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday };
    if (Object.hasOwn(steps, event.key)) {
      event.preventDefault();
      chooseDate(new Date(selectedDate.getFullYear(), selectedDate.getMonth(), day + steps[event.key]), true);
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      chooseDate(moveMonth(event.key === 'PageUp' ? -1 : 1), true);
    }
  });

  create.addEventListener('click', () => {
    if (busy || editor.open) return;
    editorDateKey = calendarDateKey(selectedDate);
    find('#study-editor-title').textContent = `Новое событие · ${fullDateLabel.format(selectedDate)}`;
    form.reset();
    updateTimeLabel();
    feedback(notice, '');
    form.elements.time.value = '09:00';
    editor.showModal();
    form.elements.title.focus();
  });
  editor.addEventListener('close', () => create.focus());
  editor.addEventListener('cancel', (event) => {
    if (busy) event.preventDefault();
  });
  find('[data-close-editor]').addEventListener('click', () => editor.close());
  form.elements.event_type.addEventListener('change', updateTimeLabel);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy || !editor.open) return;
    try {
      const { time, ...fields } = Object.fromEntries(new FormData(form));
      const payload = eventPayload({ ...fields, date: `${editorDateKey}T${time}` }, targets);
      busy = true;
      fieldset.disabled = true;
      feedback(notice, 'Сохраняем…');
      const saved = await call('/api/events', { method: 'POST', body: JSON.stringify(payload) });
      if (!active()) return;
      events.set(saved.id, saved);
      selectedDate = calendarEventDate(saved) ?? selectedDate;
      drawEvents();
      editor.close();
      feedback(find('[data-calendar-feedback]'), 'Событие добавлено.');
      loadEvents({ reset: true });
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
  grid.closest('.study-calendar').addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.calendarDay) chooseDate(new Date(`${button.dataset.calendarDay}T12:00`), true);
    if (button.dataset.calendarJump) {
      chooseDate(new Date(`${button.dataset.calendarJump}T12:00`));
      find('[data-selected-date]').focus();
    }
    if (button.dataset.calendarMonthStep) chooseDate(moveMonth(Number(button.dataset.calendarMonthStep)));
    if (button.hasAttribute('data-calendar-today')) chooseDate(new Date());
    if (button.dataset.retry === 'targets') loadTargets();
    if (button.dataset.retry === 'events' || button.hasAttribute('data-more')) {
      more.focus({ preventScroll: true });
      loadEvents({ manual: true });
    }
  });
  loadEvents();
  loadTargets();
}
