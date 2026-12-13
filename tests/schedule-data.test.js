import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarDateKey } from '../src/study-data.js';
import { calendarIndex, calendarRange, dayCaption, eventTime, isPast, shiftPeriod } from '../src/schedule-data.js';

test('неделя начинается в понедельник, кончается перед следующим понедельником, месяц не теряет 29 февраля', () => {
  const { days, from, to } = calendarRange(new Date(2027, 0, 1), true);
  assert.equal(days.length, 7);
  assert.equal(calendarDateKey(from), '2026-12-28');
  assert.equal(calendarDateKey(to), '2027-01-04');
  assert.equal(from.getHours() + to.getHours(), 0);
  assert.equal(calendarDateKey(shiftPeriod(new Date(2028, 0, 31), false, 1)), '2028-02-29');
  assert.equal(dayCaption(to, new Date(2027, 0, 3)), 'Завтра');
});

test('индивидуальный дедлайн переносит существующую запись, равное время сортируется по id', () => {
  const a = { id: 2, event_type: 'homework', due_date: '2026-12-18T23:59' };
  const b = { ...a, effective_due_date: '2026-12-25T23:59' };
  const days = calendarIndex([a, b, { ...b, id: 1 }]);
  assert.deepEqual([...days.keys()], ['2026-12-25']);
  assert.deepEqual(days.get('2026-12-25').map(row => row.id), [1, 2]);
  assert.equal(isPast(a, new Date(2026, 11, 19)), true);
  assert.equal(isPast(b, new Date(2026, 11, 19)), false);
  assert.equal(eventTime(b), '23:59');
});

test('переход через полночь, событие без даты и событие на весь день', () => {
  const lesson = { event_type: 'lesson', scheduled_at: '2026-12-31T23:15', ends_at: '2027-01-01T00:15' };
  assert.match(eventTime(lesson), /23:15–00:15 1 янв/);
  assert.equal(eventTime({}), 'Без даты');
  assert.equal(eventTime({ event_type: 'personal', scheduled_at: lesson.scheduled_at, all_day: true }), 'Весь день');
});
