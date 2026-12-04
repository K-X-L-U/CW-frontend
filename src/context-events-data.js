const pageSize = 100;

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
