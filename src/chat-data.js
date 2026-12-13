export const validId = (id) => Number.isSafeInteger(id) && id > 0;
export const roleLabel = (role) => role === 'tutor' ? 'Преподаватель' : role === 'student' ? 'Ученик' : 'Собеседник';

export function chatTarget(kind, row, user) {
  const accountId = user?.user_id ?? user?.id;
  if (!validId(row?.id)) throw new Error('Сервер вернул неверный номер диалога.');
  if (kind === 'match') {
    return {
      kind, id: row.id, name: row.display_name || 'Собеседник', actorId: accountId,
      canCreate: validId(accountId) && user.role === 'tutor' && row.role === 'student',
    };
  }
  return {
    kind, id: row.id, name: row.name || 'Группа', actorId: accountId, ownerId: row.tutor_id,
    canCreate: validId(accountId) && user.role === 'tutor' && row.tutor_id === accountId,
  };
}

const plurals = new Intl.PluralRules('ru');
const endings = { one: 'участник', few: 'участника', many: 'участников' };

export function memberCount(count) {
  return validId(count) ? `${count} ${endings[plurals.select(count)]}` : 'Учебная группа';
}

export function chatPreview(kind, row) {
  if (typeof row.last_message === 'string' && row.last_message.trim()) return row.last_message;
  if (kind === 'match') return roleLabel(row.role);
  const title = row.next_event?.title;
  return title && row.next_event?.event_type !== 'personal' && !row.next_event?.partial_group
    ? `Далее · ${title}` : memberCount(row.member_count);
}

export function groupMembers(group, response) {
  const legacy = Array.isArray(response);
  const rows = legacy ? response : response?.members;
  if (!validId(group.tutor_id) || !Array.isArray(rows)
    || (!legacy && (response.id !== group.id || response.tutor_id !== group.tutor_id))) {
    throw new Error('Не удалось проверить состав группы.');
  }
  const members = new Map([[group.tutor_id, { user_id: group.tutor_id, display_name: 'Преподаватель', role: 'tutor' }]]);
  for (const row of rows) {
    if (!validId(row?.user_id)) throw new Error('Некорректный номер участника.');
    const role = row.user_id === group.tutor_id ? 'tutor' : 'student';
    members.set(row.user_id, { ...row, role, display_name: row.display_name || roleLabel(role) });
  }
  return [...members.values()];
}

export function groupCandidates(matches, members) {
  if (!Array.isArray(matches)) throw new Error('Не удалось загрузить список учеников.');
  const ids = new Set(members.map(({ user_id }) => user_id));
  const candidates = new Map();
  for (const match of matches) {
    if (match?.role === 'student' && validId(match.user_id) && !ids.has(match.user_id)) candidates.set(match.user_id, match);
  }
  return [...candidates.values()];
}

export function visibleEvent(event, kind) {
  if (!validId(event?.id) || !['lesson', 'homework'].includes(event.event_type)
    || (kind === 'group' && event.partial_group)) return null;
  const { id, title, event_type, scheduled_at, due_date, status, series_id } = event;
  return { id, title, event_type, scheduled_at, due_date, status, series_id };
}

export function notificationLink(item, actions) {
  if (!validId(item?.entity_id)) return null;
  const links = {
    match: { open: actions.onOpenMatch, label: 'Открыть переписку' },
    group: { open: actions.onOpenGroup, label: 'Открыть группу' },
    event: { open: actions.onOpenEvent, label: 'Открыть событие' },
  };
  const entry = links[item.entity_type];
  return typeof entry?.open === 'function' ? entry : null;
}
