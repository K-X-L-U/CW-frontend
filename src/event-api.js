import { canManageContextEvent } from './context-events-data.js';
import { checkAttachments } from './attachments.js';

const positive = value => Number.isSafeInteger(value) && value > 0;
const endpoint = '/api/v2/events';
export const enhanced = user => Array.isArray(user.capabilities) && user.capabilities.includes('events_v2');

function readItem(item) {
  if (!positive(item?.id) || typeof item.title !== 'string'
    || !['personal', 'lesson', 'homework'].includes(item.event_type)) {
    throw new Error('Сервер вернул некорректное событие.');
  }
  return item;
}

function visibleHere(item, { user, target }) {
  if (item.event_type !== 'personal') return true;
  return enhanced(user) && !target && positive(user.user_id) && item.created_by === user.user_id;
}

export function canEdit(item, user, target) {
  if (!positive(user.user_id) || !positive(item.id) || item.status === 'cancelled' || item.status === 'completed') return false;
  if (item.event_type === 'personal') return visibleHere(item, { user, target }) && item.can_manage === true;
  if (user.role !== 'tutor') return false;
  if (enhanced(user)) return item.can_manage === true;
  const context = target ?? {
    kind: item.group_id ? 'group' : 'match', id: item.group_id ?? item.match_id,
    ownerId: user.user_id, actorId: user.user_id, canCreate: true,
  };
  return canManageContextEvent(context, item);
}

function legacyPayload(payload, item, files) {
  const { event_type, title, targets, material_links, scheduled_at, due_date } = payload;
  const target = targets?.[0];
  const customDuration = event_type === 'lesson' && Date.parse(payload.ends_at) - Date.parse(scheduled_at) !== 3600000;
  if (event_type === 'personal' || targets?.length !== 1 || target.student_ids != null
      || positive(target.group_id) === positive(target.match_id) || files.length || payload.description
      || payload.lesson_id || payload.recurrence || payload.meeting_link || material_links?.length > 1 || customDuration
      || (item && (item.group_id ?? null) !== (target.group_id ?? null))
      || (item && (item.match_id ?? null) !== (target.match_id ?? null))) {
    throw new Error('Для этих параметров нужно обновление сервера. Данные не отправлены.');
  }
  return { event_type, title, scheduled_at, due_date, resource_link: material_links?.[0] ?? null, ...(!item && target) };
}

export async function saveEvent({ request, user, signal }, payload, { item, scope = 'one', files = [], key }) {
  const modern = enhanced(user);
  if ((item && !canEdit(item, user)) || (payload.event_type !== 'personal' && user.role !== 'tutor')) {
    throw new Error('Нет прав на это действие.');
  }
  if (files.length) {
    if (!user.capabilities?.includes('attachments') || payload.event_type !== 'homework') throw new Error('Вложения недоступны.');
    checkAttachments([...(item?.attachments || []), ...files]);
  }
  const fields = modern
    ? { ...payload, request_id: key, ...(item?.series_id && { scope }), ...(item?.version != null && { version: item.version }) }
    : legacyPayload(payload, item, files);
  let body = JSON.stringify(fields);
  if (files.length) {
    const form = new FormData();
    form.set('payload', body);
    for (const file of files) form.append('files', file);
    body = form;
  }
  const path = (modern ? endpoint : '/api/events') + (item ? '/' + item.id : '');
  const saved = await request(path, { method: item ? 'PUT' : 'POST', signal, body });
  signal?.throwIfAborted();
  return readItem(saved);
}

export async function cancelEvent({ request, user, signal, target }, item, scope, key) {
  if (!canEdit(item, user, target)) throw new Error('Отмена недоступна.');
  if (!enhanced(user)) return request('/api/events/' + item.id, { method: 'DELETE', signal });
  return request(endpoint + '/' + item.id + '/cancel', {
    method: 'POST', signal, body: JSON.stringify({ scope, request_id: key, version: item.version }),
  });
}

// Old servers have no range query. Bound both elapsed time and pages and fail explicitly on truncation.
async function legacyEvents({ request, signal, target }, findId) {
  const deadline = AbortSignal.timeout(25000);
  const lifetime = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const params = new URLSearchParams({ limit: '100' });
  const field = target?.kind === 'group' ? 'group_id' : 'match_id';
  if (target) params.set(field, target.id);
  const seen = new Map();
  for (let offset = 0; offset <= 10000; offset += 100) {
    params.set('offset', offset);
    const items = await request('/api/events?' + params, { signal: lifetime });
    lifetime.throwIfAborted();
    if (!Array.isArray(items)) throw new Error('Не удалось прочитать список событий.');
    const before = seen.size;
    for (const row of items) {
      const item = readItem(row);
      if (item.event_type === 'personal' || (target && item[field] !== target.id)) continue;
      seen.set(item.id, item);
    }
    if (items.length < 100 || seen.has(findId)) return [...seen.values()];
    if (before === seen.size) throw new Error('Сервер повторил страницу событий.');
  }
  throw new Error('Слишком много событий. Для выборки по датам требуется обновление сервера.');
}

export async function queryEvents(options, { view, from, to, cursor, limit = 100 }) {
  const { request, user, signal, target } = options;
  if (target && (!positive(target.id) || !['group', 'match'].includes(target.kind))) throw new Error('Неизвестный чат.');
  if (!enhanced(user)) return { items: await legacyEvents(options), attention: [], next_cursor: null };
  const params = new URLSearchParams({ view, limit, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  if (target) params.set(target.kind + '_id', target.id);
  if (from && to) {
    params.set('from', from.toISOString());
    params.set('to', to.toISOString());
  }
  if (cursor) params.set('cursor', cursor);
  const data = await request(endpoint + '?' + params, { signal, cache: 'no-store' });
  if (!Array.isArray(data?.items) || !Array.isArray(data.attention ?? []) ||
      (data.next_cursor != null && (typeof data.next_cursor !== 'string' || !data.next_cursor || data.next_cursor === cursor))) {
    throw new Error('Некорректная страница событий.');
  }
  const visible = rows => rows.map(readItem).filter(item => visibleHere(item, options));
  return { items: visible(data.items), attention: visible(data.attention ?? []), next_cursor: data.next_cursor };
}

export async function getEvent(options, id) {
  if (!positive(id)) throw new Error('Некорректный номер события.');
  const item = enhanced(options.user)
    ? await options.request(endpoint + '/' + id, { signal: options.signal, cache: 'no-store' })
    : (await legacyEvents(options, id)).find(row => row.id === id);
  if (item?.id !== id || !visibleHere(item, options)) throw new Error('Событие недоступно или отменено.');
  return readItem(item);
}
