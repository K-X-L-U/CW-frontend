import { validId } from './chat-data.js';
import { messagePath } from './chat-history.js';
import { checkedView, visibleSummary } from './chat-visibility.js';
import { checkedSubject } from './subject-avatar.js';

export const supports = (user, flag) => Array.isArray(user.capabilities) && user.capabilities.includes(flag);

function preferenceKey(user, target, type) {
  const account = user.user_id ?? user.id;
  if (!validId(account) || account !== target.actorId) throw new Error('Не удалось проверить аккаунт.');
  return `tm:${account}:${messagePath(target)}:${type}`;
}

function local(options, target, type, value) {
  const key = preferenceKey(options.user, target, type);
  try {
    const storage = options.storage ?? globalThis.localStorage;
    if (value === undefined) return JSON.parse(storage.getItem(key) ?? 'null');
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(value));
    return value;
  } catch (cause) {
    throw new Error('Не удалось открыть настройки чата в браузере. Проверьте доступ к хранилищу.', { cause });
  }
}

export function prepareDialog(row, options) {
  const { user, kind } = options;
  const target = { actorId: user.user_id ?? user.id, kind, id: row.id };
  const synced = supports(user, 'chat_visibility');
  let chat_view = checkedView(synced ? row.chat_view : local(options, target, 'view'));
  if (!synced && chat_view?.hidden && !visibleSummary({ ...row, chat_view }).chat_view.hidden) {
    chat_view = local(options, target, 'view', { ...chat_view, hidden: false });
  }
  const avatar_subject = kind === 'group' ? checkedSubject(supports(user, 'group_avatar')
    ? row.avatar_subject : local(options, target, 'avatar')) : null;
  return { ...row, chat_view, avatar_subject };
}

export async function saveGroupAvatar(options, subject) {
  const { user, target, request, signal } = options;
  preferenceKey(user, target, 'avatar');
  if (target.kind !== 'group' || user.role !== 'tutor' || !target.canCreate || target.actorId !== target.ownerId) {
    throw new Error('Значок может изменить только владелец группы.');
  }
  const value = checkedSubject(subject);
  if (!supports(user, 'group_avatar')) return local(options, target, 'avatar', value);
  const result = await request(`/api/groups/${target.id}`, {
    method: 'PATCH', body: JSON.stringify({ avatar_subject_slug: value?.slug ?? null }), signal,
  });
  if (result?.id !== target.id || result.tutor_id !== target.actorId || result.avatar_subject === undefined
    || result.avatar_subject?.slug !== value?.slug) throw new Error('Сервер не подтвердил значок группы.');
  return checkedSubject(result.avatar_subject);
}

export async function saveChatView(options, value) {
  const { user, target, request, signal } = options;
  preferenceKey(user, target, 'view');
  const view = checkedView(value);
  if (!supports(user, 'chat_visibility')) return local(options, target, 'view', view);
  const payload = { through_id: view?.through_id ?? null, hidden: Boolean(view?.hidden) };
  const result = await request(`${messagePath(target)}/view`, { method: 'PUT', body: JSON.stringify(payload), signal });
  if (result?.through_id !== payload.through_id || result.hidden !== payload.hidden) {
    throw new Error('Сервер не подтвердил изменение переписки.');
  }
  return view ? payload : null;
}
