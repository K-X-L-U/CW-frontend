import { calendarDateKey, calendarEventDate, calendarMonthDays } from './study-data.js';

export function eventDate(item) {
  return calendarEventDate(item.event_type === 'homework' && item.effective_due_date
    ? { ...item, due_date: item.effective_due_date } : item);
}

export function shiftDay(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12);
}

export function shiftPeriod(date, weekly, count) {
  if (weekly) return shiftDay(date, count * 7);
  const last = new Date(date.getFullYear(), date.getMonth() + count + 1, 0).getDate();
  return new Date(date.getFullYear(), date.getMonth() + count, Math.min(last, date.getDate()), 12);
}

export function calendarRange(date, weekly) {
  const offset = (date.getDay() + 6) % 7;
  const days = weekly ? Array.from({ length: 7 }, (_, index) => shiftDay(date, index - offset)) : calendarMonthDays(date);
  const from = new Date(days[0]);
  const to = shiftDay(days.at(-1), 1);
  from.setHours(0, 0, 0, 0);
  to.setHours(0, 0, 0, 0);
  return { days, from, to };
}

// One pass to deduplicate occurrences, one stable sort, one pass to index days.
export function calendarIndex(items, history = false) {
  const days = new Map();
  const unique = new Map(items.map(item => [item.id, item]));
  const rows = [...unique.values()].map(item => ({ item, date: eventDate(item) }));
  rows.sort((a, b) => ((a.date?.getTime() ?? Infinity) - (b.date?.getTime() ?? Infinity)
    || a.item.id - b.item.id) * (history ? -1 : 1));
  for (const { item, date } of rows) {
    const key = date ? calendarDateKey(date) : '';
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(item);
  }
  return days;
}
export function isPast(item, now) {
  const date = eventDate(item);
  return !date || date < now || ['cancelled', 'completed'].includes(item.status);
}

export function eventSource(item, target) {
  if (item.event_type === 'personal') return 'Личное';
  return item.source_name || target?.name || (item.group_id ? 'Группа №' + item.group_id : 'Личный чат');
}

const shortTime = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });
const shortDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short' });
export function eventTime(item) {
  const date = eventDate(item);
  if (!date) return 'Без даты';
  if (item.all_day) return 'Весь день';
  const start = shortTime.format(date);
  const end = item.ends_at && new Date(item.ends_at);
  if (item.event_type !== 'lesson' || !end || !(end > date)) return start;
  const extra = calendarDateKey(date) === calendarDateKey(end) ? '' : ' ' + shortDate.format(end);
  return start + '–' + shortTime.format(end) + extra;
}

export function dayCaption(date, today = new Date()) {
  if (!date) return 'Без даты';
  if (calendarDateKey(date) === calendarDateKey(today)) return 'Сегодня';
  if (calendarDateKey(date) === calendarDateKey(shiftDay(today, 1))) return 'Завтра';
  return date.toLocaleDateString('ru', { weekday: 'short', day: 'numeric', month: 'long', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}
