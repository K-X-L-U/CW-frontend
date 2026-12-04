export function matchName(match) {
  const role = match.role === 'student' ? 'Ученик' : 'Преподаватель';
  return match.display_name?.trim() || `${role} #${match.user_id}`;
}

export function eventTargets(user, groups, matches) {
  const owned = user.role === 'tutor' ? groups.filter((group) => group.tutor_id === user.user_id) : [];
  return [
    ...owned.map((group) => ({ key: `group:${group.id}`, group_id: group.id, label: `Группа · ${group.name}` })),
    ...matches.map((match) => ({ key: `match:${match.id}`, match_id: match.id, label: `Личный мэтч · ${matchName(match)}` })),
  ];
}

export function httpUrl(value) {
  const text = String(value || '').trim();
  const authority = /^https?:\/\/([^/?#]+)/i.exec(text)?.[1];
  if (!authority || authority.includes('@') || /[\\\p{Cc}]/u.test(text)) return null;
  try {
    const url = new URL(text);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function localDateToIso(value) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value || '');
  if (!parts) return null;
  const [year, month, day, hour, minute] = parts.slice(1).map(Number);
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.getFullYear() !== year || date.getMonth() + 1 !== month
    || date.getDate() !== day || date.getHours() !== hour || date.getMinutes() !== minute) return null;
  return date.toISOString();
}

function eventFields(fields, preservedDate) {
  const title = String(fields.title || '').trim();
  const validType = fields.event_type === 'lesson' || fields.event_type === 'homework';
  if (!title || title.length > 160 || !validType) throw new Error('Укажите название и тип события.');
  const date = preservedDate ?? localDateToIso(fields.date);
  if (!date) throw new Error('Укажите корректные дату и время.');
  const resource = String(fields.resource || '').trim();
  const url = httpUrl(resource);
  if (resource && !url) throw new Error('Введите ссылку, начинающуюся с http:// или https://, без логина и пароля.');
  return {
    title,
    event_type: fields.event_type,
    ...(fields.event_type === 'lesson' ? { scheduled_at: date } : { due_date: date }),
    resource_link: url,
  };
}

export function eventPayload(fields, targets) {
  const target = targets.find(({ key }) => key === fields.target);
  if (!target) throw new Error('Выберите группу или личный мэтч из списка.');
  const { resource_link, ...payload } = eventFields(fields);
  return {
    ...payload,
    ...(target.group_id != null ? { group_id: target.group_id } : { match_id: target.match_id }),
    ...(resource_link ? { resource_link } : {}),
  };
}

export function eventDateInput(event) {
  const raw = eventDateValue(event);
  const local = parseEventDate(raw);
  if (!local) return null;
  const pad = (value) => String(value).padStart(2, '0');
  return {
    date: calendarDateKey(local),
    time: `${pad(local.getHours())}:${pad(local.getMinutes())}`,
    original: raw,
  };
}

export function eventUpdatePayload(fields, current) {
  const input = eventDateInput(current);
  // A minute-only input cannot represent stored fractions or distinguish repeated DST times.
  const preservedDate = input && fields.date === `${input.date}T${input.time}` ? input.original : undefined;
  return eventFields(fields, preservedDate);
}

export function calendarDateKey(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function calendarMonthDays(month) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const leadingDays = (first.getDay() + 6) % 7;
  const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells = Math.ceil((leadingDays + length) / 7) * 7;
  return Array.from({ length: cells }, (_, index) =>
    new Date(first.getFullYear(), first.getMonth(), index - leadingDays + 1));
}

function parseEventDate(raw) {
  const date = raw ? new Date(raw) : null;
  return date && Number.isFinite(date.getTime()) ? date : null;
}

function eventDateValue(event) {
  return event.event_type === 'homework'
    ? event.due_date ?? event.scheduled_at
    : event.scheduled_at ?? event.due_date;
}

export function calendarEventDate(event) {
  return parseEventDate(eventDateValue(event));
}

export function calendarEventOrder(event) {
  return parseEventDate(event.scheduled_at ?? event.due_date)?.getTime() ?? Infinity;
}
