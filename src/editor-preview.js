import { queryEvents } from './event-api.js';
import { validId } from './editor-data.js';

const label = new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short' });
const lessonRow = row => validId(row?.id) && typeof row.title === 'string' && Number.isFinite(Date.parse(row.scheduled_at));

export async function preview(options, targets, timing) {
  const { item, request, signal, modern } = options;
  if (!modern) {
    // Older servers only store the start. Use the same one-hour interval as the legacy form.
    const target = timing ? undefined : {
      kind: targets[0].group_id ? 'group' : 'match', id: targets[0].group_id || targets[0].match_id,
    };
    const { items } = await queryEvents({ ...options, target }, {});
    const all = items.filter(row => row.event_type === 'lesson' && row.id !== item?.id && lessonRow(row));
    if (timing) {
      const overlaps = all.map(row => ({ ...row, ends_at: new Date(Date.parse(row.scheduled_at) + 3600000).toISOString() }))
        .filter(row => Date.parse(row.scheduled_at) < Date.parse(timing.ends_at)
          && Date.parse(row.ends_at) > Date.parse(timing.scheduled_at));
      return { conflicts: overlaps };
    }
    const now = Date.now();
    const next = all.filter(row => Date.parse(row.scheduled_at) > now)
      .sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at) || a.id - b.id)[0];
    return { lessons: [], next_lesson: next };
  }
  const body = JSON.stringify({ targets, scheduled_at: timing?.scheduled_at, ends_at: timing?.ends_at, exclude_id: item?.id });
  const result = await request('/api/v2/events/preview', { method: 'POST', signal, body });
  if (!Array.isArray(result?.conflicts) || !Array.isArray(result.lessons ?? [])
    || result.lessons?.some(row => !lessonRow(row)) || (result.next_lesson != null && !lessonRow(result.next_lesson))) {
    throw new Error('Сервер вернул неполные сведения о занятиях.');
  }
  return result;
}

export function conflictsText(conflicts) {
  if (!Array.isArray(conflicts) || !conflicts.length) return '';
  const times = conflicts.map((row) => {
    const start = Date.parse(row?.scheduled_at);
    const end = Date.parse(row?.ends_at);
    if (!Number.isFinite(start) || !(end > start)) return 'Занятое время';
    return `${String(row.title || 'Урок')} · ${label.format(start)} – ${label.format(end)}`;
  });
  return 'В это время уже есть занятия.\n' + times.join('\n');
}

export function lessonChoices(root, options, onPreview) {
  const { lesson, item, signal, modern } = options;
  const select = root.querySelector('[name="lesson"]');
  const feedback = root.querySelector('small');
  let load;
  let next;
  let timer;
  let selected = lesson?.id || item?.lesson_id;
  function paint(rows) {
    select.replaceChildren(new Option('Без привязки', ''));
    const lessons = new Map(rows.map(row => [row.id, row]));
    if (lesson) lessons.set(lesson.id, lesson);
    for (const row of lessons.values()) {
      const time = Date.parse(row.scheduled_at);
      const date = Number.isFinite(time) ? ' · ' + label.format(time) : '';
      select.add(new Option(row.title + date, String(row.id)));
    }
    if (selected && !lessons.has(selected)) select.add(new Option('Урок №' + selected, String(selected)));
    select.value = String(selected || '');
  }
  select.addEventListener('change', () => { selected = Number(select.value) || null; }, { signal });
  signal.addEventListener('abort', () => {
    load?.abort();
    clearTimeout(timer);
  }, { once: true });
  root.querySelector('label').hidden = !modern && !selected;
  paint([]);
  function refresh(targets) {
    load?.abort();
    clearTimeout(timer);
    next = null;
    onPreview();
    feedback.textContent = '';
    paint([]);
    if (!targets.length || signal.aborted) return;
    const controller = new AbortController();
    load = controller;
    timer = setTimeout(async () => {
      try {
        const data = await preview({ ...options, signal: controller.signal }, targets);
        if (controller.signal.aborted) return;
        next = data.next_lesson;
        paint(data.lessons || []);
        onPreview();
      } catch (error) {
        if (!controller.signal.aborted) feedback.textContent = 'Не удалось найти уроки. ' + error.message;
      }
    }, 200);
  }
  return { refresh, next: () => next, selected: () => selected };
}
