import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calendarDateKey, calendarEventDate, calendarEventOrder, calendarMonthDays,
  eventPayload, eventTargets, httpUrl, localDateToIso, matchName,
} from '../src/study-data.js';

const groups = [{ id: 1, tutor_id: 12, name: 'Подготовка' }, { id: 2, tutor_id: 13, name: 'Другая группа' }];
const matches = [{ id: 1, user_id: 31, role: 'student', display_name: ' Анна ' }];
const fields = { title: ' Работа ', event_type: 'lesson', target: 'group:1', date: '2026-11-30T18:30' };

test('цель выбирается по списку доступных групп и личных мэтчей', () => {
  const tutorTargets = eventTargets({ role: 'tutor', user_id: 12 }, groups, matches);
  assert.deepEqual(tutorTargets.map(({ key }) => key), ['group:1', 'match:1']);
  const studentTargets = eventTargets({ role: 'student', user_id: 12 }, groups, matches);
  assert.deepEqual(studentTargets.map(({ key }) => key), ['match:1']);
  assert.throws(() => eventPayload(fields, studentTargets));
  assert.throws(() => eventPayload({ ...fields, target: 'group:2' }, tutorTargets));
  assert.deepEqual(eventPayload(fields, tutorTargets), {
    title: 'Работа', event_type: 'lesson', group_id: 1, scheduled_at: localDateToIso(fields.date),
  });
  assert.deepEqual(eventPayload({ ...fields, target: 'match:1', event_type: 'homework' }, tutorTargets), {
    title: 'Работа', event_type: 'homework', match_id: 1, due_date: localDateToIso(fields.date),
  });
  assert.equal(matchName(matches[0]), 'Анна');
  assert.notEqual(matchName({ ...matches[0], display_name: '' }),
    matchName({ ...matches[0], display_name: '', user_id: 32 }));
});

test('локальное время переводится в UTC с учётом часового пояса и перехода часов', () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'Asia/Krasnoyarsk';
    assert.equal(localDateToIso(fields.date), '2026-11-30T11:30:00.000Z');
    assert.equal(localDateToIso('2027-01-01T00:00'), '2026-12-31T17:00:00.000Z');
    assert.equal(localDateToIso('2026-02-30T18:30'), null);
    process.env.TZ = 'America/New_York';
    assert.equal(localDateToIso('2026-12-31T23:59'), '2027-01-01T04:59:00.000Z');
    assert.equal(localDateToIso('2027-01-01T24:00'), null);
    assert.equal(localDateToIso('2027-01-01T'), null);
    assert.equal(localDateToIso('2026-03-08T02:30'), null);
    assert.equal(localDateToIso('2026-03-08T03:30'), '2026-03-08T07:30:00.000Z');
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test('ссылки разрешают только абсолютные HTTP(S) URL без учётных данных', () => {
  assert.equal(httpUrl(' https://example.org/course '), 'https://example.org/course');
  assert.equal(httpUrl('http://localhost:8080/file'), 'http://localhost:8080/file');
  for (const invalid of ['javascript:alert(1)', 'data:text/html,test', '//example.org', 'https:example.org', 'https://user:pass@example.org']) {
    assert.equal(httpUrl(invalid), null);
    assert.throws(() => eventPayload({ ...fields, resource: invalid }, eventTargets({ role: 'tutor', user_id: 12 }, groups, matches)));
  }
});

test('календарные недели начинаются в понедельник и пересекают границу года', () => {
  const days = calendarMonthDays(new Date(2027, 0, 31));
  assert.equal(days.length, 35);
  assert.equal(days[0].getDay(), 1);
  assert.equal(calendarDateKey(days[0]), '2026-12-28');
  assert.equal(calendarDateKey(days.at(-1)), '2027-01-31');
  assert.equal(calendarDateKey(calendarMonthDays(new Date(2026, 11, 1)).at(-1)), '2027-01-03');
});

test('сетка включает 29 февраля только в високосный год', () => {
  const leap = calendarMonthDays(new Date(2028, 1, 13)).map(calendarDateKey);
  const regular = calendarMonthDays(new Date(2027, 1, 13)).map(calendarDateKey);
  assert.ok(leap.includes('2028-02-29'));
  assert.ok(leap.includes('2028-03-01'));
  assert.equal(regular.length, 28);
  assert.equal(regular.at(-1), '2027-02-28');
});

test('срок домашнего задания определяет местный день, а scheduled_at — порядок страницы API', () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'Asia/Krasnoyarsk';
    const event = { event_type: 'homework', scheduled_at: '2026-12-30T12:00:00Z', due_date: '2026-12-31T17:30:00Z' };
    assert.equal(calendarDateKey(calendarEventDate(event)), '2027-01-01');
    assert.equal(calendarDateKey(calendarEventDate({ ...event, event_type: 'lesson' })), '2026-12-30');
    assert.equal(calendarDateKey(calendarEventDate({ ...event, due_date: null })), '2026-12-30');
    assert.equal(calendarEventOrder(event), Date.parse(event.scheduled_at));
    assert.equal(calendarEventOrder({ ...event, scheduled_at: null }), Date.parse(event.due_date));
    assert.equal(calendarEventOrder({}), Infinity);
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});
