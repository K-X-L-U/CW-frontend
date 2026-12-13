import { calendarDateKey, calendarMonthDays, eventDateInput } from './study-data.js';
import { endAfter, readTimes } from './editor-data.js';
import { week } from './editor-repeat.js';

const dayLabel = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric' });
const monthLabel = new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric' });
const durations = [30, 45, 60, 90, 120];
const asDate = (day) => new Date(`${day}T12:00`);

export function dateSummary(type, time) {
  const day = dayLabel.format(asDate(time.date));
  if (type === 'personal' && time.allDay) return `${day} · Весь день`;
  const plus = time.nextDay ? ` (+${time.dayOffset || 1} дн.)` : '';
  return `${day} · ${time.start}` + (type === 'lesson' ? `–${time.end}${plus}` : '');
}

function drawCalendar(host, view, chosen) {
  const today = calendarDateKey(new Date());
  host.querySelector('[data-month]').textContent = monthLabel.format(view);
  const sameMonth = asDate(chosen).getMonth() === view.getMonth() && asDate(chosen).getFullYear() === view.getFullYear();
  const focus = sameMonth ? chosen : calendarDateKey(view);
  host.querySelector('[data-dates]').innerHTML = calendarMonthDays(view).map((day) => {
    const key = calendarDateKey(day);
    return `<button type="button" data-day="${key}" aria-label="${dayLabel.format(day)}"
      class="${day.getMonth() === view.getMonth() ? '' : 'is-adjacent'}" tabindex="${key === focus ? 0 : -1}"
      aria-pressed="${key === chosen}" ${key === today ? 'aria-current="date"' : ''}>${day.getDate()}</button>`;
  }).join('');
}

function pickerMarkup(type) {
  const label = { lesson: 'Начало', homework: 'Сдать до', personal: 'Время' }[type];
  return `<div class="ee-popover ee-stack">
    <div class="ee-month">
      <strong data-month aria-live="polite"></strong>
      <button type="button" data-step="-1" class="ui-icon-button" aria-label="Предыдущий месяц">‹</button>
      <button type="button" data-step="1" class="ui-icon-button" aria-label="Следующий месяц">›</button>
    </div>
    <div>
      <div class="ee-days" aria-hidden="true">${week.map((day) => `<span>${day}</span>`).join('')}</div>
      <div class="ee-days" data-dates role="group" aria-label="Выберите день"></div>
    </div>
    <div class="ee-quick">
      <button type="button" data-add="0">Сегодня</button>
      <button type="button" data-add="1">Завтра</button>
      <button type="button" data-add="7">Через неделю</button>
    </div>
    ${type === 'personal' ? '<label class="ee-check"><input type="checkbox" data-all-day>Весь день</label>' : ''}
    <div class="ee-pair">
      <label>${label}<input type="time" data-start></label>
      ${type === 'lesson' ? '<label>Окончание<input type="time" data-end></label>' : ''}
    </div>
    ${type === 'lesson' ? `<label class="ee-check"><input type="checkbox" data-next>Окончание на следующий день</label>
      <div class="ee-quick" role="group" aria-label="Длительность урока в минутах">
        ${durations.map((value) => `<button type="button" data-min="${value}">${value} мин</button>`).join('')}
      </div>` : ''}
    ${type === 'homework' ? '<button type="button" class="ui-button ui-button-outline" data-upcoming disabled>К следующему занятию</button>' : ''}
    <div role="alert" class="ee-error"></div>
    <div class="ee-actions">
      <button type="button" class="ui-button ui-button-outline" data-return>Отмена</button>
      <button type="button" class="ui-button ui-button-primary" data-apply>Готово</button>
    </div>
  </div>`;
}

