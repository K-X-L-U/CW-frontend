import assert from 'node:assert/strict';
import test from 'node:test';
import { loadContextEventPage } from '../src/context-events-data.js';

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
