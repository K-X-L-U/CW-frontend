import { matchName } from './study-data.js';
import { validId, isTarget } from './editor-data.js';

export function eventSources(item, target) {
  if (item) {
    // A linked lesson can address a subset. Its chat alone cannot determine who receives the assignment.
    if (Object.hasOwn(item, 'targets')) {
      if (!Array.isArray(item.targets) || !item.targets.every(isTarget)) return [];
      const missing = item.targets.some(source => source.group_id && (item.partial_group || source.partial_group)
        && !source.student_ids);
      return missing ? [] : item.targets;
    }
    if (validId(item.group_id) && item.match_id == null) {
      if (!isTarget(item) || (item.partial_group && !item.student_ids)) return [];
      return [{ group_id: item.group_id, ...(item.student_ids && { student_ids: item.student_ids }) }];
    }
    if (validId(item.match_id) && item.group_id == null) return [{ match_id: item.match_id }];
    return [];
  }
  if (target?.kind === 'match') return [{ match_id: target.id }];
  if (target?.kind === 'group') return [{ group_id: target.id }];
  return [];
}

export function asDirectory(raw, owner, modern) {
  if (!Array.isArray(raw?.groups) || !Array.isArray(raw?.matches)) throw new Error('Список получателей недоступен.');
  const groups = new Map();
  const matches = new Map();
  for (const group of raw.groups) {
    if (!validId(group?.id) || (group.tutor_id !== owner && (!modern || group.tutor_id != null))) continue;
    if (modern && !Array.isArray(group.members)) throw new Error('Состав группы недоступен.');
    groups.set(group.id, {
      id: group.id, name: String(group.name || 'Группа'), members: modern ? membersById(group.members) : undefined,
    });
  }
  for (const match of raw.matches) {
    if (!validId(match?.id) || !validId(match.user_id) || match.role !== 'student') continue;
    matches.set(match.id, { id: match.id, user_id: match.user_id, name: matchName(match) });
  }
  return { groups, matches };
}

export function membersById(members) {
  if (!Array.isArray(members)) throw new Error('Неверные данные участников.');
  const result = new Map();
  for (const member of members) {
    if (!validId(member?.user_id)) throw new Error('В списке участников неверный идентификатор.');
    result.set(member.user_id, String(member.display_name || `Ученик #${member.user_id}`));
  }
  return result;
}

export function summarizeTargets({ groups, matches }, selected) {
  const sources = [];
  const names = [];
  const students = new Set();
  for (const [groupId, group] of groups) {
    const ids = selected.groups.get(groupId);
    if (!ids?.size) continue;
    if (!group.members) throw new Error('Дождитесь загрузки участников.');
    const picked = [];
    for (const id of ids) {
      if (!group.members.has(id)) throw new Error('Состав группы изменился. Проверьте получателей.');
      picked.push(id);
      students.add(id);
    }
    const subset = group.members.size !== picked.length;
    names.push(subset ? `${group.name} (${picked.length} из ${group.members.size})` : group.name);
    // An explicit audience must stay explicit even when the roster has shrunk to exactly those students.
    const explicit = subset || selected.explicitGroups.has(groupId);
    sources.push(explicit ? { group_id: groupId, student_ids: picked } : { group_id: groupId });
  }
  for (const [matchId, match] of matches) {
    if (!selected.matches.has(matchId)) continue;
    sources.push({ match_id: matchId });
    names.push(match.name);
    students.add(match.user_id);
  }
  return { targets: sources, count: students.size, names };
}

export function initialSelection(directory, sources) {
  const groups = new Map();
  const explicitGroups = new Set();
  const matches = new Set();
  for (const source of sources) {
    if (source.group_id) {
      const group = directory.groups.get(source.group_id);
      if (!group?.members) throw new Error('Нет доступа к составу группы.');
      if (source.student_ids) explicitGroups.add(source.group_id);
      const ids = new Set(source.student_ids ?? group.members.keys());
      if (ids.size) groups.set(source.group_id, ids);
    } else {
      if (!directory.matches.has(source.match_id)) throw new Error('Ученик больше не доступен для назначения.');
      matches.add(source.match_id);
    }
  }
  return { groups, matches, explicitGroups };
}
