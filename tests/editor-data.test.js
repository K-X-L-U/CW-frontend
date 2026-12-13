import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEvent, initialTime, endAfter, readTimes } from '../src/editor-data.js';
import { localDateToIso } from '../src/study-data.js';

const lesson = {
  title: '  Алгебра  ', description: '  Целые числа  ', type: 'lesson', role: 'tutor',
  time: { date: '2027-01-31', start: '22:30', end: '23:30', nextDay: false },
  targets: [{ match_id: 7 }], meeting: 'https://example.com', materials: 'https://example.org\n https://example.net/',
  lessonId: 123, allDay: true,
};

test('создание использует выбранную дату, у ДЗ отдельный срок 23:59, у урока длительность в минутах', () => {
  const hour = initialTime('lesson', '2027-01-31', 60);
  assert.equal(hour.date, '2027-01-31');
  assert.equal(readTimes('lesson', hour).duration, 60);
  assert.equal(initialTime('homework', '2027-01-31', 45).start, '23:59');
  assert.equal(readTimes('lesson', initialTime('lesson', '2027-01-31', 45)).duration, 45);
});

test('смена типа сохраняет описание и исключает все несовместимые поля', () => {
  const payload = buildEvent(lesson);
  assert.equal(payload.title, 'Алгебра');
  assert.equal(payload.description, 'Целые числа');
  assert.equal(payload.meeting_link, 'https://example.com/');
  assert.deepEqual(payload.material_links, ['https://example.org/', 'https://example.net/']);
  assert.equal(payload.ends_at, localDateToIso('2027-01-31T23:30'));
  assert.equal(payload.lesson_id, undefined);
  const homework = buildEvent({ ...lesson, type: 'homework' });
  assert.equal(homework.description, 'Целые числа');
  assert.equal(homework.lesson_id, 123);
  assert.equal(homework.due_date, localDateToIso('2027-01-31T22:30'));
  for (const key of ['scheduled_at', 'ends_at', 'meeting_link', 'all_day']) assert.equal(key in homework, false);
  assert.deepEqual(buildEvent({ ...lesson, type: 'personal', role: 'student', time: { ...lesson.time, allDay: true } }), {
    title: 'Алгебра', description: 'Целые числа', event_type: 'personal', recurrence: null,
    all_day: true, scheduled_at: localDateToIso('2027-01-31T00:00'),
  });
});

test('отклоняет чужую роль, неверные поля и опасные ссылки', () => {
  for (const changes of [
    { type: 'other' }, { role: 'student' }, { role: 'other' }, { title: ' ' }, { title: '😀'.repeat(81) },
    { description: 'a\0' }, { targets: [] }, { targets: [{ group_id: 0 }] },
    { targets: [{ group_id: 1, match_id: 4 }] }, { targets: [{ group_id: 1, student_ids: [] }] },
    { meeting: 'https://name@example.org' }, { materials: 'https://example.org\njavascript:alert(1)' },
    { type: 'homework', lessonId: -1 },
  ]) assert.throws(() => buildEvent({ ...lesson, ...changes }));
});

test('автоматический переход через полночь, запрет неположительного интервала и невозможной даты', () => {
  const time = endAfter({ date: '2026-12-31', start: '23:30' }, 45);
  assert.equal(time.end, '00:15');
  assert.equal(time.nextDay, true);
  assert.equal(readTimes('lesson', time).end, localDateToIso('2027-01-01T00:15'));
  for (const bad of [{ end: '23:29', nextDay: false }, { end: '23:30', nextDay: false }, { date: '2026-11-31' }, { start: '' }]) {
    assert.throws(() => readTimes('lesson', { ...time, ...bad }));
  }
});

test('сохраняет точный момент при редактировании, учитывает пропуск и повтор часа', () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    const item = { event_type: 'lesson', scheduled_at: '2026-11-01T06:30:25.123456Z', ends_at: '2026-11-01T07:30:25.123456Z' };
    const time = initialTime('lesson', '', 60, item);
    const updated = buildEvent({ ...lesson, time });
    assert.equal(updated.scheduled_at, item.scheduled_at);
    assert.equal(updated.ends_at, item.ends_at);
    assert.throws(() => readTimes('homework', { date: '2026-03-08', start: '02:30' }));
    const gap = endAfter({ date: '2026-03-08', start: '01:30' }, 60);
    assert.equal(gap.end, '03:30');
    const fold = endAfter({ date: '2026-11-01', start: '01:30' }, 60);
    assert.equal(fold.end, '01:30');
    assert.equal(readTimes('lesson', fold).duration, 60);
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});
