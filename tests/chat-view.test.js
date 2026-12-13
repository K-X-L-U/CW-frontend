import test from 'node:test';
import assert from 'node:assert/strict';
import { chatTarget } from '../src/chat-data.js';
import { dialogRows, messageRows, threadHeading } from '../src/chat-view.js';
import { messageRecord } from '../src/chat-history.js';
import { safePhoto } from '../src/people-data.js';

const row = { id: 8, tutor_id: 3, name: 'Физика 10 <б>', member_count: 7, unread_count: 2 };
const context = {
  kind: 'group',
  target: chatTarget('group', row, { user_id: 3, role: 'tutor' }),
  esc: (value) => String(value).replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;'),
  avatarUrl: (path) => safePhoto(path, 'https://example.test'),
};
const first = { id: 41, sender_id: 6, sender_name: 'Ника', created_at: '2026-03-01T10:00:00Z' };

test('в группе видны разные авторы и их аватары, текст проходит экранирование', () => {
  const author = messageRecord({ ...first, text: '<img src=x>', avatar_url: '/images/6' }, 'group');
  const second = messageRecord({ ...first, id: 42, sender_id: 8, sender_name: 'Оля', text: 'Привет', avatar_url: 'data:image/png;base64,hi' }, 'group');
  const html = messageRows([author, second], context);
  assert.match(html, /Ника/);
  assert.match(html, /Оля/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /https:\/\/example.test\/images\/6/);
  assert.doesNotMatch(html, /<img src=x>|data:image/);
});

test('выбранная группа сохраняет счётчик, пока пользователь смотрит события', () => {
  const unread = dialogRows([row], { target: context.target, reading: () => false }, context);
  const read = dialogRows([row], { target: context.target, reading: () => true }, context);
  assert.match(unread, /Непрочитанных сообщений: 2/);
  assert.doesNotMatch(read, /Непрочитанных/);
  assert.match(threadHeading(row, context), /Физика 10 &lt;б&gt;/);
  assert.match(threadHeading(row, context), /7 участников/);
});

test('карточка ведёт на id события, а приватная карточка не выводится даже при наличии текста', () => {
  const system = { ...first, text: 'Личные данные', event: { id: 45, title: 'Тема', event_type: 'lesson', status: 'cancelled' } };
  const rendered = messageRows([messageRecord(system, 'group')], context);
  assert.match(rendered, /data-chat-event="45"/);
  assert.match(rendered, /Событие отменено/);
  assert.doesNotMatch(rendered, /Личные данные/);
  system.event.partial_group = true;
  assert.equal(messageRows([messageRecord(system, 'group')], context), '');
});
