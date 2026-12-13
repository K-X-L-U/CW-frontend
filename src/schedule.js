import { calendarDateKey } from './study-data.js';
import { calendarIndex, calendarRange, dayCaption, shiftDay, shiftPeriod } from './schedule-data.js';
import { enhanced, queryEvents } from './event-api.js';
import { eventRows, openEventDetails } from './context-events.js';
import { openEventEditor } from './event-editor.js';
import './schedule.css';

const monthLabel = new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric' });
const fullDay = new Intl.DateTimeFormat('ru', { dateStyle: 'full' });
const labels = { lesson: 'Урок', homework: 'ДЗ', personal: 'Личное' };

function renderDays(days, selected, index, esc) {
  const today = calendarDateKey(new Date());
  return days.map(date => {
    const key = calendarDateKey(date);
    const chosen = key === calendarDateKey(selected);
    const kinds = [...new Set((index.get(key) || []).map(item => item.event_type))];
    const label = [fullDay.format(date), ...kinds.map(kind => labels[kind])].join(', ');
    return `<button class="schedule-date${date.getMonth() === selected.getMonth() ? '' : ' is-adjacent'}"
      data-date="${key}" tabindex="${chosen ? 0 : -1}" aria-pressed="${chosen}"
      aria-label="${esc(label)}" ${key === today ? 'aria-current="date"' : ''}>
      <span>${date.getDate()}</span>
      <span class="schedule-marks">${kinds.map(kind => `<i class="day-mark ${kind}"></i>`).join('')}</span>
    </button>`;
  }).join('');
}

function navigation(zone, signal, move, toggle) {
  let start;
  zone.addEventListener('pointerdown', event => {
    start = !event.isPrimary || event.pointerType === 'mouse' ? null : { x: event.clientX, y: event.clientY, id: event.pointerId };
  }, { signal });
  zone.addEventListener('pointercancel', () => { start = null; }, { signal });
  zone.addEventListener('pointerup', event => {
    if (start?.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    start = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 46) return;
    if (Math.abs(dx) > Math.abs(dy) * 1.4) move(dx < 0 ? 1 : -1);
    else if (Math.abs(dy) > Math.abs(dx) * 1.4) toggle(dy < 0);
    else return;
    const suppress = click => {
      if (click.detail) { click.stopPropagation(); click.preventDefault(); }
    };
    zone.addEventListener('click', suppress, { once: true, capture: true, signal });
    setTimeout(() => zone.removeEventListener('click', suppress, true), 350);
  }, { signal });
}

