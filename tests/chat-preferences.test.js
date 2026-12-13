import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareDialog, saveChatView, saveGroupAvatar } from '../src/chat-preferences.js';
import { subjectAvatar, subjectCatalog } from '../src/subject-avatar.js';
import { viewFor, visibleMessages, visibleSummary } from '../src/chat-visibility.js';

const user = { user_id: 3, role: 'tutor' };
const target = { actorId: 3, kind: 'match', id: 8 };
const tail = { id: 15, created_at: '2026-01-03T00:00:00Z', text: 'Содержимое' };
const dialog = { id: 8, last_message_at: tail.created_at, last_message: tail.text, unread_count: 2 };
function local() {
  const values = new Map();
  return { user, target, storage: { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key) }, values };
}

test('скрытие изолировано по аккаунту и разделу, без текста и записи на сервер', async () => {
  const opts = local();
  const view = viewFor('hide', tail);
  await saveChatView(opts, view);
  const read = (user, kind) => prepareDialog(dialog, { ...opts, kind, user }).chat_view;
  assert.equal(read(user, 'match').hidden, true);
  assert.equal(read(user, 'group'), null);
  assert.equal(read({ user_id: 4 }, 'match'), null);
  assert.doesNotMatch([...opts.values.values()].join(), /Содержимое/);
  await saveChatView(opts, viewFor('restore'));
  assert.equal(read(user, 'match'), null);
});

test('последняя граница скрывает и текст, и счётчик. Новое сообщение возвращает чат без старых строк', () => {
  const view = viewFor('hide', tail);
  for (const row of [dialog, { ...dialog, last_message_id: 15 }, { id: 8, last_message: 'Текст' }]) {
    const summary = visibleSummary({ ...row, chat_view: view });
    assert.equal(summary.chat_view.hidden, true);
    assert.equal(summary.last_message, null);
    assert.equal(summary.unread_count, 0);
  }
  for (const delta of [{ last_message_id: 16 }, { last_message_at: '2026-01-03T00:00:01Z' }]) {
    const summary = visibleSummary({ ...dialog, ...delta, last_message: 'Новое', chat_view: view });
    assert.equal(summary.chat_view.hidden, false);
    assert.equal(summary.last_message, 'Новое');
  }
  assert.deepEqual(visibleMessages([{ id: 1 }, tail, { id: 16 }], view), [{ id: 16 }]);
  assert.equal(visibleSummary({ chat_view: viewFor('hide', null), last_message_id: 1 }).chat_view.hidden, false);
  assert.throws(() => viewFor('clear', undefined));
});

test('старая группа без истории использует время превью. Устаревший счётчик не раскрывает прежний текст', () => {
  const view = viewFor('hide', null, dialog);
  assert.equal(visibleSummary({ ...dialog, chat_view: view }).chat_view.hidden, true);
  assert.equal(visibleSummary({ ...dialog, last_message_at: null, chat_view: view }).last_message, null);
  const next = { ...tail, id: 16, created_at: '2026-01-03T00:00:20Z' };
  assert.equal(visibleSummary({ ...dialog, last_message_at: next.created_at, chat_view: view }).chat_view.hidden, false);
  assert.deepEqual(visibleMessages([tail, next], view), [next]);
});

test('серверная операция ограничена текущим диалогом. При отказе нет незаметного перехода к локальному режиму', async () => {
  const opts = local();
  opts.user = { ...user, capabilities: ['chat_visibility'] };
  const expected = { through_id: 15, hidden: false };
  opts.request = async (path, init) => {
    assert.equal(path, '/api/chats/8/view');
    assert.equal(init.method, 'PUT');
    assert.deepEqual(JSON.parse(init.body), expected);
    return expected;
  };
  assert.deepEqual(await saveChatView(opts, viewFor('clear', tail)), expected);
  await assert.rejects(saveChatView({ ...opts, request: async () => ({}) }, viewFor('clear', tail)));
  await assert.rejects(saveChatView({ ...opts, request: async () => { throw new Error('Сбой'); } }, viewFor('hide', tail)), /Сбой/);
  assert.equal(opts.values.size, 0);
});

test('при ошибке хранилища и неверном аккаунте нет подтверждения', async () => {
  const opts = local();
  opts.storage.setItem = () => { throw new Error('quota'); };
  await assert.rejects(saveChatView(opts, viewFor('hide', tail)), /браузер/);
  await assert.rejects(saveChatView({ ...opts, user: { user_id: 4 } }, viewFor('hide', tail)), /аккаунт/);
});

const group = { ...target, kind: 'group', canCreate: true, ownerId: 3 };
const math = { slug: 's0', name: 'Математика' };

test('каталог без дублей. Пиктограммы предметов, безопасный резерв для нового названия', () => {
  const rows = subjectCatalog([math, math, { name: 'Химия', slug: 's1' }, { name: 'Астрофизика', slug: 'new' }]);
  assert.equal(rows.length, 3);
  assert.match(subjectAvatar(rows[0]), /π/);
  assert.match(subjectAvatar(rows[1]), /<svg/);
  assert.match(subjectAvatar({ name: 'ИЗО', slug: 'art' }), /<svg/);
  assert.match(subjectAvatar({ name: 'Геометрия', slug: 'math_geometry' }), /<svg/);
  assert.match(subjectAvatar({ name: 'Вязание', slug: 'craft' }), /Вя/);
  assert.doesNotMatch(subjectAvatar({ name: '<img src=x>', slug: 'new' }), /<img/);
  assert.throws(() => subjectCatalog([{ name: 'x', slug: '' }]));
  assert.throws(() => subjectCatalog({}));
});

test('аватарка принадлежит группе, доступна для изменения только владельцу и сбрасывается', async () => {
  const opts = { ...local(), target: group, kind: 'group' };
  await saveGroupAvatar(opts, math);
  assert.deepEqual(prepareDialog(dialog, opts).avatar_subject, math);
  assert.equal(prepareDialog(dialog, { ...opts, kind: 'match' }).avatar_subject, null);
  await assert.rejects(saveGroupAvatar({ ...opts, target: { ...group, ownerId: 4 } }, math));
  await assert.rejects(saveGroupAvatar({ ...opts, user: { ...user, role: 'student' } }, math));
  await saveGroupAvatar(opts, null);
  assert.equal(prepareDialog(dialog, opts).avatar_subject, null);
});

test('PATCH передаёт только slug и проверяет принадлежность ответа', async () => {
  const opts = { ...local(), user: { ...user, capabilities: ['group_avatar'] }, target: group };
  opts.request = async (path, init) => {
    assert.equal(path, '/api/groups/8');
    assert.equal(init.method, 'PATCH');
    assert.deepEqual(JSON.parse(init.body), { avatar_subject_slug: 's0' });
    return { id: 8, tutor_id: 3, avatar_subject: math };
  };
  assert.deepEqual(await saveGroupAvatar(opts, math), math);
  await assert.rejects(saveGroupAvatar({ ...opts, request: async () => ({ id: 9, tutor_id: 3, avatar_subject: math }) }, math));
  assert.equal(opts.values.size, 0);
});
