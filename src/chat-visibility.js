import { validId } from './chat-data.js';

export function viewFor(action, tail, summary) {
  if (action === 'restore') return null;
  if (!['clear', 'hide'].includes(action) || (tail !== null && !validId(tail?.id))) {
    throw new Error('Сначала дождитесь загрузки переписки.');
  }
  return {
    through_id: tail?.id ?? 0,
    through_at: tail?.created_at ?? summary?.last_message_at ?? null,
    unread: validId(summary?.unread_count) ? summary.unread_count : 0,
    hidden: action === 'hide',
  };
}

export function checkedView(value) {
  if (value == null || (value.through_id === null && value.hidden === false)) return null;
  if ((!validId(value.through_id) && value.through_id !== 0) || typeof value.hidden !== 'boolean') {
    throw new Error('Не удалось проверить настройки переписки.');
  }
  const time = typeof value.through_at === 'string' && Number.isFinite(Date.parse(value.through_at))
    ? value.through_at : null;
  return { through_id: value.through_id, hidden: value.hidden, through_at: time, unread: validId(value.unread) ? value.unread : 0 };
}

export function visibleSummary(row) {
  const view = row.chat_view;
  if (!view) return row;
  const time = Date.parse(row.last_message_at);
  let fresh;
  if (validId(row.last_message_id) && (view.through_id > 0 || !view.through_at)) {
    fresh = row.last_message_id > view.through_id;
  } else if (Number.isFinite(time)) {
    // Legacy groups can expose a timestamp before the history API is enabled.
    fresh = view.through_at ? time > Date.parse(view.through_at) : view.through_id === 0;
  } else {
    fresh = validId(row.unread_count) && row.unread_count > (view.unread ?? 0);
  }
  if (fresh) return { ...row, chat_view: { ...view, hidden: false } };
  return { ...row, last_message: null, last_message_at: null, unread_count: 0 };
}

export function visibleMessages(rows, view) {
  if (!view) return rows;
  if (view.through_id === 0 && view.through_at) {
    const time = Date.parse(view.through_at);
    return rows.filter(message => Date.parse(message.created_at) > time);
  }
  return rows.filter(message => message.id > view.through_id);
}
