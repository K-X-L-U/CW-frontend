import { openSheet } from './sheet.js';
import { avatar } from './chat-view.js';
import { mountStudentPicker } from './student-picker.js';
import { mountGroupAvatar } from './group-avatar.js';
import { groupMembers, groupCandidates, memberCount, roleLabel, validId } from './chat-data.js';
import './study.css';
import './study-workspace.css';

function groupName(form) {
  const name = form.elements.name.value.trim();
  if (!name || Array.from(name).length > 120 || name.includes('\0')) {
    throw new Error('Введите название группы длиной до 120 символов.');
  }
  return name;
}

export function mountGroupCreator(sidebar, { request, signal, onCreate }) {
  const trigger = sidebar.querySelector('[data-new-group]');
  const container = sidebar.querySelector('[data-group-creator]');
  container.classList.add('study-panel');
  container.innerHTML = `<form data-create-group>
    <label for="group-name">Название группы</label>
    <input id="group-name" name="name" maxlength="120" required>
    <div class="study-actions">
      <button class="ui-button ui-button-primary" type="submit">Создать</button>
      <button class="tm-text-button" type="button" data-dismiss>Отмена</button>
    </div>
    <p class="study-feedback" role="status"></p>
  </form>`;
  const form = container.querySelector('form');
  const status = container.querySelector('[role=status]');
  const submit = form.querySelector('[type=submit]');
  function toggle() {
    container.hidden = !container.hidden;
    trigger.setAttribute('aria-expanded', String(!container.hidden));
    (container.hidden ? trigger : form.elements.name).focus();
  }
  trigger.addEventListener('click', toggle, { signal });
  form.querySelector('[data-dismiss]').addEventListener('click', toggle, { signal });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    form.elements.name.readOnly = true;
    status.textContent = 'Создаём группу…';
    try {
      const group = await request('/api/groups', { method: 'POST', body: JSON.stringify({ name: groupName(form) }), signal });
      if (signal.aborted) return;
      if (!validId(group?.id)) throw new Error('Не удалось подтвердить создание группы.');
      status.textContent = '';
      form.reset();
      if (!container.hidden) toggle();
      onCreate(group.id);
    } catch (error) {
      if (!signal.aborted) status.textContent = error.message;
    } finally {
      submit.disabled = false;
      form.elements.name.readOnly = false;
    }
  }, { signal });
}

export function openChatInfo(options) {
  const { target, row, esc, signal, trigger } = options;
  const group = target.kind === 'group';
  const sheet = openSheet({ title: group ? 'Информация о группе' : 'Профиль собеседника', signal, trigger });
  sheet.dialog.classList.add('tm-info-panel');
  sheet.body.classList.add('study-panel');
  sheet.body.addEventListener('error', (event) => {
    if (event.target instanceof HTMLImageElement) event.target.remove();
  }, { signal: sheet.signal, capture: true });
  const caption = group ? memberCount(row.member_count) : roleLabel(row.role);
  const editable = group && target.canCreate;
  const picture = avatar(row, options);
  sheet.body.innerHTML = `<div class="study-identity">
    ${editable ? `<button type="button" data-edit-avatar aria-label="Изменить аватарку группы" aria-expanded="false">
      ${picture}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <path d="m3 21 2-6L17 3l4 4L9 19l-6 2Zm11-15 4 4"/></svg></button>` : picture}
    <div><h3>${esc(target.name)}</h3><span data-caption>${esc(caption)}</span></div>
  </div>${editable ? '<p class="study-feedback" data-avatar-note role="status"></p><div data-subject-picker hidden></div>' : ''}
  <div data-information></div>`;
  if (editable) mountGroupAvatar(sheet.body, { ...options, signal: sheet.signal });
  if (group) mountRoster(sheet.body, { ...options, signal: sheet.signal });
  else {
    const levels = { oge: 'ОГЭ', ege: 'ЕГЭ', university: 'Университет' };
    const subjects = Array.isArray(row.subjects) ? row.subjects.filter((name) => typeof name === 'string') : [];
    const level = Object.hasOwn(levels, row.education_level) ? levels[row.education_level] : '';
    sheet.body.querySelector('[data-information]').innerHTML = `
      ${row.bio ? `<p class="study-bio">${esc(row.bio)}</p>` : ''}
      ${level ? `<p>Уровень · ${level}</p>` : ''}
      ${Number.isFinite(row.hours_per_week) ? `<p>Занятия · ${row.hours_per_week} ч/нед</p>` : ''}
      ${subjects.length ? `<p>Предметы · ${subjects.map(esc).join(', ')}</p>` : ''}`;
  }
}

