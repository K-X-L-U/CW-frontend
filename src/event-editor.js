import { mountAttachments } from './attachments.js';
import { dateSummary, pickTime } from './editor-calendar.js';
import { buildEvent, initialTime, readTimes } from './editor-data.js';
import { conflictsText, lessonChoices, preview } from './editor-preview.js';
import { mountRecipients } from './editor-recipients.js';
import { mountRepeat } from './editor-repeat.js';
import { enhanced, saveEvent } from './event-api.js';
import { openSheet } from './sheet.js';
import './event-editor.css';

const typeNames = { lesson: 'Урок', homework: 'ДЗ', personal: 'Личное' };
const actions = { lesson: 'Запланировать урок', homework: 'Выдать задание', personal: 'Создать событие' };
const recentDurations = new Map();

function kinds({ user, item, lesson, target }) {
  if (user.role === 'student' || item?.event_type === 'personal') return ['personal'];
  if (lesson) return ['homework'];
  if (item) return [item.event_type];
  return target ? ['lesson', 'homework'] : ['lesson', 'homework', 'personal'];
}

function editorMarkup(options, types) {
  const { item, esc } = options;
  return `<form class="event-editor" novalidate>
    <fieldset class="ee-stack">
      <div class="ee-types" role="group" aria-label="Тип события">
        ${types.map(type => `<button type="button" data-type="${type}">${typeNames[type]}</button>`).join('')}
      </div>
      <label>Название<input name="title" maxlength="160" placeholder="Например, квадратные уравнения" required></label>
      <label>Описание<textarea name="description" rows="2" placeholder="О чём нужно помнить?"></textarea></label>
      <div data-recipients-field></div>
      <button type="button" class="ee-block ee-date" data-time><span></span><strong></strong></button>
      ${item?.series_id ? `<label>Применить изменения
        <select name="scope">
          <option value="one">Только это событие</option>
          <option value="following">Это и последующие</option>
          <option value="all">Всю серию</option>
        </select></label>` : ''}
      <div data-repeat></div>
      <label class="ee-check" data-shift hidden><input type="checkbox" name="shift">Сдвинуть общие сроки связанных ДЗ вместе с уроком</label>
      <div data-lessons class="ee-stack">
        <label>Связать с уроком<select name="lesson"></select></label>
        <small role="status"></small>
      </div>
      <details class="ee-block" data-links>
        <summary><span>Материалы</span></summary>
        <div class="ee-stack">
          <label>Ссылка на встречу<input type="url" name="meeting" placeholder="https://"></label>
          <label>Материалы<textarea name="materials" rows="2" placeholder="Каждая ссылка с новой строки"></textarea></label>
          <div data-files>${item?.attachments?.length
            ? `<small>Уже прикреплены · ${item.attachments.map(file => esc(file.name)).join(', ')}</small>` : ''}
            <div data-picker></div>
          </div>
        </div>
      </details>
      <small data-limits></small>
      <div data-conflicts hidden role="alert">
        <p></p><button class="ui-button ui-button-outline" type="button" data-confirm>Всё равно запланировать</button>
      </div>
      <div class="ee-error" role="alert" data-feedback></div>
      <div class="ee-actions">
        <button type="button" class="ui-button ui-button-outline" data-cancel>Отмена</button>
        <button type="submit" class="ui-button ui-button-primary"></button>
      </div>
    </fieldset>
  </form>`;
}

function limits({ modern, item }, type) {
  if (modern) return '';
  if (type === 'personal') return 'Для сохранения личных событий требуется обновление сервера.';
  return 'Сейчас сервер сохраняет название, дату, время и одну ссылку на материалы'
    + (type === 'lesson' ? '. Длительность урока по умолчанию — 60 минут' : '')
    + (item ? '. Получатели не изменятся.' : '. Остальные параметры требуют обновления сервера.');
}

