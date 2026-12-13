import { mountAttachments, renderAttachments } from './attachments.js';
import {
  assignmentLabel, canReadHomework, extensionPayload, homeworkProgress, homeworkRows, homeworkWriter,
  reviewPayload, submissionPayload,
} from './homework-data.js';
import { eventDateInput, httpUrl } from './study-data.js';
import './attachments.css';
import './homework.css';

const dateTime = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
const heading = (value) => `<h3 tabindex="-1">${value}</h3>`;

function answerMarkup(row, esc) {
  const links = Array.isArray(row.submission?.links) ? row.submission.links.map(httpUrl).filter(Boolean) : [];
  return `<div class="work-status">
      <strong>${assignmentLabel(row.status)}</strong>
      ${row.extended ? '<span>Срок продлён</span>' : ''}
      ${row.late && row.submittedAt != null ? '<span>Сдано с опозданием</span>' : ''}
    </div>
    <dl class="work-times">
      <div><dt>Срок сдачи</dt><dd>${dateTime.format(row.due)}</dd></div>
      ${!row.finished ? `<div><dt>Приём до</dt><dd>${dateTime.format(row.closesAt)}</dd></div>` : ''}
      ${row.submittedAt != null ? `<div><dt>Отправлено</dt><dd>${dateTime.format(row.submittedAt)}</dd></div>` : ''}
      ${row.canReview ? `<div><dt>Проверка до</dt><dd>${dateTime.format(row.reviewUntil)}</dd></div>` : ''}
      ${row.reviewedAt != null ? `<div><dt>Проверено</dt><dd>${dateTime.format(row.reviewedAt)}</dd></div>` : ''}
    </dl>
    ${row.submission ? `<section class="work-note">
      <h4>Отправленный ответ</h4>
      ${row.submission.text ? `<p>${esc(row.submission.text)}</p>` : ''}
      ${links.map((url) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>`).join('')}
      <div data-response-files></div>
    </section>` : ''}
    ${row.comment ? `<section class="work-note"><h4>Комментарий преподавателя</h4><p>${esc(row.comment)}</p></section>` : ''}`;
}

function mountStudent(root, row, options) {
  const { signal, esc, send } = options;
  root.innerHTML = heading('Ваша работа') + answerMarkup(row, esc) + (row.canSubmit ? `
    <form><fieldset>
      <p class="work-caption" data-overdue ${Date.now() <= row.due ? 'hidden' : ''}>Срок сдачи прошёл. Ответ будет отмечен как сданный с опозданием.</p>
      <label>${row.status === 'returned' ? 'Исправленный ответ' : 'Ответ'}
        <textarea name="answer" rows="4" placeholder="Напишите ответ или прикрепите материалы"></textarea>
      </label>
      <label>Ссылки<textarea name="links" rows="2" placeholder="По одной ссылке на строку" inputmode="url"></textarea></label>
      <div data-files></div>
      <button class="ui-button ui-button-primary" type="submit">${row.status === 'returned' ? 'Сдать повторно' : 'Отправить ответ'}</button>
    </fieldset><p role="alert"></p></form>` : '');
  if (row.submission) renderAttachments(root.querySelector('[data-response-files]'), row.submission.attachments, options);
  if (!row.canSubmit) return;
  const form = root.querySelector('form');
  const picker = mountAttachments(form.querySelector('[data-files]'), options);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const files = picker.getFiles();
    send(form, `/api/v2/assignments/${row.id}/submissions`,
      () => submissionPayload(row, form.elements.answer.value, form.elements.links.value, files),
      'Ответ отправлен на проверку.', files);
  }, { signal });
}

function mountReview(root, row, options) {
  const { signal, esc, send } = options;
  root.innerHTML = heading(esc(row.name)) + answerMarkup(row, esc) + (row.canReview ? `
    <form><fieldset>
      <label>Комментарий<textarea name="comment" rows="3" placeholder="Обязателен при возврате на доработку"></textarea></label>
      <div class="work-actions">
        <button type="submit" class="ui-button ui-button-primary" value="accept">Принять работу</button>
        ${row.canReturn ? '<button type="submit" class="ui-button ui-button-outline" value="return">Вернуть на доработку</button>'
          : '<p class="work-caption">Приём закрыт. Чтобы вернуть работу на доработку, сначала продлите срок.</p>'}
      </div>
    </fieldset><p role="alert"></p></form>` : '');
  if (row.submission) renderAttachments(root.querySelector('[data-response-files]'), row.submission.attachments, options);
  root.querySelector('form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const decision = event.submitter?.value;
    send(form, `/api/v2/assignments/${row.id}/review`,
      () => reviewPayload(row, decision, form.elements.comment.value),
      decision === 'accept' ? 'Работа принята.' : 'Работа возвращена на доработку.');
  }, { signal });
}

function mountExtensions(root, rows, { esc, signal, send, item }, group) {
  const active = rows.filter((row) => !row.finished);
  if (!active.length) return;
  root.innerHTML = `<details class="work-extension"><summary>Продлить срок</summary>
    <form><fieldset>
      ${group ? `<label class="work-choice"><input type="checkbox" name="all" checked> Всей группе</label>
        <div data-selection hidden>
          ${active.map((row) => `<label class="work-choice">
            <input type="checkbox" name="assignment" value="${row.id}">
            <span>${esc(row.name)} · ${dateTime.format(row.due)}</span>
          </label>`).join('')}
        </div>` : ''}
      <label>Новый срок<input type="datetime-local" name="deadline" required></label>
      <div class="work-actions">
        <button type="button" class="ui-button ui-button-outline" data-days="1">+1 день</button>
        <button type="button" class="ui-button ui-button-outline" data-days="3">+3 дня</button>
        <button type="button" class="ui-button ui-button-outline" data-days="7">+7 дней</button>
      </div>
      <p class="work-caption">Более поздние индивидуальные сроки сохранятся. Завершённые работы не изменятся.</p>
      <p role="status"></p>
      <button type="submit" class="ui-button ui-button-primary">Сохранить срок</button>
    </fieldset><p role="alert"></p></form>
  </details>`;
  const form = root.querySelector('form');
  const deadline = form.elements.deadline;
  const preview = form.querySelector('[role=status]');
  const build = () => extensionPayload(active, deadline.value, !group ? [active[0].id]
    : form.elements.all.checked ? null
      : [...form.querySelectorAll('[name=assignment]:checked')].map((node) => Number(node.value)));

  function update() {
    if (group) form.querySelector('[data-selection]').hidden = form.elements.all.checked;
    form.querySelector('[role=alert]').textContent = '';
    try {
      preview.textContent = deadline.value
        ? `Срок изменится у следующих учеников — ${build().affected.map((row) => row.name).join(', ')}.` : '';
    } catch (error) {
      preview.textContent = error.message;
    }
  }

  form.addEventListener('input', update, { signal });
  form.addEventListener('click', (event) => {
    const button = event.target.closest('[data-days]');
    if (!button) return;
    const base = group && item.due_date ? Date.parse(item.due_date) : active[0].due;
    const date = new Date(Math.max(base, Date.now()));
    date.setDate(date.getDate() + Number(button.dataset.days));
    const input = eventDateInput({ due_date: date.toISOString(), event_type: 'homework' });
    deadline.value = `${input.date}T${input.time}`;
    update();
  }, { signal });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    send(form, `/api/v2/events/${item.id}/extensions`, () => build().payload, 'Срок продлён.');
  }, { signal });
}

function mountRoster(root, rows, options) {
  const { esc } = options;
  const progress = homeworkProgress(rows);
  root.innerHTML = `${heading('Работы учеников')}
    <div class="work-stats">
      <strong>Сдали ${progress.submitted} из ${progress.total}</strong><span>Принято · ${progress.accepted}</span>
      <progress aria-label="Сдано работ" max="${progress.total}" value="${progress.submitted}"></progress>
    </div>
    <div data-extensions></div>
    ${[...progress.sections].filter(([, records]) => records.length).map(([label, records]) => `<section class="work-roster">
      <h4>${label} · ${records.length}</h4>
      ${records.map((row) => `<button type="button" data-assignment="${row.id}">
        <span><strong>${esc(row.name)}</strong>
          <small>${row.extended ? 'Срок продлён · ' : ''}${dateTime.format(row.due)}</small></span>
        <span>${assignmentLabel(row.status)} ›</span>
      </button>`).join('')}
    </section>`).join('')}`;
  mountExtensions(root.querySelector('[data-extensions]'), rows, options, true);
}

export function mountHomework(root, options) {
  const { item, user, request, signal, esc, onChange } = options;
  if (signal.aborted) return;
  root.classList.add('tm-work');
  if (!Array.isArray(user.capabilities) || !user.capabilities.includes('homework')) {
    root.textContent = 'Для сдачи и проверки работ требуется обновление сервера.';
    return;
  }
  const student = user.role === 'student';
  if (!canReadHomework(item, user)) {
    root.textContent = 'Доступ к работам ограничен.';
    return;
  }
  root.innerHTML = '<p role="status" tabindex="-1"></p><div data-work-body></div>';
  const notice = root.querySelector('[role=status]');
  const body = root.querySelector('[data-work-body]');
  let rows = [];
  let active;
  let page;
  let timer;
  let busy = false;
  let write;

  function schedule() {
    clearTimeout(timer);
    const now = Date.now();
    let next = Infinity;
    for (const row of rows) {
      if (row.finished) continue;
      if (row.canSubmit || row.canReturn) next = Math.min(next, row.closesAt);
      if (row.canReview) next = Math.min(next, row.reviewUntil);
      if (student && row.canSubmit && row.due >= now) next = Math.min(next, row.due + 1);
    }
    if (!Number.isFinite(next)) return;
    timer = setTimeout(() => {
      if (signal.aborted) return;
      const expired = rows.some((row) => !row.finished
        && ((row.canSubmit || row.canReturn) && row.closesAt <= Date.now() || row.canReview && row.reviewUntil <= Date.now()));
      if (expired) {
        body.replaceChildren();
        page?.abort();
        if (!busy) {
          void load();
          onChange?.();
        }
        return;
      }
      const overdue = body.querySelector('[data-overdue]');
      if (overdue) overdue.hidden = Date.now() <= rows[0].due;
      schedule();
    }, Math.min(next - now, 2_147_483_647));
  }

  function render() {
    page?.abort();
    page = new AbortController();
    const context = { ...options, signal: page.signal, send };
    body.replaceChildren();
    if (!rows.length) {
      body.textContent = 'У этого задания пока нет получателей.';
    } else if (student) {
      mountStudent(body, rows[0], context);
    } else {
      const group = rows.length > 1 || item.group_id != null
        || (Array.isArray(item.targets) && item.targets.some((target) => target?.group_id != null));
      const row = group ? rows.find((entry) => entry.id === active) : rows[0];
      if (row) {
        body.innerHTML = `${group ? '<button data-all-works type="button" class="ui-button ui-button-outline">← Все работы</button>' : ''}
          <div data-review></div><div data-extensions></div>`;
        mountReview(body.querySelector('[data-review]'), row, context);
        mountExtensions(body.querySelector('[data-extensions]'), [row], context, false);
      } else {
        mountRoster(body, rows, context);
      }
    }
    schedule();
  }

  async function load(message = '') {
    if (busy || signal.aborted) return;
    busy = true;
    clearTimeout(timer);
    page?.abort();
    rows = [];
    write = homeworkWriter(request, signal);
    body.replaceChildren();
    notice.textContent = message || 'Загружаем работы…';
    try {
      const data = await request(`/api/v2/events/${item.id}/homework`, { signal, cache: 'no-store' });
      if (signal.aborted) return;
      rows = homeworkRows(data, item, user);
      render();
      notice.textContent = message;
      if (message) notice.focus();
    } catch (error) {
      if (signal.aborted) return;
      notice.textContent = message;
      body.innerHTML = `<p role="alert">${esc(error.message)}</p>
        <button type="button" class="ui-button ui-button-outline" data-reload-work>Обновить работу</button>`;
    } finally {
      busy = false;
    }
  }

  async function send(form, path, build, message, files) {
    if (busy || signal.aborted) return;
    const alert = form.querySelector(':scope > [role=alert]');
    alert.textContent = '';
    notice.textContent = '';
    busy = true;
    const fields = body.querySelectorAll('fieldset');
    try {
      const payload = build();
      for (const field of fields) field.disabled = true;
      notice.textContent = 'Сохраняем…';
      await write(path, payload, files);
    } catch (error) {
      if (signal.aborted) return;
      notice.textContent = '';
      if (form.isConnected && ![401, 403, 404, 409, 410].includes(error.status)) {
        alert.textContent = error.message;
        return;
      }
      message = error.message;
    } finally {
      busy = false;
      for (const field of fields) field.disabled = false;
    }
    void load(message);
    onChange?.();
  }

  body.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || busy) return;
    if (button.hasAttribute('data-reload-work')) {
      void load();
      return;
    }
    if (student || !button.matches('[data-assignment], [data-all-works]')) return;
    notice.textContent = '';
    const previous = active;
    active = button.dataset.assignment ? Number(button.dataset.assignment) : null;
    render();
    const focus = active ? body.querySelector('h3') : body.querySelector(`[data-assignment="${previous}"]`);
    focus?.focus();
  }, { signal });
  signal.addEventListener('abort', () => {
    clearTimeout(timer);
    page?.abort();
    rows = [];
    root.replaceChildren();
  }, { once: true });
  void load();
}
