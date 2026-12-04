import assert from 'node:assert/strict';
import test from 'node:test';
import { canManageContextEvent, loadContextEventPage, splitContextEventsByTime } from '../src/context-events-data.js';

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