function rosterRows(members, options) {
  const { target, esc } = options;
  return members.map((member) => {
    const name = esc(member.display_name);
    const id = member.user_id;
    const canRemove = target.canCreate && member.role === 'student';
    return `<li>${avatar(member, options)}
      <div class="study-person"><strong>${name}</strong><small>${roleLabel(member.role)}</small></div>
      ${canRemove ? `<details class="study-member-menu" name="member-action">
        <summary aria-label="Действия с участником ${name}">⋯</summary>
        <button type="button" class="tm-text-button" data-ask="${id}">Исключить из группы</button>
      </details>
      <div class="study-confirm" data-confirm="${id}" hidden>
        <p>Исключить ${name} из группы?</p>
        <div class="study-actions">
          <button type="button" class="ui-button ui-button-outline" data-keep="${id}">Оставить</button>
          <button type="button" class="ui-button ui-button-primary" data-remove-member="${id}">Исключить</button>
        </div>
      </div>` : ''}
    </li>`;
  }).join('');
}

function mountRoster(root, options) {
  const { target, row, user, request, signal, esc, onUpdate, onRevoked } = options;
  const modern = Array.isArray(user.capabilities) && user.capabilities.includes('group_info');
  const owner = target.canCreate;
  const path = `/api/groups/${target.id}`;
  const content = root.querySelector('[data-information]');
  if (!owner && !modern) {
    content.innerHTML = '<p class="study-muted">Список участников станет доступен после обновления сервера.</p>';
    return;
  }
  content.innerHTML = `${owner ? `<details class="study-settings">
    <summary>Настройки группы</summary>
    ${modern ? `<form data-rename>
      <label for="rename-group">Название группы</label>
      <input id="rename-group" name="name" value="${esc(target.name)}" maxlength="120" required>
      <button class="ui-button ui-button-outline" type="submit">Сохранить</button>
    </form>` : '<p class="study-muted">Переименование будет доступно после обновления сервера.</p>'}
  </details>` : ''}
  <div class="study-title"><h4 tabindex="-1">Участники</h4>
    ${owner ? '<button class="tm-text-button" data-add type="button" aria-expanded="false" disabled>＋ Добавить ученика</button>' : ''}
  </div>
  <div data-candidates hidden></div>
  <p data-notice role="status" class="study-feedback"></p>
  <div data-roster></div>`;
  const find = (selector) => content.querySelector(selector);
  const roster = find('[data-roster]');
  const notice = find('[data-notice]');
  const picker = find('[data-candidates]');
  const add = find('[data-add]');
  let members;
  let candidates;
  let busy = false;
  let version = 0;

  async function load() {
    const current = ++version;
    members = null;
    if (add) add.disabled = true;
    roster.innerHTML = '<p role="status">Загружаем участников…</p>';
    try {
      const data = await request(modern ? path : `${path}/members`, { signal });
      if (signal.aborted || current !== version) return;
      members = groupMembers(row, data);
      const name = modern && typeof data.name === 'string' ? data.name : target.name;
      root.querySelector('h3').textContent = name;
      root.querySelector('[data-caption]').textContent = memberCount(members.length);
      onUpdate({ member_count: members.length, name });
      roster.innerHTML = `<ul class="study-members">${rosterRows(members, options)}</ul>
        ${members.length === 1 ? '<p class="study-muted">В этой группе ещё нет учеников.</p>' : ''}`;
      if (add) add.disabled = busy;
    } catch (error) {
      if (signal.aborted || current !== version) return;
      if ([401, 403, 404].includes(error.status)) onRevoked();
      else roster.innerHTML = `<p role="alert">${esc(error.message)}</p>
        <button type="button" class="tm-text-button" data-retry-roster>Повторить</button>`;
    }
  }

  async function edit(run) {
    if (busy) return;
    busy = true;
    content.querySelectorAll('button, input, select').forEach((el) => { el.disabled = true; });
    notice.textContent = 'Сохраняем изменения…';
    try {
      const message = await run();
      if (signal.aborted) return;
      notice.textContent = message;
      await load();
      if (!signal.aborted) find('h4').focus({ preventScroll: true });
    } catch (error) {
      if (signal.aborted) return;
      notice.textContent = error.message;
      if (error.status === 401) onRevoked();
    } finally {
      busy = false;
      content.querySelectorAll('button, input, select').forEach((el) => { el.disabled = false; });
      const submit = picker.querySelector('[type=submit]');
      if (submit) submit.disabled = !picker.querySelector(':checked');
      if (add) add.disabled = !members;
    }
  }

  async function choose() {
    if (!members || !owner || busy) return;
    picker.hidden = !picker.hidden;
    add.setAttribute('aria-expanded', String(!picker.hidden));
    notice.textContent = '';
    if (picker.hidden) return;
    add.disabled = true;
    const current = version;
    picker.innerHTML = '<p role="status">Загружаем учеников…</p>';
    try {
      const matches = await request('/api/matches', { signal });
      if (signal.aborted || current !== version || picker.hidden) return;
      candidates = groupCandidates(matches, members);
      mountStudentPicker(picker, candidates, options);
    } catch (error) {
      if (!signal.aborted) picker.innerHTML = `<p role="alert">${esc(error.message)}</p>`;
    } finally {
      add.disabled = !members || busy;
    }
  }
  add?.addEventListener('click', choose, { signal });
  content.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || busy) return;
    if (button.hasAttribute('data-retry-roster')) void load();
    if (!owner || !members) return;
    const id = Number(button.dataset.ask || button.dataset.keep || button.dataset.removeMember);
    if (!members.some((item) => item.user_id === id && item.role === 'student')) return;
    const confirm = find(`[data-confirm="${id}"]`);
    const menu = confirm.previousElementSibling;
    if (button.dataset.ask || button.dataset.keep) {
      menu.open = false;
      confirm.hidden = !button.dataset.ask;
      (confirm.hidden ? menu.querySelector('summary') : confirm.querySelector('[data-keep]')).focus();
    } else if (button.dataset.removeMember && !confirm.hidden) {
      void edit(async () => {
        await request(`${path}/members/${id}`, { method: 'DELETE', signal });
        picker.hidden = true;
        add.setAttribute('aria-expanded', 'false');
        return 'Ученик исключён из группы.';
      });
    }
  }, { signal });
  content.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!owner || busy) return;
    const form = event.target;
    if (modern && form.matches('[data-rename]')) {
      void edit(async () => {
        const name = groupName(form);
        await request(path, { method: 'PATCH', body: JSON.stringify({ name }), signal });
        return 'Название обновлено.';
      });
    }
    if (form.matches('[data-add-member]') && members && !picker.hidden) {
      const id = Number(new FormData(form).get('student'));
      if (!candidates?.some(({ user_id }) => user_id === id) || members.some(({ user_id }) => user_id === id)) return;
      void edit(async () => {
        await request(`${path}/members`, { method: 'POST', signal, body: JSON.stringify({ student_id: id }) });
        picker.hidden = true;
        add.setAttribute('aria-expanded', 'false');
        return 'Ученик добавлен в группу.';
      });
    }
  }, { signal });
  void load();
}
