import { validId, visibleEvent } from './chat-data.js';

const pageSize = 50;
const maxOffset = 10_000;
const maxBridgePages = 4;
const order = (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id - b.id;

export function messageRecord(message, kind) {
  const { id, sender_id, sender_name, avatar_url, created_at, text, event } = message || {};
  if (!validId(id) || !Number.isFinite(Date.parse(created_at))
    || (!event && (!validId(sender_id) || typeof text !== 'string'))) {
    throw new Error('Сервер вернул неверный формат сообщения.');
  }
  // An invalid or private event never falls back to the original message text.
  if (event) return { id, sender_id, created_at, event: visibleEvent(event, kind), system: true };
  return { id, sender_id, sender_name, avatar_url, created_at, text };
}

export function messagePath({ kind, id }) {
  if (!validId(id) || !['group', 'match'].includes(kind)) throw new Error('Неверный диалог.');
  return `/api/${kind === 'group' ? 'groups' : 'chats'}/${id}`;
}

export async function chatHistory(request, target, previous, older, signal) {
  const path = messagePath(target);
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
  async function page(offset) {
    deadline.throwIfAborted();
    const rows = await request(`${path}/messages?limit=${pageSize}&offset=${offset}`, { signal: deadline });
    deadline.throwIfAborted();
    if (!Array.isArray(rows) || rows.length > pageSize) throw new Error('Неверная страница переписки.');
    return rows.map((row) => messageRecord(row, target.kind));
  }

  let batch = await page(0);
  const newest = batch.at(-1)?.id;
  const incoming = [...batch];
  let offset = 0;
  // Offset is counted from the end. Reconnect in bounded pages even after a long absence.
  const disconnected = () => previous?.newest && !batch.some(({ id }) => id === previous.newest);
  while (batch.length === pageSize && disconnected() && offset < (maxBridgePages - 1) * pageSize) {
    offset += pageSize;
    batch = await page(offset);
    incoming.push(...batch);
  }
  const reset = !previous?.newest || disconnected() || batch.length < pageSize;
  const merged = new Map(reset ? [] : previous.rows.map((row) => [row.id, row]));
  let changed = !previous || (reset && previous.rows.length !== incoming.length);
  const known = reset && !changed ? new Map(previous.rows.map((row) => [row.id, row])) : merged;
  for (const row of incoming) {
    if (!changed && JSON.stringify(known.get(row.id)) !== JSON.stringify(row)) changed = true;
    merged.set(row.id, row);
  }
  let rows = changed ? [...merged.values()].sort(order) : previous.rows;
  let hasOlder = batch.length === pageSize && (reset || previous.hasOlder);
  if (older && hasOlder) {
    const nextOffset = Math.min(rows.length - 1, maxOffset);
    const earlier = await page(nextOffset);
    const boundary = earlier.findIndex(({ id }) => id === rows[0].id);
    if (boundary < 0) throw new Error('Граница истории изменилась.');
    rows = [...earlier.slice(0, boundary).filter(({ id }) => !merged.has(id)), ...rows];
    hasOlder = nextOffset < maxOffset && earlier.length === pageSize;
  }
  return { rows, newest, hasOlder: hasOlder && rows.length < maxOffset + pageSize };
}
