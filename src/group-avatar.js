import { avatar } from './chat-view.js';
import { saveGroupAvatar, supports } from './chat-preferences.js';
import { subjectAvatar, subjectCatalog } from './subject-avatar.js';

export function mountGroupAvatar(root, options) {
  const { row, target, request, signal, esc, onUpdate, user } = options;
  if (target.kind !== 'group' || !target.canCreate) return;
  const trigger = root.querySelector('[data-edit-avatar]');
  const container = root.querySelector('[data-subject-picker]');
  const note = root.querySelector('[data-avatar-note]');
  const synced = supports(user, 'group_avatar');
  let catalog;
  let busy = false;

  function toggle(open) {
    container.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (!open) trigger.focus({ preventScroll: true });
  }

  async function load() {
    if (busy) return;
    if (!container.hidden) {
      toggle(false);
      return;
    }
    busy = true;
    toggle(true);
    note.textContent = '';
    container.innerHTML = '<p class="study-muted" role="status">Загружаем предметы…</p>';
    try {
      catalog ??= subjectCatalog(await request('/api/subjects', { signal }));
      if (signal.aborted) return;
      container.innerHTML = `<div class="subject-picker-head">
          <strong>Значок группы</strong>
          <button type="button" class="tm-text-button" data-cancel-avatar>Закрыть</button>
        </div>
        <p class="study-muted">${synced ? 'Значок увидят все участники группы.' : 'Только для вас в этом браузере.'}</p>
        <input type="search" aria-label="Поиск предмета" placeholder="Поиск предмета" autocomplete="off">
        <div class="subject-options">${catalog.map((item, index) => `<button type="button" data-subject-index="${index}"
          aria-pressed="${row.avatar_subject?.slug === item.slug}">${subjectAvatar(item)}<span>${esc(item.name)}</span></button>`).join('')}</div>
        <p class="study-muted" role="status" ${catalog.length ? 'hidden' : ''}>${catalog.length ? 'Предмет не найден.' : 'Список предметов пуст.'}</p>
        ${row.avatar_subject ? '<button type="button" class="tm-text-button" data-reset-avatar>Вернуть исходную аватарку</button>' : ''}`;
      const search = container.querySelector('input');
      const buttons = [...container.querySelectorAll('[data-subject-index]')];
      const empty = container.querySelector('[role=status]');
      search.oninput = () => {
        const query = search.value.trim().toLocaleLowerCase('ru');
        for (const [index, button] of buttons.entries()) {
          button.hidden = !catalog[index].name.toLocaleLowerCase('ru').includes(query);
        }
        empty.hidden = buttons.some(button => !button.hidden);
      };
      search.focus({ preventScroll: true });
    } catch (error) {
      if (signal.aborted) return;
      toggle(false);
      note.textContent = error.message + ' Нажмите на аватарку, чтобы повторить.';
    } finally {
      busy = false;
    }
  }

  trigger.addEventListener('click', load, { signal });
  container.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button || busy || !catalog) return;
    if (button.hasAttribute('data-cancel-avatar')) return toggle(false);
    const subject = button.hasAttribute('data-reset-avatar') ? null : catalog[Number(button.dataset.subjectIndex)];
    if (subject === undefined) return;
    const controls = [trigger, ...container.querySelectorAll('button, input')];
    controls.forEach(control => { control.disabled = true; });
    busy = true;
    note.textContent = 'Сохраняем значок…';
    try {
      const avatar_subject = await saveGroupAvatar(options, subject);
      if (signal.aborted) return;
      trigger.querySelector('.tm-dialog-avatar').outerHTML = avatar({ ...row, avatar_subject }, options);
      onUpdate({ avatar_subject });
      note.textContent = avatar_subject ? `${avatar_subject.name} · ${synced ? 'для всей группы' : 'только в этом браузере'}`
        : 'Исходная аватарка восстановлена.';
      trigger.disabled = false;
      toggle(false);
    } catch (error) {
      if (!signal.aborted) note.textContent = error.message;
    } finally {
      busy = false;
      controls.forEach(control => { control.disabled = false; });
    }
  }, { signal });
}
