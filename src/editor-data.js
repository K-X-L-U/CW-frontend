import { calendarDateKey, eventDateInput, httpUrl, localDateToIso } from './study-data.js';

export const validId = (id) => Number.isSafeInteger(id) && id > 0;
const clock = (raw) => eventDateInput({ scheduled_at: raw });

function instant(date, time, original) {
  // A local minute cannot distinguish both sides of a DST fold or encode stored microseconds.
  const input = clock(original);
  if (input && input.date === date && input.time === time) return original;
  const value = localDateToIso(`${date}T${time}`);
  if (!value) throw new Error('Проверьте дату и время в вашем часовом поясе.');
  return value;
}

export function readTimes(type, time) {
  const fullDay = type === 'personal' && time.allDay;
  const start = instant(time.date, fullDay ? '00:00' : time.start, fullDay ? null : time.startIso);
  if (type !== 'lesson') return { start };
  const lastDay = new Date(`${time.date}T12:00`);
  lastDay.setDate(lastDay.getDate() + (time.nextDay ? time.dayOffset || 1 : 0));
  const end = instant(calendarDateKey(lastDay), time.end, time.endIso);
  const duration = (Date.parse(end) - Date.parse(start)) / 60000;
  if (duration <= 0) throw new Error('Окончание урока должно быть позже начала.');
  return { start, end, duration };
}

export function endAfter(time, minutes) {
  const start = instant(time.date, time.start, time.startIso);
  const endIso = new Date(Date.parse(start) + minutes * 60000).toISOString();
  const end = clock(endIso);
  const dayOffset = (Date.parse(end.date) - Date.parse(time.date)) / 86400000;
  return { ...time, end: end.time, endIso, dayOffset, nextDay: dayOffset > 0 };
}

export function initialTime(type, date, duration, item) {
  const input = item && eventDateInput(item);
  const time = {
    date: input?.date || date || calendarDateKey(new Date()),
    start: input?.time || (type === 'homework' ? '23:59' : '10:00'),
    startIso: input?.original, allDay: Boolean(item?.all_day),
  };
  if (type !== 'lesson') return time;
  const end = clock(item?.ends_at);
  if (!end) return endAfter(time, duration);
  const dayOffset = (Date.parse(end.date) - Date.parse(time.date)) / 86400000;
  return { ...time, end: end.time, endIso: end.original, dayOffset, nextDay: dayOffset > 0 };
}

export function isTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const { group_id, match_id, student_ids } = target;
  if (validId(match_id)) return group_id == null && student_ids == null;
  return validId(group_id) && match_id == null
    && (student_ids == null || (Array.isArray(student_ids) && student_ids.length > 0 && student_ids.every(validId)));
}

function link(value) {
  const url = httpUrl(value);
  if (!url) throw new Error('Укажите ссылку с http:// или https:// без логина и пароля.');
  return url;
}

export function buildEvent({ type, title, description, role, time, targets, recurrence, meeting, materials, lessonId, shift }) {
  if (!['lesson', 'homework', 'personal'].includes(type)
    || (role !== 'tutor' && !(role === 'student' && type === 'personal'))) {
    throw new Error('Создание такого события недоступно.');
  }
  const name = title.trim();
  if (!name || name.length > 160 || name.includes('\0')) throw new Error('Введите название до 160 символов.');
  if (description.includes('\0')) throw new Error('Уберите нулевой символ из описания.');
  const { start, end } = readTimes(type, time);
  const event = { event_type: type, title: name, description: description.trim(), recurrence: recurrence ?? null };
  if (type === 'personal') return { ...event, scheduled_at: start, all_day: Boolean(time.allDay) };
  if (!targets?.length || !targets.every(isTarget)) throw new Error('Выберите получателей.');
  event.targets = targets.map(({ match_id, group_id, student_ids }) => match_id
    ? { match_id } : { group_id, ...(student_ids && { student_ids }) });
  event.material_links = [...new Set(materials.split(/\r?\n/).filter((line) => line.trim()).map(link))];
  if (type === 'lesson') {
    event.scheduled_at = start;
    event.ends_at = end;
    event.meeting_link = meeting.trim() ? link(meeting) : null;
    if (shift) event.shift_linked_deadlines = true;
  } else {
    if (lessonId != null && !validId(lessonId)) throw new Error('Выберите урок из списка.');
    event.due_date = start;
    event.lesson_id = lessonId ?? null;
  }
  return event;
}
