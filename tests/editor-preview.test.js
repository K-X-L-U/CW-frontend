import test from 'node:test';
import assert from 'node:assert/strict';
import { conflictsText, preview } from '../src/editor-preview.js';

const lesson = { id: 8, event_type: 'lesson', match_id: 3, title: 'История', scheduled_at: '2099-12-10T12:00:00Z' };
const timing = { scheduled_at: '2099-12-10T12:45:00Z', ends_at: '2099-12-10T14:00:00Z' };
const targets = [{ match_id: 3 }];

test('предпросмотр v2 передаёт точные цели и контекст редактирования без названия, ссылок и текстов', async () => {
  const signal = new AbortController().signal;
  const rows = { conflicts: [{ ...lesson, ends_at: '2099-12-10T13:00:00Z' }], lessons: [lesson], next_lesson: lesson };
  const request = async (path, args) => {
    assert.equal(path, '/api/v2/events/preview');
    assert.equal(args.method, 'POST');
    assert.equal(args.signal, signal);
    assert.deepEqual(JSON.parse(args.body), { targets, ...timing, exclude_id: 9 });
    return rows;
  };
  const settings = { signal, request, modern: true, item: { id: 9 } };
  const result = await preview(settings, targets, { ...timing, description: 'Содержимое урока', title: 'Тема' });
  assert.equal(result.next_lesson.id, lesson.id);
  assert.match(conflictsText(result.conflicts), /История/);
  assert.equal(conflictsText([]), '');
  await assert.rejects(preview({ ...settings, request: async () => ({}) }, targets, timing), /неполные/);
});

test('прежний API исключает текущий урок и касание интервалов, ДЗ не занимают время', async () => {
  const request = async path => {
    assert.equal(path.includes('match_id'), false);
    return [
      lesson, { ...lesson, id: 9 }, { ...lesson, id: 11, scheduled_at: timing.ends_at },
      { ...lesson, id: 12, scheduled_at: '2099-12-10T11:45:00Z' },
      { ...lesson, id: 14, event_type: 'homework' },
    ];
  };
  const result = await preview({ request, user: {}, item: { id: 9 } }, targets, timing);
  assert.deepEqual(result.conflicts.map(row => row.id), [lesson.id]);
});

test('к следующему занятию учитывает только будущие уроки того же диалога', async () => {
  const request = async path => {
    assert.match(path, /match_id=3/);
    return [
      { ...lesson, id: 2, scheduled_at: '2021-01-01T10:00:00Z' },
      { ...lesson, id: 3, scheduled_at: '2099-01-01T10:00:00Z', match_id: 7 },
      { ...lesson, id: 4, scheduled_at: '2099-01-01T10:00:00Z', event_type: 'homework' },
      lesson,
    ];
  };
  const result = await preview({ request, user: {} }, targets);
  assert.equal(result.next_lesson.id, lesson.id);
  const none = await preview({ request: async () => [], user: {} }, targets);
  assert.equal(none.next_lesson, undefined);
});
