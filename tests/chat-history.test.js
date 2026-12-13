import test from 'node:test';
import assert from 'node:assert/strict';
import { chatHistory, messagePath, messageRecord } from '../src/chat-history.js';

const target = { kind: 'group', id: 8 };
const signal = new AbortController().signal;
const messages = (count) => Array.from({ length: count }, (_, index) => ({
  id: index + 1, sender_id: 12, text: String(index + 1), created_at: '2026-03-01T10:00:00Z',
}));
function source(list) {
  return async (path) => {
    const page = new URL(path, 'https://example.test');
    assert.equal(page.pathname, '/api/groups/8/messages');
    const end = list.length - Number(page.searchParams.get('offset'));
    return list.slice(Math.max(0, end - Number(page.searchParams.get('limit'))), end);
  };
}

test('идентичные id группы и личного чата ведут в разные маршруты', () => {
  assert.equal(messagePath(target), '/api/groups/8');
  assert.equal(messagePath({ kind: 'match', id: 8 }), '/api/chats/8');
  assert.throws(() => messagePath({ kind: 'unknown', id: 8 }));
  assert.throws(() => messagePath({ kind: 'group', id: 0 }));
});

test('после разрыва связи со сменой нескольких страниц восстанавливается непрерывная история без дублей', async () => {
  const page = await chatHistory(source(messages(60)), target, null, false, signal);
  assert.equal(page.rows.length, 50);
  assert.ok(page.hasOlder);
  const resumed = await chatHistory(source(messages(161)), target, page, false, signal);
  assert.deepEqual(resumed.rows.map(({ id }) => id), messages(161).slice(10).map(({ id }) => id));
  const history = await chatHistory(source(messages(163)), target, resumed, true, signal);
  assert.deepEqual(history.rows.map(({ id }) => id), messages(163).map(({ id }) => id));
  assert.equal(history.hasOlder, false);
  assert.equal((await chatHistory(source(messages(163)), target, history, false, signal)).rows, history.rows);
});

test('большой перерыв ограничивает число запросов и позволяет вручную догрузить сообщения', async () => {
  const initial = await chatHistory(source(messages(2)), target, null, false, signal);
  const fresh = await chatHistory(source(messages(1000)), target, initial, false, signal);
  assert.equal(fresh.rows.length, 200);
  assert.equal(fresh.rows[0].id, 801);
  assert.equal(fresh.hasOlder, true);
});

test('обновление системной карточки с прежним id заменяет время и статус', async () => {
  const rows = messages(1);
  rows[0].event = { id: 23, title: 'История', event_type: 'lesson', scheduled_at: '2026-03-01T11:00:00Z' };
  const page = await chatHistory(source(rows), target, null, false, signal);
  const stable = await chatHistory(source(rows), target, page, false, signal);
  assert.equal(stable.rows, page.rows);
  rows[0].event.scheduled_at = '2026-03-01T12:00:00Z';
  rows[0].event.status = 'cancelled';
  const changed = await chatHistory(source(rows), target, page, false, signal);
  assert.equal(changed.rows[0].event.status, 'cancelled');
  assert.equal(changed.rows[0].event.scheduled_at, rows[0].event.scheduled_at);
  rows[0].event.partial_group = true;
  const privateCard = messageRecord(rows[0], 'group');
  assert.equal(privateCard.event, null);
  assert.equal(privateCard.text, undefined);
});

test('отзыв доступа и отмена загрузки прекращают запросы, неверный ответ не попадает в историю', async () => {
  const denied = Object.assign(new Error('Нет доступа'), { status: 403 });
  await assert.rejects(chatHistory(async () => { throw denied; }, target, null, false, signal), { status: 403 });
  const session = new AbortController();
  await assert.rejects(chatHistory(async () => {
    session.abort();
    return messages(50);
  }, target, null, false, session.signal), { name: 'AbortError' });
  await assert.rejects(chatHistory(async () => [null], target, null, false, signal), /формат сообщения/);
  await assert.rejects(chatHistory(async () => ({}), target, null, false, signal), /страница/);
});