export function openEventEditor(input) {
  const { item, user, lesson, trigger, onSaved } = input;
  const title = item ? 'Изменить событие' : lesson ? 'Домашнее задание' : 'Новое событие';
  let picker;
  const sheet = openSheet({ title, trigger, signal: input.signal, onBack: () => picker?.close() });
  const { body, signal } = sheet;
  const options = { ...input, signal, modern: enhanced(user) };
  const types = kinds(input);
  let type = types[0];
  const duration = options.modern ? recentDurations.get(user.user_id) || 60 : 60;
  const times = Object.fromEntries(types.map(kind => [kind, initialTime(kind, input.date, item ? 60 : duration, item)]));
  body.innerHTML = editorMarkup(options, types);
  const find = (selector) => body.querySelector(selector);
  const form = find('form');
  const field = (name) => form.elements.namedItem(name);
  const feedback = find('[data-feedback]');
  const conflicts = find('[data-conflicts]');
  const submit = find('[type=submit]');
  const timeButton = find('[data-time]');
  const links = find('[data-links]');
  field('title').value = item?.title || '';
  field('description').value = item?.description || '';
  field('meeting').value = item?.meeting_link || '';
  field('materials').value = item?.material_links?.join('\n') || item?.resource_link || '';
  links.open = Boolean(field('meeting').value || field('materials').value || item?.attachments?.length);
  const repeat = mountRepeat(find('[data-repeat]'), { item, signal, date: () => times[type].date });
  const files = mountAttachments(find('[data-picker]'), { ...options, existing: item?.attachments || [] });
  const lessons = lessonChoices(find('[data-lessons]'), options, () => picker?.updateNext());
  let selected = [];
  const recipients = mountRecipients(find('[data-recipients-field]'), options, (targets) => {
    selected = targets;
    if (type === 'homework') lessons.refresh(targets);
  });

  function redraw() {
    for (const button of form.querySelectorAll('[data-type]')) {
      button.setAttribute('aria-pressed', String(button.dataset.type === type));
    }
    const personal = type === 'personal';
    const homework = type === 'homework';
    find('[data-recipients-field]').hidden = personal;
    links.hidden = personal;
    links.querySelector('summary span').textContent = homework ? 'Материалы и файлы' : 'Встреча и материалы';
    field('meeting').parentElement.hidden = homework;
    find('[data-files]').hidden = !homework;
    find('[data-lessons]').hidden = !homework;
    find('[data-limits]').textContent = limits(options, type);
    find('[data-shift]').hidden = !(type === 'lesson' && item?.scheduled_at && options.modern
      && Date.parse(item.scheduled_at) !== Date.parse(readTimes(type, times[type]).start));
    find('[data-repeat]').hidden = field('scope')?.value === 'one';
    timeButton.querySelector('span').textContent = homework ? 'Срок сдачи' : 'Дата и время';
    timeButton.querySelector('strong').textContent = dateSummary(type, times[type]);
    submit.textContent = item ? 'Сохранить изменения' : actions[type];
    repeat.update();
  }

  function changed() {
    feedback.textContent = '';
    conflicts.hidden = true;
  }
  form.addEventListener('input', changed, { signal });
  field('scope')?.addEventListener('change', redraw, { signal });
  form.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-cancel')) sheet.close();
    if (button.dataset.type && type !== button.dataset.type) {
      type = button.dataset.type;
      changed();
      redraw();
      lessons.refresh(type === 'homework' ? selected : []);
    }
    if (button === timeButton) {
      picker = pickTime({
        sheet, form, trigger: button, title, type, time: times[type], nextLesson: lessons.next,
        onApply(time) {
          times[type] = time;
          changed();
          redraw();
        },
        onClose() { picker = null; },
      });
    }
  }, { signal });
  redraw();
  if (window.matchMedia('(min-width: 701px)').matches) field('title').focus({ preventScroll: true });

  let last;
  let warning;
  const showConflicts = (message) => {
    conflicts.querySelector('p').textContent = message;
    conflicts.hidden = false;
  };
  async function save(confirm) {
    const fieldset = find('fieldset');
    if (fieldset.disabled || picker || signal.aborted) return;
    let saved;
    let signature;
    try {
      const payload = buildEvent({
        type, role: user.role, time: times[type], title: field('title').value, description: field('description').value,
        targets: type === 'personal' ? [] : recipients(),
        recurrence: field('scope')?.value === 'one' ? item.recurrence : repeat.read(),
        lessonId: lessons.selected(), meeting: field('meeting').value, materials: field('materials').value,
        shift: !find('[data-shift]').hidden && field('shift').checked,
      });
      const attachments = type === 'homework' ? files.getFiles() : [];
      const scope = field('scope')?.value || 'one';
      signature = JSON.stringify([payload, scope]);
      const accepted = confirm && signature === warning && !conflicts.hidden;
      fieldset.disabled = true;
      changed();
      const lifetime = AbortSignal.any([signal, AbortSignal.timeout(45000)]);
      const operation = { ...options, signal: lifetime };
      if (type === 'lesson' && !accepted) {
        submit.textContent = 'Проверяем время…';
        const result = await preview(operation, payload.targets, payload);
        lifetime.throwIfAborted();
        const overlap = conflictsText(result.conflicts);
        if (overlap) {
          warning = signature;
          showConflicts(overlap);
          return;
        }
      }
      if (accepted) payload.allow_conflict = true;
      const sameFiles = attachments.length === last?.attachments.length && attachments.every((file, i) => file === last.attachments[i]);
      if (last?.signature !== signature || last?.accepted !== accepted || !sameFiles) {
        last = { signature, attachments, accepted, key: crypto.randomUUID() };
      }
      submit.textContent = 'Сохраняем…';
      saved = await saveEvent(operation, payload, { item, files: attachments, key: last.key, scope });
    } catch (error) {
      if (signal.aborted) return;
      const overlap = conflictsText(error.data?.conflicts);
      if (overlap && type === 'lesson') {
        warning = signature;
        showConflicts(overlap);
      } else {
        feedback.textContent = error.name === 'TimeoutError' ? 'Сервер не ответил вовремя. Проверьте расписание.' : error.message;
      }
    } finally {
      if (!signal.aborted) {
        fieldset.disabled = false;
        submit.textContent = item ? 'Сохранить изменения' : actions[type];
        if (!conflicts.hidden) find('[data-confirm]').focus();
        if (feedback.textContent) feedback.scrollIntoView({ block: 'nearest' });
      }
    }
    if (!saved || signal.aborted) return;
    if (type === 'lesson') recentDurations.set(user.user_id, readTimes(type, times[type]).duration);
    onSaved?.(saved);
    sheet.close();
  }
  find('[data-confirm]').addEventListener('click', () => void save(true), { signal });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void save(false);
  }, { signal });
  return sheet;
}