export function mountSchedule(root, options) {
  const { signal, esc, user } = options;
  root.innerHTML = `<div class="schedule">
    <section class="schedule-calendar" aria-label="Календарь">
      <div class="schedule-bar">
        <h2 aria-live="polite"></h2>
        <div>
          <button type="button" class="ui-icon-button" data-step="-1" aria-label="Назад по календарю">‹</button>
          <button type="button" class="ui-button ui-button-outline" data-today>Сегодня</button>
          <button type="button" class="ui-icon-button" data-step="1" aria-label="Вперёд по календарю">›</button>
        </div>
      </div>
      <div class="schedule-zone">
        <div class="schedule-weekdays" aria-hidden="true">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(label => '<span>' + label + '</span>').join('')}</div>
        <div class="schedule-grid" role="group" aria-label="Выбор дня"></div>
      </div>
      <button class="schedule-toggle" type="button" aria-expanded="true"></button>
      <div class="schedule-legend">${Object.entries(labels).map(([kind, label]) => `<span><i class="day-mark ${kind}"></i>${label}</span>`).join('')}</div>
    </section>
    <section class="agenda schedule-day" aria-label="События дня">
      <div class="agenda-header"><div><p></p><h3 aria-live="polite"></h3></div>
        <button type="button" class="agenda-add" data-add aria-label="Добавить событие">+</button>
      </div>
      <div data-rows></div><div role="status"></div>
      <button class="agenda-action" type="button" data-refresh hidden>Повторить загрузку</button>
    </section>
  </div>`;
  const find = selector => root.querySelector(selector);
  const grid = find('.schedule-grid');
  const rows = find('[data-rows]');
  const motion = matchMedia('(prefers-reduced-motion: no-preference)');
  const status = find('[role=status]');
  const retry = find('[data-refresh]');
  const toggleButton = find('.schedule-toggle');
  let selected = new Date();
  let weekly = false;
  let index = new Map();
  let loaded = '';
  let current;
  let gridMotion;
  let lastAgenda;
  function paint(focus) {
    const key = calendarDateKey(selected);
    const { days } = calendarRange(selected, weekly);
    const previousStart = grid.firstElementChild?.dataset.date;
    const previousDate = grid.querySelector('[aria-pressed=true]')?.dataset.date;
    const start = calendarDateKey(days[0]);
    const resizing = previousStart && (grid.childElementCount === 7) !== weekly;
    const height = motion.matches && resizing ? grid.offsetHeight : 0;
    const month = monthLabel.format(selected);
    find('h2').textContent = month[0].toLocaleUpperCase('ru') + month.slice(1);
    toggleButton.textContent = weekly ? 'Развернуть месяц ⌄' : 'Свернуть до недели ⌃';
    toggleButton.setAttribute('aria-expanded', String(!weekly));
    grid.innerHTML = renderDays(days, selected, index, esc);
    const chosen = grid.querySelector('[aria-pressed=true]');
    if (focus) chosen.focus({ preventScroll: true });
    if (motion.matches && previousStart && (resizing || previousStart !== start)) {
      gridMotion?.cancel();
      const offset = start > previousStart ? 18 : -18;
      const frames = resizing
        ? [{ height: height + 'px' }, { height: grid.offsetHeight + 'px' }]
        : [{ opacity: .4, transform: `translateX(${offset}px)` }, { opacity: 1, transform: 'none' }];
      gridMotion = grid.animate(frames, { duration: 230, easing: 'ease-out' });
    }
    if (motion.matches && previousDate && previousDate !== key) {
      chosen.firstElementChild.animate([{ transform: 'scale(.8)' }, { transform: 'scale(1)' }],
        { duration: 180, easing: 'ease-out' });
    }
    const caption = dayCaption(selected);
    find('.agenda-header p').textContent = ['Сегодня', 'Завтра'].includes(caption)
      ? caption : selected.toLocaleDateString('ru', { weekday: 'long' });
    find('h3').textContent = selected.toLocaleDateString('ru', { day: 'numeric', month: 'long' });
    rows.innerHTML = index.has(key) ? eventRows(index.get(key), options)
      : loaded ? '<p class="schedule-empty">На этот день событий нет.</p>' : '';
    if (!loaded) return;
    if (!index.has(key)) {
      const next = days.find(day => calendarDateKey(day) > key && index.has(calendarDateKey(day)));
      if (next) {
        const link = document.createElement('button');
        link.type = 'button';
        link.className = 'agenda-action schedule-next';
        link.dataset.date = calendarDateKey(next);
        link.textContent = 'Ближайшее событие · ' + next.toLocaleDateString('ru', { day: 'numeric', month: 'long' }) + ' →';
        rows.append(link);
      }
    }
    if (motion.matches && lastAgenda !== key) {
      rows.animate([{ opacity: 0, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }],
        { duration: 190, easing: 'ease-out' });
    }
    lastAgenda = key;
  }
  async function show(date, focus = false, force = false) {
    selected = date;
    const { from, to } = calendarRange(selected, weekly);
    const key = enhanced(user) ? from.toISOString() + to.toISOString() : 'legacy';
    if (!force && key === loaded) return paint(focus);
    current?.abort();
    current = new AbortController();
    const lifetime = AbortSignal.any([signal, current.signal]);
    const deadline = AbortSignal.any([lifetime, AbortSignal.timeout(30000)]);
    retry.hidden = true;
    loaded = '';
    index = new Map();
    paint(focus);
    status.textContent = 'Загружаем расписание…';
    try {
      const items = [];
      const cursors = new Set();
      let cursor;
      do {
        const page = await queryEvents({ ...options, signal: deadline }, { view: 'calendar', from, to, cursor });
        deadline.throwIfAborted();
        items.push(...page.items);
        cursor = page.next_cursor;
        if (cursors.has(cursor) || cursors.size >= 100) throw new Error('Не удалось получить весь период. Откройте неделю.');
        cursors.add(cursor);
      } while (cursor);
      index = calendarIndex(items.filter(item => item.status !== 'cancelled'));
      loaded = key;
      status.textContent = '';
      paint(grid.contains(document.activeElement));
    } catch (error) {
      if (lifetime.aborted) return;
      status.textContent = error.message;
      retry.hidden = false;
    }
  }
  const refresh = () => show(selected, false, true);
  const move = step => show(shiftPeriod(selected, weekly, step));
  const toggle = next => { weekly = next; void show(selected); };
  navigation(find('.schedule-zone'), signal, move, toggle);
  grid.addEventListener('keydown', event => {
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (!delta) return;
    event.preventDefault();
    void show(shiftDay(selected, delta), true);
  }, { signal });
  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const { step, date, eventId } = button.dataset;
    if (step) void move(Number(step));
    if (date) void show(new Date(date + 'T12:00'), true);
    if (button === toggleButton) toggle(!weekly);
    if (button === retry) void refresh();
    if (button.hasAttribute('data-today')) void show(new Date(), false, true);
    if (button.hasAttribute('data-add')) openEventEditor({
      ...options, date: calendarDateKey(selected), trigger: button, onSaved: refresh,
    });
    if (eventId) openEventDetails({ ...options, id: Number(eventId), trigger: button, onChange: refresh });
  }, { signal });
  void show(selected);
  return () => current?.abort();
}
