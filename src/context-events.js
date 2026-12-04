import { calendarDateKey, calendarEventDate, calendarMonthDays, eventDateInput, eventPayload, eventUpdatePayload, httpUrl } from './study-data.js';
import { canManageContextEvent, createEventCancellation, loadContextEventPage, splitContextEventsByTime } from './context-events-data.js';
import './context-events.css';

const dateLabel = new Intl.DateTimeFormat('ru', { dateStyle: 'full' });
const monthLabel = new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric' });
const timeLabel = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });
const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
let dialogNumber = 0;

export function openContextEvents({ request, esc, target, view, trigger, signal }) {
  if (signal?.aborted || !['group', 'match'].includes(target.kind)) return;
  const id = Number(target.id);
  if (!Number.isSafeInteger(id) || id < 1) return;

  const targetField = target.kind === 'group' ? 'group_id' : 'match_id';
  const recipient = target.kind === 'group' ? `Группа «${target.name}»` : target.name;
  const key = `${target.kind}:${id}`;
  const context = { ...target, id };
  const uid = `context-events-${++dialogNumber}`;
  const lifetime = new AbortController();
  const dialog = document.createElement('dialog');
  dialog.className = 'context-events';
  dialog.setAttribute('aria-labelledby', `${uid}-title`);
  dialog.innerHTML = `<header class="context-events-header">
    <div><h2 id="${uid}-title" data-title tabindex="-1"></h2>
      <p>${esc(recipient)}</p></div>
    <button type="button" class="ui-icon-button" data-close aria-label="Закрыть">×</button>
  </header>
  <div class="context-events-body">
    <p data-success role="status"></p>
    <p data-schedule-error role="alert"></p>
    <section data-schedule hidden>
      <div class="context-events-toolbar">
        <h3 data-month aria-live="polite"></h3>
        <div>
          <button type="button" class="ui-icon-button" data-month-step="-1" aria-label="Предыдущий месяц">‹</button>
          <button type="button" class="ui-button ui-button-outline" data-today>Сегодня</button>
          <button type="button" class="ui-icon-button" data-month-step="1" aria-label="Следующий месяц">›</button>
        </div>
      </div>
      <div class="context-events-grid" aria-hidden="true">${weekdays.map((day) => `<span>${day}</span>`).join('')}</div>
      <div class="context-events-grid" data-days role="group" aria-label="Дни месяца"></div>
      <div class="context-events-toolbar context-events-selected">
        <h3 data-selected aria-live="polite" tabindex="-1"></h3>
        ${target.canCreate ? '<button type="button" class="ui-button ui-button-primary" data-create>Новое событие</button>' : ''}
      </div>
      <p data-loading role="status"></p>
      <button type="button" class="ui-button ui-button-outline" data-retry hidden>Повторить загрузку</button>
      <div data-events></div>
      <div data-nearest></div>
      <details data-history hidden><summary>Все события</summary><div data-history-events></div></details>
    </section>
    ${target.canCreate ? `<form data-form hidden>
      <fieldset>
        <div data-date-field>
          <label for="${uid}-date">Дата</label>
          <input id="${uid}-date" name="date" type="date" required>
        </div>
        <p data-form-date hidden></p>
        <label for="${uid}-name">Название</label>
        <input id="${uid}-name" name="title" maxlength="160" required>
        <label for="${uid}-type">Тип</label>
        <select id="${uid}-type" name="event_type">
          <option value="lesson">Урок</option>
          <option value="homework">Домашнее задание</option>
        </select>
        <label for="${uid}-time" data-time-label></label>
        <input id="${uid}-time" name="time" type="time" required>
        <label for="${uid}-link">Ссылка на материалы (необязательно)</label>
        <input id="${uid}-link" name="resource" type="url" maxlength="2048">
        <div class="context-events-actions">
          <button type="submit" class="ui-button ui-button-primary">Добавить событие</button>
          <button type="button" class="ui-button ui-button-outline" data-cancel>Отмена</button>
        </div>
      </fieldset>
      <p class="context-events-feedback" data-feedback role="status"></p>
    </form>
    <section class="context-events-cancellation" data-cancellation hidden>
      <p>Отменить событие «<strong data-cancellation-title></strong>»?</p>
      <div class="context-events-actions">
        <button type="button" class="ui-button ui-button-outline" data-keep-event>Оставить событие</button>
        <button type="button" class="ui-button ui-button-primary" data-confirm-cancellation>Отменить событие</button>
      </div>
      <p class="context-events-feedback" data-cancellation-feedback role="status"></p>
    </section>` : ''}
  </div>`;

  const find = (selector) => dialog.querySelector(selector);
  const title = find('[data-title]');
  const body = find('.context-events-body');
  const schedule = find('[data-schedule]');
  const form = find('[data-form]');
  const closeButton = find('[data-close]');
  const grid = find('[data-days]');
  const history = find('[data-history]');
  const retry = find('[data-retry]');
  const loading = find('[data-loading]');
  const selectedLabel = find('[data-selected]');
  const events = new Map();
  const cancellation = createEventCancellation(request, events, lifetime.signal);
  const confirmation = find('[data-cancellation]');
  const keepEvent = find('[data-keep-event]');
  const confirmCancellation = find('[data-confirm-cancellation]');
  const cancellationFeedback = find('[data-cancellation-feedback]');
  const unavailableEvents = new Set();
  const submit = form?.querySelector('[type=submit]');
  const back = form?.querySelector('[data-cancel]');
  let selectedDate = new Date();
  let offset = 0;
  let previousPage = '';
  let fetching = false;
  let complete = false;
  let saving = false;
  let fixedDate = '';
  let editing = null;
  let actionList = null;

  function cleanup() {
    if (lifetime.signal.aborted) return;
    lifetime.abort();
    signal?.removeEventListener('abort', cleanup);
    if (dialog.open) dialog.close();
    dialog.remove();
    if (!signal?.aborted && trigger?.isConnected) trigger.focus({ preventScroll: true });
  }

  function rowsByDay() {
    const dayRows = new Map();
    const rows = [...events.values()].map((item) => ({ item, date: calendarEventDate(item) }));
    rows.sort((a, b) => (a.date?.getTime() ?? Infinity) - (b.date?.getTime() ?? Infinity) || a.item.id - b.item.id);
    for (const row of rows) {
      const day = row.date ? calendarDateKey(row.date) : '';
      if (!dayRows.has(day)) dayRows.set(day, []);
      dayRows.get(day).push(row);
    }
    return dayRows;
  }

  function canManage(item) {
    return complete && !fetching && !unavailableEvents.has(item?.id) && canManageContextEvent(context, item);
  }

  function eventList(rows) {
    return `<ul class="context-events-list">${rows.map(({ item, date }) => {
      const homework = item.event_type === 'homework';
      const link = httpUrl(item.resource_link);
      return `<li>
        ${date ? `<time datetime="${date.toISOString()}">${timeLabel.format(date)}</time>` : ''}
        <div><small>${homework ? 'Домашнее задание' : 'Урок'}</small>
          <strong>${esc(item.title)}</strong>
          ${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">Материалы <span aria-hidden="true">↗</span></a>` : ''}
          ${canManage(item) ? `
            <div class="context-events-row-actions">
              <button type="button" class="ui-button ui-button-outline" data-edit-event="${item.id}"
                aria-label="Изменить: ${esc(item.title)}">Изменить</button>
              <button type="button" class="ui-button ui-button-outline" data-cancel-event="${item.id}"
                aria-label="Отменить событие: ${esc(item.title)}">Отменить событие</button>
            </div>` : ''}
        </div>
      </li>`;
    }).join('')}</ul>`;
  }

  function drawHistory(dayRows, { upcoming, past }) {
    if (!history.open) return;
    const groups = [
      ['Предстоящие', upcoming],
      ['Прошедшие', past],
      ['Без даты', dayRows.has('') ? [['', dayRows.get('')]] : []],
    ];
    find('[data-history-events]').innerHTML = groups.filter(([, days]) => days.length)
      .map(([label, days]) => `<section><h4>${label}</h4>${days.map(([day, rows]) =>
        `${day ? `<button type="button" class="ui-button ui-button-outline" data-jump="${day}">${dateLabel.format(rows[0].date)}</button>` : ''}
        ${eventList(rows)}`).join('')}</section>`).join('');
  }

  function drawSchedule(focusDay = false) {
    const selected = calendarDateKey(selectedDate);
    const now = new Date();
    const today = calendarDateKey(now);
    const dayRows = rowsByDay();
    const month = monthLabel.format(selectedDate);
    find('[data-month]').textContent = month[0].toLocaleUpperCase('ru') + month.slice(1);
    selectedLabel.textContent = dateLabel.format(selectedDate);
    focusDay ||= grid.contains(document.activeElement);
    grid.innerHTML = calendarMonthDays(selectedDate).map((date) => {
      const day = calendarDateKey(date);
      const hasEvents = dayRows.has(day);
      return `<button type="button" data-day="${day}" tabindex="${day === selected ? 0 : -1}"
        aria-pressed="${day === selected}" ${day === today ? 'aria-current="date"' : ''}
        class="${date.getMonth() === selectedDate.getMonth() ? '' : 'is-adjacent'}"
        aria-label="${esc(dateLabel.format(date))}${hasEvents ? ', есть события' : ''}">
        ${date.getDate()}${hasEvents ? '<span aria-hidden="true">•</span>' : ''}
      </button>`;
    }).join('');
    if (focusDay) grid.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
    const rows = dayRows.get(selected);
    find('[data-events]').innerHTML = rows ? eventList(rows) : complete ? '<p>На этот день событий нет.</p>' : '';
    const eventTimes = splitContextEventsByTime(dayRows, now);
    const [nearestDay, nearestRows] = eventTimes.upcoming[0] ?? [];
    const nearest = find('[data-nearest]');
    const restoreNearestFocus = nearest.contains(document.activeElement);
    nearest.innerHTML = complete && nearestDay && nearestDay !== selected
      ? `<button type="button" class="ui-button ui-button-outline context-events-nearest" data-jump="${nearestDay}">
          <span>Ближайшее событие</span>
          <strong>${esc(nearestRows[0].item.title)}</strong>
          <time datetime="${nearestRows[0].date.toISOString()}">${dateLabel.format(nearestRows[0].date)}
            · ${timeLabel.format(nearestRows[0].date)}</time>
        </button>`
      : '';
    if (restoreNearestFocus) (nearest.querySelector('button') ?? selectedLabel).focus({ preventScroll: true });
    history.hidden = events.size === 0;
    drawHistory(dayRows, eventTimes);
  }

  async function loadEvents() {
    if (fetching || complete) return;
    fetching = true;
    if (document.activeElement === retry) selectedLabel.focus({ preventScroll: true });
    retry.hidden = true;
    loading.textContent = 'Загружаем расписание…';
    try {
      while (!complete && !lifetime.signal.aborted) {
        const page = await loadContextEventPage(request, targetField, id, offset, previousPage, lifetime.signal);
        if (lifetime.signal.aborted) return;
        for (const item of page.items) events.set(item.id, item);
        offset = page.offset;
        previousPage = page.signature;
        complete = page.complete;
      }
      loading.textContent = '';
    } catch (error) {
      if (lifetime.signal.aborted) return;
      loading.textContent = error.message || 'Не удалось загрузить расписание.';
      retry.hidden = false;
    } finally {
      fetching = false;
      if (!lifetime.signal.aborted && !schedule.hidden) drawSchedule();
    }
  }

  function showSchedule() {
    editing = null;
    if (confirmation) confirmation.hidden = true;
    if (form) form.hidden = true;
    schedule.hidden = false;
    title.textContent = 'Расписание';
    body.scrollTop = 0;
    drawSchedule();
    if (dialog.open) title.focus();
    loadEvents();
  }

  function showEditor({ date = null, item = null } = {}) {
    if (!form) return;
    editing = item;
    title.textContent = item ? 'Изменить событие' : 'Новое событие';
    submit.textContent = item ? 'Сохранить изменения' : 'Добавить событие';
    back.textContent = item ? 'Назад к расписанию' : 'Отмена';
    fixedDate = date ? calendarDateKey(date) : '';
    form.reset();
    const stored = item ? eventDateInput(item) : null;
    form.elements.date.value = stored?.date || fixedDate || calendarDateKey(selectedDate);
    form.elements.date.disabled = Boolean(fixedDate);
    if (item) {
      form.elements.title.value = item.title;
      form.elements.event_type.value = item.event_type;
      form.elements.resource.value = item.resource_link ?? '';
      form.elements.time.value = stored?.time ?? '';
    }
    find('[data-date-field]').hidden = Boolean(fixedDate);
    const formDate = find('[data-form-date]');
    formDate.hidden = !fixedDate;
    formDate.textContent = date ? dateLabel.format(date) : '';
    find('[data-feedback]').textContent = '';
    find('[data-success]').textContent = '';
    find('[data-schedule-error]').textContent = '';
    updateTimeLabel();
    schedule.hidden = true;
    form.hidden = false;
    body.scrollTop = 0;
    if (dialog.open) form.elements.title.focus({ preventScroll: true });
  }

  function returnToEvent(eventId, action) {
    showSchedule();
    (actionList?.querySelector(`[data-${action}-event="${eventId}"]`) ?? selectedLabel).focus();
    actionList = null;
  }

  function showCancellation(item) {
    cancellation.select(item);
    title.textContent = 'Отмена события';
    find('[data-cancellation-title]').textContent = item.title;
    cancellationFeedback.textContent = '';
    find('[data-success]').textContent = '';
    find('[data-schedule-error]').textContent = '';
    schedule.hidden = true;
    confirmation.hidden = false;
    body.scrollTop = 0;
    keepEvent.focus();
  }

  function leaveCancellation() {
    const item = cancellation.item;
    if (cancellation.dismiss()) returnToEvent(item.id, 'cancel');
  }

  async function submitCancellation() {
    const item = cancellation.item;
    if (!item || cancellation.pending || !canManage(item)) return;
    keepEvent.disabled = confirmCancellation.disabled = true;
    cancellationFeedback.textContent = 'Отменяем событие…';
    try {
      if (await cancellation.confirm() && !lifetime.signal.aborted) {
        actionList = null;
        showSchedule();
        find('[data-success]').textContent = 'Событие отменено.';
      }
    } catch (error) {
      if (!lifetime.signal.aborted && !recoverUnavailableEvent(error, item)) {
        cancellationFeedback.textContent = error.message || 'Не удалось отменить событие. Попробуйте ещё раз.';
      }
    } finally {
      if (!lifetime.signal.aborted) {
        keepEvent.disabled = confirmCancellation.disabled = false;
        if (!confirmation.hidden) keepEvent.focus();
      }
    }
  }

  function recoverUnavailableEvent(error, item) {
    if (error.status !== 403 && error.status !== 404) return false;
    unavailableEvents.add(item.id);
    events.clear();
    offset = 0;
    previousPage = '';
    complete = false;
    actionList = null;
    cancellation.dismiss();
    showSchedule();
    find('[data-schedule-error]').textContent = error.status === 403
      ? 'У вас больше нет права управлять этим событием.'
      : 'Событие больше недоступно.';
    return true;
  }

  function moveMonth(step) {
    const first = new Date(selectedDate.getFullYear(), selectedDate.getMonth() + step, 1);
    const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    first.setDate(Math.min(selectedDate.getDate(), lastDay));
    return first;
  }

  function updateTimeLabel() {
    find('[data-time-label]').textContent = form.elements.event_type.value === 'homework'
      ? 'Время сдачи (местное время)' : 'Время урока (местное время)';
  }

  grid.addEventListener('keydown', (event) => {
    if (!event.target.matches('[data-day]') || event.altKey || event.ctrlKey || event.metaKey) return;
    const weekday = (selectedDate.getDay() + 6) % 7;
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday };
    if (Object.hasOwn(steps, event.key)) {
      selectedDate.setDate(selectedDate.getDate() + steps[event.key]);
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      selectedDate = moveMonth(event.key === 'PageUp' ? -1 : 1);
    } else return;
    event.preventDefault();
    drawSchedule(true);
  });

  dialog.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button === closeButton) {
      cleanup();
      return;
    }
    if (!button || saving || cancellation.pending) return;
    if (button === keepEvent) leaveCancellation();
    if (button === confirmCancellation) void submitCancellation();
    if (button === retry) loadEvents();
    if (button.hasAttribute('data-create')) showEditor({ date: selectedDate });
    if (button.dataset.editEvent || button.dataset.cancelEvent) {
      const item = events.get(Number(button.dataset.editEvent || button.dataset.cancelEvent));
      if (canManage(item)) {
        actionList = history.contains(button) ? history : find('[data-events]');
        if (button.dataset.editEvent) showEditor({ item });
        else showCancellation(item);
      }
    }
    if (button === back) {
      if (editing) {
        returnToEvent(editing.id, 'edit');
      } else if (fixedDate) {
        showSchedule();
        find('[data-create]').focus();
      } else cleanup();
    }
    if (button.dataset.day || button.dataset.jump) {
      selectedDate = new Date(`${button.dataset.day || button.dataset.jump}T12:00`);
      drawSchedule(Boolean(button.dataset.day));
      if (button.dataset.jump) selectedLabel.focus();
    }
    if (button.dataset.monthStep || button.hasAttribute('data-today')) {
      selectedDate = button.dataset.monthStep ? moveMonth(Number(button.dataset.monthStep)) : new Date();
      drawSchedule();
    }
  });

  history.addEventListener('toggle', () => {
    if (!history.open) return;
    const dayRows = rowsByDay();
    drawHistory(dayRows, splitContextEventsByTime(dayRows, new Date()));
  });
  form?.elements.event_type.addEventListener('change', updateTimeLabel);
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving || cancellation.pending || lifetime.signal.aborted || form.hidden) return;
    const feedback = find('[data-feedback]');
    const fieldset = form.querySelector('fieldset');
    const current = editing;
    try {
      const { time, date, ...values } = Object.fromEntries(new FormData(form));
      const fields = { ...values, date: `${fixedDate || date}T${time}` };
      const payload = current
        ? eventUpdatePayload(fields, current)
        : eventPayload({ ...fields, target: key }, [{ key, [targetField]: id }]);
      const submittedDate = calendarEventDate(payload);
      saving = true;
      fieldset.disabled = true;
      feedback.textContent = 'Сохраняем событие…';
      const path = current ? `/api/events/${current.id}` : '/api/events';
      const saved = await request(path, {
        method: current ? 'PUT' : 'POST', body: JSON.stringify(payload), signal: lifetime.signal,
      });
      if (lifetime.signal.aborted) return;
      events.set(saved.id, saved);
      selectedDate = calendarEventDate(saved) || submittedDate;
      showSchedule();
      find('[data-success]').textContent = current ? 'Изменения сохранены.' : 'Событие добавлено.';
    } catch (error) {
      if (!lifetime.signal.aborted && !(current && recoverUnavailableEvent(error, current))) {
        feedback.textContent = error.message || 'Не удалось сохранить событие.';
      }
    } finally {
      if (!lifetime.signal.aborted) {
        if (saving) {
          fieldset.disabled = false;
          if (!form.hidden) submit.focus();
        }
        saving = false;
      }
    }
  });

  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (cancellation.item) leaveCancellation();
    else cleanup();
  });
  dialog.addEventListener('close', cleanup);
  signal?.addEventListener('abort', cleanup, { once: true });
  document.body.append(dialog);
  if (view === 'create' && target.canCreate) showEditor();
  else showSchedule();
  dialog.showModal();
  (form && !form.hidden ? form.elements.title : title).focus();
  return cleanup;
}
