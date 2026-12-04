import assert from 'node:assert/strict';
import test from 'node:test';
import { canManageContextEvent, createEventCancellation, loadContextEventPage, splitContextEventsByTime } from '../src/context-events-data.js';

test('групповое событие редактирует фактический владелец, даже если автор неизвестен', () => {
  const group = { kind: 'group', id: 8, actorId: 12, ownerId: 12, canCreate: true };
  const event = { id: 4, group_id: 8, match_id: null, created_by: null };
  assert.equal(canManageContextEvent(group, event), true);
  assert.equal(canManageContextEvent(group, { ...event, created_by: 18 }), true);
  assert.equal(canManageContextEvent({ ...group, actorId: 18 }, event), false);
  assert.equal(canManageContextEvent({ ...group, canCreate: false }, event), false);
  assert.equal(canManageContextEvent(group, { id: 4, group_id: 8, match_id: null }), false);
  assert.equal(canManageContextEvent(group, { ...event, group_id: 3 }), false);
  assert.equal(canManageContextEvent(group, { ...event, match_id: 2 }), false);
  assert.equal(canManageContextEvent(group, { ...event, id: 0 }), false);
  assert.equal(canManageContextEvent(group, { ...event, id: '4' }), false);
});

test('личное событие редактирует только автор в текущем мэтче', () => {
  const match = { kind: 'match', id: 8, actorId: 12, canCreate: true };
  const event = { id: 4, match_id: 8, group_id: null, created_by: 12 };
  assert.equal(canManageContextEvent(match, event), true);
  assert.equal(canManageContextEvent(match, { ...event, created_by: null }), false);
  assert.equal(canManageContextEvent(match, { ...event, created_by: 11 }), false);
  assert.equal(canManageContextEvent(match, { ...event, match_id: 9 }), false);
  assert.equal(canManageContextEvent(match, { ...event, group_id: 8 }), false);
  assert.equal(canManageContextEvent({ ...match, canCreate: false }, event), false);
  assert.equal(canManageContextEvent({ ...match, actorId: undefined }, event), false);
});

test('отмена отправляет один DELETE только после подтверждения и убирает событие после 204', async () => {
  const item = { id: 8, title: 'Занятие' };
  const sibling = { id: 20, title: 'Другое занятие' };
  const events = new Map([[item.id, item], [sibling.id, sibling]]);
  const { signal } = new AbortController();
  const calls = [];
  let respond;
  const response = new Promise((resolve) => { respond = resolve; });
  const cancellation = createEventCancellation((path, options) => {
    calls.push([path, options]);
    return response;
  }, events, signal);

  cancellation.select(item);
  assert.equal(cancellation.item, item);
  assert.equal(cancellation.dismiss(), true);
  assert.equal(cancellation.item, null);
  assert.equal(await cancellation.confirm(), false);
  assert.deepEqual(calls, []);
  assert.equal(events.has(item.id), true);

  cancellation.select(item);
  const deleting = cancellation.confirm();
  assert.equal(cancellation.pending, true);
  assert.equal(events.has(item.id), true);
  assert.equal(await cancellation.confirm(), false);
  assert.equal(cancellation.dismiss(), false);
  assert.deepEqual(calls, [['/api/events/8', { method: 'DELETE', signal }]]);
  respond(null);
  assert.equal(await deleting, true);
  assert.equal(cancellation.pending, false);
  assert.equal(cancellation.item, null);
  assert.deepEqual([...events.values()], [sibling]);
});

test('после ошибки отмену можно повторить, а поздний ответ после ухода не меняет расписание', async () => {
  const item = { id: 8, title: 'Занятие' };
  const events = new Map([[item.id, item]]);
  const controller = new AbortController();
  let attempts = 0;
  let respond;
  const secondResponse = new Promise((resolve) => { respond = resolve; });
  const cancellation = createEventCancellation(() => {
    if (++attempts === 1) return Promise.reject(new Error('Ошибка сервера'));
    return secondResponse;
  }, events, controller.signal);

  cancellation.select(item);
  await assert.rejects(cancellation.confirm(), /Ошибка сервера/);
  assert.equal(cancellation.pending, false);
  assert.equal(cancellation.item, item);
  assert.equal(events.get(item.id), item);
  const deleting = cancellation.confirm();
  controller.abort();
  respond(null);
  assert.equal(await deleting, false);
  assert.equal(events.get(item.id), item);
  assert.equal(await cancellation.confirm(), false);
  assert.equal(attempts, 2);
});

test('прошедшее событие и ближайшее предстоящее могут приходиться на один день', () => {
  const day = '2026-12-04';
  const morning = { date: new Date('2026-12-04T09:00:00') };
  const evening = { date: new Date('2026-12-04T18:00:00') };
  const tomorrow = { date: new Date('2026-12-05T09:00:00') };
  const dayRows = new Map([[day, [morning, evening]], ['2026-12-05', [tomorrow]], ['', [{ date: null }]]]);

  assert.deepEqual(splitContextEventsByTime(dayRows, new Date('2026-12-04T12:00:00')), {
    upcoming: [[day, [evening]], ['2026-12-05', [tomorrow]]],
    past: [[day, [morning]]],
  });
  assert.deepEqual(splitContextEventsByTime(dayRows, new Date('2026-12-04T19:00:00')).upcoming,
    [['2026-12-05', [tomorrow]]]);
});

test('контекст сохраняется на следующих страницах, включая выдачу после offset 10000', async () => {
  const unrelated = Array.from({ length: 100 }, (_, index) => ({ id: index + 10, group_id: 89 }));
  const expected = { id: 304, group_id: 4, title: 'Урок' };
  const pageSignal = new AbortController().signal;
  const paths = [];
  const request = async (path, { signal }) => {
    assert.equal(signal, pageSignal);
    paths.push(path);
    return paths.length === 1 ? unrelated : [expected, { id: 355, match_id: 4 }];
  };
  const first = await loadContextEventPage(request, 'group_id', 4, 10000, '', pageSignal);
  assert.deepEqual(first.items, []);
  assert.equal(first.complete, false);
  const last = await loadContextEventPage(request, 'group_id', 4, first.offset, first.signature, pageSignal);
  assert.deepEqual(last.items, [expected]);
  assert.equal(last.complete, true);
  assert.deepEqual(paths, ['/api/events?group_id=4&limit=100&offset=10000',
    '/api/events?group_id=4&limit=100&offset=10100']);
});

test('повтор страницы старым сервером завершает попытку загрузки ошибкой', async () => {
  const batch = Array.from({ length: 100 }, (_, index) => ({ id: index + 1, match_id: 15 }));
  const request = async (path) => {
    assert.match(path, /^\/api\/events\?match_id=15/);
    return batch;
  };
  const page = await loadContextEventPage(request, 'match_id', 15, 10000, '');
  await assert.rejects(loadContextEventPage(request, 'match_id', 15, page.offset, page.signature), /повторил страницу/);
});

test('некорректный ответ расписания можно обработать как ошибку загрузки', async () => {
  await assert.rejects(loadContextEventPage(async () => ({ error: 'Ошибка' }), 'match_id', 15, 0, ''),
    /неверный формат/);
});
