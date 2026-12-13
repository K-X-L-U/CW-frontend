import assert from 'node:assert/strict';
import test from 'node:test';
import { canEdit, cancelEvent, getEvent, queryEvents, saveEvent } from '../src/event-api.js';

const user = { user_id: 7, role: 'tutor' };
const modern = { ...user, capabilities: ['events_v2', 'attachments'] };
const lesson = {
  title: 'Встреча', event_type: 'lesson', scheduled_at: '2027-01-07T04:30:01.123456Z',
  ends_at: '2027-01-07T05:30:01.123456Z', targets: [{ match_id: 5 }],
  material_links: ['https://example.test/'],
};
const old = { id: 11, ...lesson, match_id: 5, created_by: 7 };
const signal = new AbortController().signal;

test('при старом API совместимая запись сохраняет точность времени, права и цель', async () => {
  const calls = [];
  const request = async (path, init) => { calls.push([path, init]); return old; };
  const ctx = { user, signal, request };
  await saveEvent(ctx, lesson, {});
  await saveEvent(ctx, lesson, { item: old });
  await cancelEvent(ctx, old, 'one', 'key');
  assert.deepEqual(calls.map(([path, { method }]) => [path, method]), [
    ['/api/events', 'POST'], ['/api/events/11', 'PUT'], ['/api/events/11', 'DELETE'],
  ]);
  assert.equal(JSON.parse(calls[0][1].body).match_id, 5);
  assert.deepEqual(JSON.parse(calls[1][1].body), { title: lesson.title, event_type: 'lesson', scheduled_at: lesson.scheduled_at, resource_link: lesson.material_links[0] });
  assert.equal(canEdit({ ...old, created_by: null }, user), false);
  assert.equal(canEdit({ ...old, group_id: 4 }, user), false);
});

test('сервер без расширений не получает усечённый запрос и не создаёт дубли', async () => {
  let calls = 0;
  const request = async () => { calls++; return old; };
  for (const extra of [{ event_type: 'personal' }, { description: 'Подробности' }, { recurrence: { unit: 'day' } },
    { targets: [{ group_id: 1 }, { match_id: 2 }] }, { targets: [{ group_id: 1, student_ids: [3] }] },
    { ends_at: '2027-01-07T07:00:00Z' }, { meeting_link: 'https://example.test/' }]) {
    await assert.rejects(saveEvent({ request, user }, { ...lesson, ...extra }, {}), /обновление сервера/);
  }
  await assert.rejects(saveEvent({ request, user: { ...user, role: 'student' } }, lesson, {}), /Нет прав/);
  assert.equal(calls, 0);
});

test('приватное событие требует совпадения автора, статус и роль не заменяют can_manage', () => {
  const student = { ...modern, role: 'student' };
  const own = { ...old, can_manage: true, event_type: 'personal' };
  assert.equal(canEdit(own, student), true);
  assert.equal(canEdit({ ...own, created_by: 2 }, student), false);
  assert.equal(canEdit({ ...old, can_manage: true }, student), false);
  assert.equal(canEdit(old, modern), false);
  assert.equal(canEdit({ ...own, status: 'completed' }, modern), false);
});

test('серия и версия сохраняются с одним request_id для всех адресатов и файла', async () => {
  const item = { ...old, can_manage: true, version: 4, series_id: 2, event_type: 'homework' };
  const payload = { title: 'Задачи', event_type: 'homework', targets: [{ match_id: 5 }, { group_id: 4 }], due_date: lesson.scheduled_at };
  const calls = [];
  const request = async (path, init) => { calls.push([path, init.body]); return item; };
  const ctx = { request, user: modern, signal };
  const files = [new File(['test'], 'task.txt', { type: 'text/plain' })];
  await saveEvent(ctx, payload, { item, files, key: 'id-1', scope: 'following' });
  assert.equal(calls[0][0], '/api/v2/events/11');
  assert.deepEqual(JSON.parse(calls[0][1].get('payload')), { ...payload, version: 4, scope: 'following', request_id: 'id-1' });
  assert.equal(calls[0][1].getAll('files').length, 1);
  await cancelEvent(ctx, item, 'one', 'id-2');
  assert.equal(calls[1][0], '/api/v2/events/11/cancel');
  assert.deepEqual(JSON.parse(calls[1][1]), { scope: 'one', version: 4, request_id: 'id-2' });
});

test('страницы календаря, некорректный курсор и недоступное событие', async () => {
  const ctx = { user: modern, signal, target: { kind: 'match', id: 5 } };
  const request = async path => {
    const params = new URL(path, 'https://example.test').searchParams;
    assert.equal(params.get('match_id'), '5');
    assert.equal(params.get('limit'), '4');
    return { items: [old], attention: [], next_cursor: 'first' };
  };
  const first = await queryEvents({ ...ctx, request }, { view: 'upcoming', limit: 4 });
  assert.equal(first.items[0].id, old.id);
  await assert.rejects(queryEvents({ ...ctx, request }, { limit: 4, cursor: first.next_cursor }), /страница/);
  await assert.rejects(getEvent({ ...ctx, request: async () => old }, 999), /недоступно/);
  await assert.rejects(queryEvents({ user, signal, request: async () => Array(100).fill(old) }, {}), /повторил/);
});
test('личные напоминания недоступны чужому пользователю и не появляются в чатах', async () => {
  const personal = { id: 21, event_type: 'personal', scheduled_at: lesson.scheduled_at, title: 'Для себя', created_by: 7 };
  const foreign = { ...personal, id: 22, created_by: 9 };
  const request = async path => path.includes('?') ? { items: [old, personal, foreign], attention: [foreign] }
    : path.endsWith('/22') ? foreign : personal;
  const calendar = { request, user: modern, signal };
  const chat = { ...calendar, target: { kind: 'match', id: 5 } };
  const day = await queryEvents(calendar, { view: 'calendar' });
  assert.deepEqual(day.items.map(row => row.id), [11, 21]);
  const { items, attention } = await queryEvents(chat, { view: 'upcoming' });
  assert.deepEqual(items.map(row => row.id), [11]);
  assert.deepEqual(attention, []);
  await assert.rejects(getEvent(calendar, 22), /недоступно/);
  await assert.rejects(getEvent(chat, 21), /недоступно/);
});

test('устаревший сервер не должен получать удаление личного события нового формата', async () => {
  let called = false;
  const request = async () => { called = true; };
  const personal = { id: 5, created_by: 7, can_manage: true, event_type: 'personal' };
  await assert.rejects(cancelEvent({ user, signal, request }, personal), /недоступна/);
  assert.equal(called, false);
});
