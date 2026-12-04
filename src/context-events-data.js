const pageSize = 100;

export function canManageContextEvent(target, event) {
  if (!target.canCreate || !event || !Number.isSafeInteger(event.id) || event.id < 1
    || !Number.isSafeInteger(target.actorId) || target.actorId < 1
    || !Number.isSafeInteger(target.id) || target.id < 1 || !Object.hasOwn(event, 'created_by')) return false;
  if (target.kind === 'group') {
    return target.ownerId === target.actorId && event.group_id === target.id && event.match_id == null;
  }
  return target.kind === 'match' && event.match_id === target.id && event.group_id == null
    && event.created_by === target.actorId;
}

export function createEventCancellation(request, events, signal) {
  let item = null;
  let pending = false;
  return {
    get item() { return item; },
    get pending() { return pending; },
    select(event) { item = event; },
    dismiss() {
      if (!item || pending) return false;
      item = null;
      return true;
    },
    async confirm() {
      if (!item || pending || signal.aborted) return false;
      const { id } = item;
      pending = true;
      try {
        await request(`/api/events/${id}`, { method: 'DELETE', signal });
        if (signal.aborted) return false;
        events.delete(id);
        item = null;
        return true;
      } finally {
        pending = false;
      }
    },
  };
}

export function splitContextEventsByTime(dayRows, now) {
  const upcoming = [];
  const past = [];
  for (const [day, rows] of dayRows) {
    if (!day) continue;
    const firstUpcoming = rows.findIndex(({ date }) => date >= now);
    if (firstUpcoming !== 0) past.push([day, firstUpcoming < 0 ? rows : rows.slice(0, firstUpcoming)]);
    if (firstUpcoming >= 0) upcoming.push([day, rows.slice(firstUpcoming)]);
  }
  return { upcoming, past: past.reverse() };
}

export async function loadContextEventPage(request, targetField, id, offset, previousPage, signal) {
  const params = new URLSearchParams({ [targetField]: id, limit: pageSize, offset });
  const result = await request(`/api/events?${params}`, { signal });
  if (!Array.isArray(result)) throw new Error('Сервер вернул неверный формат расписания.');
  const signature = result.map(({ id }) => id).join(',');
  if (result.length && signature === previousPage) {
    throw new Error('Сервер повторил страницу расписания. Попробуйте загрузить снова.');
  }
  return {
    items: result.filter((item) => item[targetField] === id),
    offset: offset + result.length,
    signature,
    complete: result.length < pageSize,
  };
}
