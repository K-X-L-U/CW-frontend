import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chatTarget, chatPreview, memberCount, groupMembers, groupCandidates, notificationLink, visibleEvent,
} from '../src/chat-data.js';

const student = { user_id: 7, role: 'student' };
const tutor = { user_id: 2, role: 'tutor' };
const match = { id: 12, user_id: 2, role: 'tutor', display_name: 'Павел' };
const group = { id: 12, name: 'Физика 10', tutor_id: 2 };

test('ученик не получает создание урока даже в личной переписке, преподаватель управляет только своей группой', () => {
  assert.equal(chatTarget('match', match, student).canCreate, false);
  assert.equal(chatTarget('match', { ...match, role: 'student', user_id: 7 }, tutor).canCreate, true);
  assert.equal(chatTarget('group', group, student).canCreate, false);
  assert.equal(chatTarget('group', group, tutor).canCreate, true);
  assert.equal(chatTarget('group', group, { ...tutor, user_id: 99 }).canCreate, false);
  assert.equal(chatTarget('group', group, { role: 'tutor' }).canCreate, false);
  assert.throws(() => chatTarget('match', { ...match, id: -1 }, tutor));
});

test('подпись группы отдаёт приоритет сообщению, затем событию, затем числу участников', () => {
  const withLesson = { ...group, next_event: { title: 'Кинематика' }, member_count: 21 };
  assert.equal(chatPreview('group', { ...withLesson, last_message: 'Добрый день' }), 'Добрый день');
  assert.match(chatPreview('group', withLesson), /Кинематика/);
  assert.equal(chatPreview('group', { ...group, member_count: 21 }), '21 участник');
  assert.equal(memberCount(112), '112 участников');
  assert.equal(memberCount(23), '23 участника');
  assert.equal(chatPreview('match', match), 'Преподаватель');
});

test('список группы доступен через старый ответ владельца и новую карточку участника', () => {
  const members = [{ user_id: student.user_id, display_name: 'Виктор' }];
  const current = groupMembers(group, members);
  assert.deepEqual(current.map((person) => person.role), ['tutor', 'student']);
  const full = groupMembers(group, { ...group, members: [...members, { user_id: 2, display_name: 'Павел' }] });
  assert.equal(full[0].display_name, 'Павел');
  assert.equal(full.length, 2);
  assert.throws(() => groupMembers(group, { ...group, id: 99, members }));
  assert.throws(() => groupMembers(group, [{ user_id: '14', display_name: 'Аня' }]));
  const matches = [match, student, { ...student, user_id: 8 }, { ...student, user_id: 8 }];
  assert.deepEqual(groupCandidates(matches, current).map(({ user_id }) => user_id), [8]);
});

test('в истории нет личных напоминаний, закрытых назначений или материалов учеников', () => {
  const event = { id: 5, title: 'Задачи', event_type: 'homework', status: 'cancelled' };
  assert.equal(visibleEvent(event, 'match').status, 'cancelled');
  assert.equal(visibleEvent({ ...event, event_type: 'personal' }, 'match'), null);
  assert.equal(visibleEvent({ ...event, partial_group: true }, 'group'), null);
  assert.equal(visibleEvent({ ...event, id: 0 }, 'match'), null);
  assert.equal(visibleEvent({ ...event, answer: 'Приватный ответ' }, 'group').answer, undefined);
});

test('маршрутизация уведомления проверяет тип сущности, валидность id и наличие обработчика', () => {
  const actions = { onOpenEvent: () => {}, onOpenMatch: () => {}, onOpenGroup: () => {} };
  for (const [type, field] of [['group', 'onOpenGroup'], ['event', 'onOpenEvent'], ['match', 'onOpenMatch']]) {
    const row = { entity_type: type, entity_id: 8 };
    assert.equal(notificationLink(row, actions).open, actions[field]);
    assert.equal(notificationLink(row, {}), null);
    assert.equal(notificationLink({ ...row, entity_id: -3 }, actions), null);
  }
  assert.equal(notificationLink({ entity_type: 'constructor', entity_id: 11 }, actions), null);
});
