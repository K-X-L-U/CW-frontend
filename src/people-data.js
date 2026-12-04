export function profilePayload(values, role) {
  const data = {
    display_name: values.get('display_name').trim(),
    bio: values.get('bio').trim(),
    education_level: values.get('education_level'),
    hours_per_week: Number(values.get('hours_per_week')),
    subjects: values.getAll('subjects'),
  };
  if (role === 'tutor') data.price_per_hour = Number(values.get('price_per_hour'));
  return data;
}

export function safePhoto(value, api) {
  const path = String(value || '').trim();
  if (!/^https?:\/\//i.test(path) && !/^\/(?![\\/])/.test(path)) return '';
  try {
    const url = new URL(path, api);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}
