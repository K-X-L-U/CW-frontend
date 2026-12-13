import { localDateToIso } from './study-data.js';

export const week = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const presets = [
  ['none', 'Не повторять'], ['day', 'Ежедневно'], ['week', 'Каждую неделю'],
  ['workdays', 'По будням'], ['fortnight', 'Раз в две недели'], ['month', 'Ежемесячно'], ['custom', 'Настроить'],
];

const weekday = (date) => new Date(`${date}T12:00`).getDay() || 7;

export function repeatRule({ preset, unit, interval, weekdays, ending, until, count, timezone }, date) {
  if (preset === 'none') return null;
  const custom = preset === 'custom';
  const step = custom ? Number(interval) : preset === 'fortnight' ? 2 : 1;
  const freq = custom ? unit : ['workdays', 'fortnight'].includes(preset) ? 'week' : preset;
  if (!['day', 'week', 'month'].includes(freq) || !Number.isSafeInteger(step) || step < 1) {
    throw new Error('Укажите положительный целый интервал повторения.');
  }
  const rule = { unit: freq, interval: step, timezone: timezone || Intl.DateTimeFormat().resolvedOptions().timeZone };
  if (freq === 'week') {
    const days = custom ? weekdays : preset === 'workdays' ? [1, 2, 3, 4, 5] : [weekday(date)];
    if (!days?.length || !days.every((id) => Number.isInteger(id) && id >= 1 && id <= 7)) {
      throw new Error('Выберите хотя бы один день недели.');
    }
    rule.weekdays = [...new Set(days)].sort((a, b) => a - b);
  }
  if (ending === 'until') {
    if (!localDateToIso(`${until}T12:00`) || until < date) throw new Error('Укажите дату не раньше первого события.');
    rule.until = until;
  }
  if (ending === 'count') {
    if (!Number.isSafeInteger(Number(count)) || Number(count) < 1) throw new Error('Укажите число повторений.');
    rule.count = Number(count);
  }
  return rule;
}

export function describeRepeat(rule) {
  if (!rule) return 'Нет';
  const { unit, interval, weekdays, until, count } = rule;
  const dayList = weekdays?.map((id) => week[id - 1]).join(', ');
  const endings = until ? 'до ' + new Date(`${until}T12:00`).toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' })
    : count ? `всего ${count}` : '';
  const label = { day: 'Ежедневно', week: 'Еженедельно', month: 'Ежемесячно' };
  const per = { day: 'дн.', week: 'нед.', month: 'мес.' };
  const cadence = interval === 1 ? dayList || label[unit] : `Раз в ${interval} ${per[unit]}`;
  return [cadence, interval > 1 && dayList, endings].filter(Boolean).join(' · ');
}

export function mountRepeat(root, { item, date, signal }) {
  const rule = item?.recurrence;
  const tz = rule?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  root.innerHTML = `<details class="ee-block">
    <summary><span>Повторять</span><strong></strong></summary>
    <div class="ee-stack">
      <label>Частота<select name="preset">${presets.map(([value, name]) =>
        `<option value="${value}">${name}</option>`).join('')}</select></label>
      <div class="ee-stack" data-custom>
        <div class="ee-pair">
          <label>Интервал<input name="interval" type="number" step="1" min="1" value="1"></label>
          <label>Период<select name="unit"><option value="day">Дни</option>
            <option value="week">Недели</option><option value="month">Месяцы</option></select></label>
        </div>
        <div class="ee-week" role="group" aria-label="Дни недели">
          ${week.map((label, index) => `<label><input type="checkbox" name="weekday" value="${index + 1}"><span>${label}</span></label>`).join('')}
        </div>
      </div>
      <div data-until class="ee-stack">
        <label>Завершение<select name="ending"><option value="never">Без даты окончания</option>
          <option value="until">По дате</option><option value="count">По количеству</option></select></label>
        <label>До даты включительно<input type="date" name="until"></label>
        <label>Всего событий<input type="number" name="count" min="1" step="1" value="10"></label>
        <small></small>
      </div>
    </div>
  </details>`;
  const field = (name) => root.querySelector(`[name="${name}"]`);
  const days = [...root.querySelectorAll('[name="weekday"]')];
  field('preset').value = rule ? 'custom' : 'none';
  field('interval').value = rule?.interval ?? 1;
  field('unit').value = rule?.unit || 'week';
  field('ending').value = rule?.until ? 'until' : rule?.count ? 'count' : 'never';
  field('count').value = rule?.count ?? 10;
  field('until').value = rule?.until || '';
  root.querySelector('small').textContent = 'Часовой пояс серии · ' + tz;
  let dayTouched = Boolean(rule?.weekdays);
  for (const day of days) day.checked = Boolean(rule?.weekdays?.includes(Number(day.value)));
  function read() {
    return repeatRule({
      preset: field('preset').value, unit: field('unit').value, interval: field('interval').value,
      weekdays: days.filter((day) => day.checked).map((day) => Number(day.value)), timezone: tz,
      ending: field('ending').value, until: field('until').value, count: field('count').value,
    }, date());
  }
  function update(event) {
    dayTouched ||= event?.target.name === 'weekday';
    const preset = field('preset').value;
    if (!dayTouched) for (const day of days) day.checked = Number(day.value) === weekday(date());
    field('preset').querySelector('[value="week"]').textContent = `Каждую неделю · ${week[weekday(date()) - 1]}`;
    field('until').min = date();
    root.querySelector('[data-custom]').hidden = preset !== 'custom';
    root.querySelector('.ee-week').hidden = field('unit').value !== 'week';
    root.querySelector('[data-until]').hidden = preset === 'none';
    for (const choice of ['until', 'count']) field(choice).parentElement.hidden = field('ending').value !== choice;
    const label = root.querySelector('strong');
    try {
      label.textContent = describeRepeat(read());
    } catch (error) {
      label.textContent = error.message;
    }
  }
  root.addEventListener('input', update, { signal });
  update();
  return { read, update };
}