export function pickTime({ sheet, form, trigger, title, type, time, nextLesson, onApply, onClose }) {
  const life = new AbortController();
  const { signal } = life;
  sheet.signal.addEventListener('abort', () => life.abort(), { signal });
  const host = document.createElement('section');
  host.className = 'ee-picker';
  host.innerHTML = pickerMarkup(type);
  const oldTop = sheet.body.scrollTop;
  form.inert = true;
  sheet.body.append(host);
  const desktop = window.matchMedia('(min-width: 701px)');
  const syncHeader = () => { sheet.dialog.querySelector('.tm-sheet-head').inert = desktop.matches; };
  desktop.addEventListener('change', syncHeader, { signal });
  syncHeader();
  host.setAttribute('aria-label', type === 'homework' ? 'Срок сдачи' : 'Дата и время');
  sheet.setTitle(type === 'homework' ? 'Срок сдачи' : 'Дата и время');
  sheet.body.scrollTop = 0;
  const find = (selector) => host.querySelector(selector);
  const start = find('[data-start]');
  const end = find('[data-end]');
  const upcoming = find('[data-upcoming]');
  const feedback = find('[role=alert]');
  let draft = { ...time };
  let view = asDate(draft.date);
  let duration = readTimes(type, time).duration;
  function paint(focusDay = false) {
    drawCalendar(host, view, draft.date);
    if (focusDay) find('[data-day][tabindex="0"]').focus({ preventScroll: true });
    start.value = draft.start;
    if (end) {
      end.value = draft.end;
      find('[data-next]').checked = draft.nextDay;
      for (const button of host.querySelectorAll('[data-min]')) {
        button.setAttribute('aria-pressed', String(Number(button.dataset.min) === duration));
      }
    }
    if (type === 'personal') {
      find('[data-all-day]').checked = draft.allDay;
      start.parentElement.hidden = draft.allDay;
    }
  }
  function close() {
    life.abort();
    host.remove();
    sheet.dialog.querySelector('.tm-sheet-head').inert = false;
    form.inert = false;
    sheet.setTitle(title);
    sheet.body.scrollTop = oldTop;
    trigger.focus({ preventScroll: true });
    onClose();
    return true;
  }
  function updateNext() {
    if (!upcoming) return;
    const next = nextLesson();
    const available = next && Date.parse(next.scheduled_at) > Date.now();
    upcoming.disabled = !available;
    upcoming.title = available ? next.title : 'Выберите получателей с предстоящим занятием';
  }
  const update = (fn) => {
    feedback.textContent = '';
    try {
      fn();
    } catch (error) {
      feedback.textContent = error.message;
    }
  };
  function choose(date) {
    const updated = { ...draft, date: calendarDateKey(date) };
    draft = end ? endAfter(updated, duration) : updated;
    view = date;
    paint(true);
  }
  host.addEventListener('change', ({ target }) => update(() => {
    draft.start = start.value;
    if (end) {
      if (target === start) draft = endAfter(draft, duration);
      else {
        draft.end = end.value;
        draft.nextDay = find('[data-next]').checked;
        if (target.matches('[data-next]')) draft.dayOffset = Number(draft.nextDay);
        duration = readTimes(type, draft).duration;
      }
    }
    if (type === 'personal') draft.allDay = find('[data-all-day]').checked;
    paint();
  }), { signal });
  host.addEventListener('keydown', (event) => {
    const delta = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (!delta || !event.target.matches('[data-day]')) return;
    event.preventDefault();
    const date = asDate(event.target.dataset.day);
    date.setDate(date.getDate() + delta);
    update(() => choose(date));
  }, { signal });
  host.addEventListener('click', (event) => update(() => {
    if (event.target === host) return close();
    const button = event.target.closest('button');
    if (!button) return;
    const { day, step, add, min } = button.dataset;
    if (step) {
      view = new Date(view.getFullYear(), view.getMonth() + Number(step), 1);
      drawCalendar(host, view, draft.date);
    }
    if (day) choose(asDate(day));
    if (add !== undefined) {
      const now = new Date();
      now.setDate(now.getDate() + Number(add));
      choose(now);
    }
    if (min) {
      duration = Number(min);
      draft = endAfter(draft, duration);
      paint();
    }
    if (button === upcoming) {
      updateNext();
      if (upcoming.disabled) return;
      const next = eventDateInput(nextLesson());
      draft = { date: next.date, start: next.time, startIso: next.original };
      view = asDate(next.date);
      paint();
    }
    if (button.hasAttribute('data-return')) close();
    if (button.hasAttribute('data-apply')) {
      draft.start = start.value;
      if (end) draft.end = end.value;
      readTimes(type, draft);
      onApply(draft);
      close();
    }
  }), { signal });
  updateNext();
  paint(true);
  return { close, updateNext };
}
