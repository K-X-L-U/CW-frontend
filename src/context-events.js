import { httpUrl } from './study-data.js';
import { calendarIndex, dayCaption, eventDate, eventSource, eventTime, isPast } from './schedule-data.js';
import { cancelEvent, canEdit, enhanced, getEvent, queryEvents } from './event-api.js';
import { openEventEditor } from './event-editor.js';
import { describeRepeat } from './editor-repeat.js';
import { openSheet } from './sheet.js';
import { mountHomework } from './homework.js';
import { assignmentLabel } from './homework-data.js';
import { renderAttachments } from './attachments.js';
import './context-events.css';

const names = { homework: 'ДЗ', lesson: 'Урок', personal: 'Личное' };
const longDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric' });
function statusLabel(item) {
  if (item.status === 'cancelled') return 'Отменено';
  return [assignmentLabel(item.assignment_status) || (item.status === 'completed' && 'Завершено'),
    item.extended && 'Срок продлён', item.pending_reviews > 0 && 'На проверке · ' + item.pending_reviews]
    .filter(Boolean).join(' · ');
}

export function eventRows(items, { esc, target }, showDay = false) {
  return `<ul class="agenda-list">${items.map(item => {
    const date = eventDate(item);
    const label = statusLabel(item);
    return `<li><button type="button" class="agenda-row" data-event-id="${item.id}" data-type="${item.event_type}">
      <time>${showDay && date ? esc(dayCaption(date)) + '<br>' : ''}${esc(eventTime(item))}</time>
      <span class="agenda-marker"></span>
      <span class="agenda-text"><strong>${esc(item.title)}</strong><small>${names[item.event_type]}${target || item.event_type === 'personal' ? '' : ' · ' + esc(eventSource(item))}</small>
      ${label ? `<small class="agenda-status">${esc(label)}</small>` : ''}</span>
      <span aria-hidden="true">›</span></button></li>`;
  }).join('')}</ul>`;
}

function sections(items, options, history) {
  return [...calendarIndex(items, history).values()].map(rows =>
    `<section><h4>${dayCaption(eventDate(rows[0]))}</h4>${eventRows(rows, options)}</section>`).join('');
}

export function mountTimeline(root, options) {
  const { target, signal, user, workspace } = options;
  root.innerHTML = `<div class="agenda">
    <div data-attention></div>
    <div class="agenda-header"><h3>Ближайшие события</h3>
      ${target.canCreate && user.role === 'tutor' ? '<button class="agenda-add" type="button" data-new aria-label="Добавить событие">+</button>' : ''}
    </div>
    <div data-upcoming></div>
    <button class="agenda-action" data-more hidden type="button">Показать ещё</button>
    <details><summary>Прошедшие события</summary><div data-past></div>
      <button class="agenda-action" data-older hidden type="button">Показать ещё</button>
    </details>
    <div role="status"></div><button type="button" data-retry class="agenda-action" hidden>Повторить</button>
  </div>`;
  const find = selector => root.querySelector(selector);
  const history = find('details');
  const notice = find('[role=status]');
  const retry = find('[data-retry]');
  const modern = enhanced(user);
  let upcoming, past, controller, failed;
  function paint(page) {
    const rows = [...page.items.values()];
    page.host.innerHTML = sections(rows.slice(0, page.visible), options, page.history)
      || `<p>${page.history ? 'Здесь появятся прошедшие события.' : 'Запланированных событий пока нет.'}</p>`;
    page.button.hidden = !page.cursor && page.visible >= rows.length;
  }
  async function load(page) {
    if (page.busy || controller.signal.aborted) return;
    if (page.visible < page.items.size) {
      page.visible += 4;
      paint(page);
      return;
    }
    const lifetime = controller.signal;
    page.busy = true;
    page.button.disabled = true;
    retry.hidden = true;
    notice.textContent = 'Загружаем события…';
    try {
      const result = await queryEvents({ ...options, signal: lifetime },
        { view: page.history ? 'past' : 'upcoming', limit: 4, cursor: page.cursor });
      if (lifetime.aborted) return;
      if (modern) {
        for (const item of result.items) page.items.set(item.id, item);
        page.cursor = result.next_cursor;
        page.visible = page.items.size;
        if (!page.history && result.attention.length) {
          const label = user.role === 'tutor' ? 'На проверке' : 'Требуют внимания';
          find('[data-attention]').innerHTML = `<h3>${label}</h3>${eventRows(result.attention, options, true)}`;
        }
      } else {
        const now = new Date();
        for (const day of calendarIndex(result.items).values()) {
          for (const item of day) {
            const bucket = isPast(item, now) ? past : upcoming;
            bucket.items.set(item.id, item);
          }
        }
        past.items = new Map([...past.items].reverse());
        paint(past);
      }
      paint(page);
      notice.textContent = '';
    } catch (error) {
      if (lifetime.aborted) return;
      notice.textContent = error.message;
      failed = page;
      retry.hidden = false;
    } finally {
      if (!lifetime.aborted) {
        page.busy = false;
        page.button.disabled = false;
      }
    }
  }
  function refresh() {
    controller?.abort();
    controller = new AbortController();
    upcoming = { items: new Map(), visible: 4, host: find('[data-upcoming]'), button: find('[data-more]') };
    past = { items: new Map(), visible: 4, host: find('[data-past]'), button: find('[data-older]'), history: true };
    for (const page of [upcoming, past]) {
      page.host.replaceChildren();
      page.button.hidden = true;
    }
    find('[data-attention]').replaceChildren();
    history.open = false;
    void load(upcoming);
  }
  workspace?.addEventListener('eventsaved', refresh, { signal });
  history.addEventListener('toggle', () => {
    if (modern && history.open && !past.host.hasChildNodes()) void load(past);
  }, { signal });
  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button === retry) void load(failed);
    if (button === upcoming.button) void load(upcoming);
    if (button === past.button) void load(past);
    if (button.hasAttribute('data-new')) openEventEditor({ ...options, trigger: button, onSaved: refresh });
    if (button.dataset.eventId) openEventDetails({ ...options, id: Number(button.dataset.eventId), trigger: button, onChange: refresh });
  }, { signal });
  signal.addEventListener('abort', () => controller?.abort(), { once: true });
  refresh();
}
function showMaterials(root, item, options) {
  const { esc, user } = options;
  const closed = item.cleaned_at || ['completed', 'cancelled'].includes(item.status)
    || (user.role === 'student' && ['accepted', 'missed', 'unreviewed', 'revision_expired'].includes(item.assignment_status));
  const links = Array.isArray(item.material_links) ? item.material_links : [item.resource_link];
  const meeting = httpUrl(item.meeting_link);
  const description = String(item.description ?? '');
  root.innerHTML = `<div class="agenda-description">${esc(closed ? description.replace(/https?:\/\/\S+/gi, '') : description)}</div>`;
  if (closed) {
    if (item.event_type === 'homework' && item.status !== 'cancelled') {
      const note = document.createElement('p');
      note.textContent = item.cleaned_at ? 'Задание завершено. Вложения и отправленные ответы удалены.'
        : 'Задание завершено. Доступ к ответам и вложениям закрыт.';
      root.append(note);
    }
    return;
  }
  if (item.event_type === 'personal') return;
  const materialUrls = links.map(httpUrl).filter(Boolean);
  root.insertAdjacentHTML('beforeend', `<div class="agenda-links">
    ${meeting && item.event_type === 'lesson' ? `<a href="${esc(meeting)}" target="_blank" rel="noopener noreferrer">Перейти к занятию ↗</a>` : ''}
    ${materialUrls.map((link, index) => `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">Материалы${materialUrls.length > 1 ? ' ' + (index + 1) : ''} ↗</a>`).join('')}
  </div><div data-attachments></div>`);
  if (Array.isArray(item.attachments)) renderAttachments(root.lastElementChild, item.attachments, options);
}

function showSummary(root, item, options) {
  const { esc, target } = options;
  const date = eventDate(item);
  const repeat = item.recurrence && describeRepeat(item.recurrence);
  root.innerHTML = `<p class="agenda-meta">${esc(eventSource(item, target))}${statusLabel(item) ? ' · ' + esc(statusLabel(item)) : ''}</p>
    <h3>${esc(item.title)}</h3>
    <p>${date ? longDate.format(date) + ' · ' : ''}${esc(eventTime(item))}</p>
    ${repeat ? `<p>↻ ${esc(repeat)}</p>` : ''}
    <div data-materials></div>`;
  showMaterials(root.lastElementChild, item, options);
}

function showCancellation(panel, item, options, done) {
  const { body, signal } = panel;
  const key = crypto.randomUUID();
  const confirmation = body.querySelector('[data-confirm]');
  const standard = body.querySelector('[data-standard]');
  standard.hidden = true;
  confirmation.hidden = false;
  confirmation.innerHTML = `<p>Отменить событие «<strong>${options.esc(item.title)}</strong>»?</p>
    ${item.series_id ? `<label>Применить к <select class="agenda-scope">
      <option value="one">Этому событию</option><option value="following">Этому и последующим</option>
      <option value="all">Всей серии</option></select></label>` : ''}
    <div class="agenda-actions"><button type="button" class="ui-button ui-button-outline" data-keep>Оставить событие</button>
    <button class="ui-button ui-button-primary" type="button" data-yes>Отменить событие</button></div><p role="alert"></p>`;
  const keep = confirmation.querySelector('[data-keep]');
  keep.onclick = done;
  keep.focus();
  confirmation.querySelector('[data-yes]').onclick = async () => {
    const controls = confirmation.querySelectorAll('button,select');
    controls.forEach(control => { control.disabled = true; });
    try {
      await cancelEvent({ ...options, signal }, item, confirmation.querySelector('select')?.value ?? 'one', key);
      if (signal.aborted) return;
      panel.close();
      options.onChange?.();
    } catch (error) {
      if (signal.aborted) return;
      confirmation.querySelector('[role=alert]').textContent = error.message;
      controls.forEach(control => { control.disabled = false; });
    }
  };
}

export function openEventDetails(options) {
  const { id, user, trigger, onChange } = options;
  let cancelMode = false;
  const panel = openSheet({ title: 'Событие', trigger, signal: options.signal, onBack() {
    if (!cancelMode) return false;
    panel.body.querySelector('[data-keep]')?.click();
    return true;
  } });
  const { body, signal } = panel;
  let active;
  const errorState = error => {
    if (signal.aborted) return;
    body.innerHTML = '<p role="alert"></p><button class="ui-button ui-button-outline">Повторить</button>';
    body.firstElementChild.textContent = error.message;
    body.lastElementChild.onclick = load;
  };
  async function load() {
    active?.abort();
    active = new AbortController();
    const lifetime = AbortSignal.any([signal, active.signal]);
    const context = { ...options, signal: lifetime };
    body.textContent = 'Загружаем событие…';
    try {
      const item = await getEvent(context, id);
      if (lifetime.aborted) return;
      panel.setTitle(item.event_type === 'homework' ? 'Домашнее задание' : names[item.event_type]);
      const manage = canEdit(item, user, options.target);
      body.innerHTML = `<div data-standard><div class="agenda-summary"></div>
        <div class="agenda-actions">${manage ? `<button class="ui-button ui-button-outline" data-edit>Изменить</button>
          ${item.event_type === 'lesson' ? '<button class="ui-button ui-button-primary" data-assign>Выдать домашнее задание</button>' : ''}
          <button class="agenda-action" data-cancel>Отменить событие</button>` : ''}
        </div><div data-homework></div></div><div data-confirm hidden></div>`;
      const find = selector => body.querySelector(selector);
      const summary = find('.agenda-summary');
      showSummary(summary, item, context);
      if (manage) {
        const edit = (trigger, fields) => {
          openEventEditor({ ...context, trigger, ...fields, onSaved() {
            onChange?.();
            if (fields.item) queueMicrotask(() => { if (!signal.aborted) void load(); });
          } });
        };
        find('[data-edit]').onclick = event => edit(event.currentTarget, { item });
        if (find('[data-assign]')) find('[data-assign]').onclick = event => edit(event.currentTarget, { lesson: item });
        find('[data-cancel]').onclick = () => {
          cancelMode = true;
          showCancellation(panel, item, context, () => {
            cancelMode = false;
            find('[data-confirm]').hidden = true;
            find('[data-standard]').hidden = false;
            find('[data-cancel]').focus();
          });
        };
      }
      if (item.event_type === 'homework') {
        mountHomework(find('[data-homework]'), { ...context, item, onChange: async () => {
          onChange?.();
          summary.replaceChildren();
          try {
            const updated = await getEvent(context, id);
            if (!lifetime.aborted) showSummary(summary, updated, context);
          } catch (error) {
            if (!lifetime.aborted) summary.textContent = error.message;
          }
        } });
      }
    } catch (error) {
      if (!lifetime.aborted) errorState(error);
    }
  }
  void load();
  return panel;
}
