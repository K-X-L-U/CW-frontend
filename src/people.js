import { icon } from './interface.js';
import { profilePayload, safePhoto } from './people-data.js';
import './people.css';

const levels = { oge: 'ОГЭ', ege: 'ЕГЭ', university: 'Университет' };
const roleName = (role) => role === 'tutor' ? 'Преподаватель' : 'Ученик';
const money = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const MAX_IMAGE = 5 * 1024 * 1024;
const allowedImages = ['image/jpeg', 'image/png', 'image/webp'];
const loading = '<p class="people-state" role="status">Загружаем…</p>';

function initials(name, role) {
  return String(name || '').trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0] || '').join('').toLocaleUpperCase('ru') || roleName(role)[0];
}

function portrait({ display_name: name, avatar_url: photo, role }, esc, api) {
  const src = safePhoto(photo, api);
  return `<div class="people-portrait">
    <span aria-hidden="true">${esc(initials(name, role))}</span>
    ${src ? `<img src="${esc(src)}" alt="" draggable="false">` : ''}
  </div>`;
}

function bindPortrait(root) {
  root.querySelectorAll('.people-portrait img').forEach((image) => {
    image.addEventListener('error', () => image.remove(), { once: true });
    if (image.complete && !image.naturalWidth) image.remove();
  });
}

function facts(profile, catalog, esc) {
  const subjects = profile.subjects || [];
  return `<dl class="people-facts">
    <div><dt>Уровень</dt><dd>${esc(levels[profile.education_level] || 'Не указан')}</dd></div>
    <div><dt>В неделю</dt><dd>${esc(profile.hours_per_week)} ч</dd></div>
    ${profile.price_per_hour != null ? `<div><dt>Стоимость</dt><dd>${money.format(profile.price_per_hour)} ₽/ч</dd></div>` : ''}
  </dl>
  <div class="people-subjects"><h3>Предметы</h3>
    ${subjects.length ? `<ul>${subjects.map((slug) => `<li>${esc(catalog.get(slug) || slug)}</li>`).join('')}</ul>` : '<p>Предметы не указаны.</p>'}
  </div>`;
}

function failure(error, esc) {
  return `<div class="people-state"><p role="alert">${esc(error.message)}</p>
    <button class="ui-button ui-button-outline" type="button" data-action="retry">Повторить</button></div>`;
}

export function mountPeoplePage(root, page, options) {
  const lifetime = new AbortController();
  const active = () => !lifetime.signal.aborted;
  const call = (path, init = {}) => options.request(path, { ...init, signal: lifetime.signal });
  const context = { ...options, root, active, call, signal: lifetime.signal };
  const dispose = page === 'feed' ? mountFeed(context) : mountAccount(context);
  return () => { lifetime.abort(); dispose?.(); };
}

function mountFeed({ root, active, call, signal, esc, api, onNavigate, onMatch, onIdentity }) {
  root.innerHTML = `<div class="people-page">
    <section class="feed-controls" aria-label="Фильтр ленты">
      <label for="feed-subject">Предмет</label><select id="feed-subject" disabled><option value="">Все предметы</option></select>
    </section>
    <div id="feed-list">${loading}</div>
    <p class="people-feedback" role="status"></p>
  </div>`;
  const select = root.querySelector('#feed-subject');
  const list = root.querySelector('#feed-list');
  const notice = root.querySelector('.people-feedback');
  let catalog = new Map();
  let queue = [];
  let version = 0;
  let ready = false;
  let busy = false;

  function draw(focus = false) {
    const profile = queue[0];
    if (!profile) {
      list.innerHTML = `<div class="people-state"><h2>Подходящих анкет пока нет</h2>
        <p>Попробуйте другой предмет или обновите ленту позже.</p>
        <button class="ui-button ui-button-outline" type="button" data-action="retry">Обновить ленту</button></div>`;
      if (focus) list.querySelector('button').focus();
      return;
    }
    const name = profile.display_name?.trim() || roleName(profile.role);
    list.innerHTML = `<article class="feed-person" data-card>
      ${portrait(profile, esc, api)}
      <div class="feed-person-info">
        <div><p class="people-role">${roleName(profile.role)}</p>
          <h2 tabindex="-1">${esc(name)}</h2>
          <p class="people-bio">${esc(profile.bio?.trim() || 'Описание пока не добавлено.')}</p>
        </div>
        ${facts(profile, catalog, esc)}
        <div class="feed-decisions">
          <button type="button" class="ui-button ui-button-outline" data-swipe="dislike">Пропустить</button>
          <button type="button" class="ui-button ui-button-primary" data-swipe="like"><span aria-hidden="true">♡</span> Нравится</button>
        </div>
      </div>
    </article>`;
    bindPortrait(list);
    const card = list.querySelector('[data-card]');
    let start;
    card.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' || event.target.closest('button')) return;
      start = { x: event.clientX, y: event.clientY };
    });
    card.addEventListener('pointercancel', () => { start = undefined; });
    card.addEventListener('pointerup', (event) => {
      if (!start) return;
      const x = event.clientX - start.x;
      const y = event.clientY - start.y;
      start = undefined;
      if (Math.abs(x) > 65 && Math.abs(x) > Math.abs(y) * 1.15) swipe(x > 0 ? 'like' : 'dislike');
    });
    if (focus) card.querySelector('h2').focus({ preventScroll: true });
  }

  async function load(focus = false) {
    if (busy) return;
    const current = ++version;
    list.innerHTML = loading;
    notice.textContent = '';
    try {
      if (!ready) {
        const [subjects, profile] = await Promise.all([
          call('/api/subjects'),
          call('/api/profile').catch((error) => { if (error.status === 404) return null; throw error; }),
        ]);
        if (!active() || current !== version) return;
        if (!profile) {
          list.innerHTML = `<div class="people-state"><h2>Начните с анкеты</h2><p>Профиль помогает подобрать людей по уровню и предметам.</p>
            <button type="button" class="ui-button ui-button-primary" data-action="profile">Заполнить анкету</button></div>`;
          return;
        }
        onIdentity(profile);
        catalog = new Map(subjects.map(({ slug, name }) => [slug, name]));
        select.innerHTML += subjects.map(({ slug, name }) => `<option value="${esc(slug)}">${esc(name)}</option>`).join('');
        select.disabled = false;
        ready = true;
      }
      const query = new URLSearchParams({ limit: '20' });
      if (select.value) query.set('subject', select.value);
      const result = await call(`/api/feed?${query}`);
      if (!active() || current !== version) return;
      queue = result;
      draw(focus);
    } catch (error) {
      if (active() && current === version) list.innerHTML = failure(error, esc);
    }
  }

  async function swipe(action) {
    const profile = queue[0];
    if (busy || !profile || !list.querySelector('[data-card]')) return;
    busy = true;
    select.disabled = true;
    list.querySelectorAll('[data-swipe]').forEach((button) => { button.disabled = true; });
    notice.textContent = '';
    try {
      const result = await call('/api/swipes', { method: 'POST', body: JSON.stringify({ target_id: profile.user_id, action }) });
      if (!active()) return;
      queue.shift();
      if (result.matched && result.match_id != null) {
        onMatch(result.match_id, profile.user_id);
        return;
      }
      busy = false;
      select.disabled = false;
      if (queue.length) draw(true);
      else load(true);
    } catch (error) {
      if (!active()) return;
      busy = false;
      select.disabled = false;
      draw();
      notice.textContent = error.message + ' Повторите действие.';
      list.querySelector(`[data-swipe="${action}"]`)?.focus();
    }
  }

  select.addEventListener('change', () => load(), { signal });
  root.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button?.dataset.swipe) swipe(button.dataset.swipe);
    if (button?.dataset.action === 'retry') load();
    if (button?.dataset.action === 'profile') onNavigate('profile');
  }, { signal });
  load();
}

function mountAccount({ root, active, call, signal, user, esc, api, showAuth, signOut, toggleTheme, onIdentity }) {
  root.innerHTML = `<div class="people-page account-layout">
    <section data-account-profile>${loading}</section>
    <section class="people-panel account-settings">
      <h2>Настройки</h2>
      <button type="button" class="ui-button ui-button-outline" data-action="theme">${icon('theme')} Сменить тему</button>
      <button type="button" class="ui-button ui-button-outline" data-action="change">Изменить пароль</button>
      <button type="button" class="ui-button ui-button-outline" data-action="recover">Восстановить пароль</button>
      <button type="button" class="ui-button ui-button-outline" data-action="logout-profile">${icon('logout')} Выйти</button>
      <button type="button" class="ui-button account-danger" data-action="delete">Удалить аккаунт</button>
    </section>
  </div>`;
  const panel = root.querySelector('[data-account-profile]');
  let profile;
  let catalog = new Map();
  let image;
  let previewUrl;
  let saving = false;

  function resetImage() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = undefined;
    image = undefined;
  }

  function overview(feedback = '') {
    panel.innerHTML = `<div class="people-panel account-summary">
      ${portrait(profile || { role: user.role }, esc, api)}
      <div><p class="people-role">${roleName(user.role)}</p><h2>${esc(profile?.display_name || (profile ? 'Моя анкета' : 'Заполните анкету'))}</h2></div>
      ${profile ? `<p class="people-bio">${esc(profile.bio || 'Описание пока не добавлено.')}</p>${facts(profile, catalog, esc)}`
        : '<p>Укажите интересующие предметы и уровень подготовки, чтобы начать подбор.</p>'}
      <p class="people-success" role="status">${esc(feedback)}</p>
      <button type="button" class="ui-button ui-button-primary" data-action="edit">${profile ? 'Изменить анкету' : 'Создать анкету'} ${icon('arrow')}</button>
    </div>`;
    bindPortrait(panel);
  }

  async function load() {
    panel.innerHTML = loading;
    try {
      const [subjects, data] = await Promise.all([
        call('/api/subjects'),
        call('/api/profile').catch((error) => { if (error.status === 404) return null; throw error; }),
      ]);
      if (!active()) return;
      catalog = new Map(subjects.map(({ slug, name }) => [slug, name]));
      profile = data;
      onIdentity(profile);
      overview();
    } catch (error) {
      if (active()) panel.innerHTML = failure(error, esc);
    }
  }

  function editor() {
    const draft = profile || {};
    panel.innerHTML = `<section class="people-panel account-editor">
      <h2>${profile ? 'Редактировать анкету' : 'Создать анкету'}</h2>
      <form id="profile-form">
        <div class="profile-photo-field">
          <div data-photo-preview>${portrait({ ...draft, role: user.role }, esc, api)}</div>
          <label for="profile-photo">Фото анкеты <small>JPG, PNG или WebP до 5 МиБ</small></label>
          <input id="profile-photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp">
        </div>
        <label for="profile-name">Имя</label><input id="profile-name" name="display_name" maxlength="80" autocomplete="name" value="${esc(draft.display_name || '')}" required>
        <label for="profile-bio">О себе</label><textarea id="profile-bio" name="bio" rows="4" maxlength="2000">${esc(draft.bio || '')}</textarea>
        <div class="profile-fields">
          <label>Уровень<select name="education_level" required>${Object.entries(levels).map(([key, title]) =>
            `<option value="${key}" ${key === (draft.education_level || 'ege') ? 'selected' : ''}>${title}</option>`).join('')}</select></label>
          <label>Часов в неделю<input name="hours_per_week" type="number" min="1" max="168" value="${esc(draft.hours_per_week ?? 6)}" required></label>
          ${user.role === 'tutor' ? `<label>Цена за час, ₽<input name="price_per_hour" type="number" min="0" max="99999999.99" step="0.01"
            value="${esc(draft.price_per_hour ?? 0)}" required></label>` : ''}
        </div>
        <fieldset><legend>Предметы</legend><div class="profile-subjects">
          ${[...catalog].map(([slug, name]) => `<label><input type="checkbox" name="subjects" value="${esc(slug)}"
            ${draft.subjects?.includes(slug) ? 'checked' : ''}><span>${esc(name)}</span></label>`).join('')}
        </div></fieldset>
        <p class="people-feedback" role="status"></p>
        <div class="profile-save"><button class="ui-button ui-button-primary" type="submit">Сохранить анкету</button>
          <button class="ui-button ui-button-outline" type="button" data-action="cancel">Отмена</button></div>
      </form>
    </section>`;
    bindPortrait(panel);
    panel.querySelector('#profile-name').focus();
  }

  panel.addEventListener('change', (event) => {
    if (event.target.id !== 'profile-photo') return;
    resetImage();
    const candidate = event.target.files[0];
    const notice = panel.querySelector('.people-feedback');
    if (candidate && (!allowedImages.includes(candidate.type) || !candidate.size || candidate.size > MAX_IMAGE)) {
      notice.textContent = 'Выберите JPG, PNG или WebP размером до 5 МиБ.';
      event.target.value = '';
    } else {
      image = candidate;
      if (image) previewUrl = URL.createObjectURL(image);
      notice.textContent = '';
    }
    const preview = panel.querySelector('[data-photo-preview]');
    preview.innerHTML = previewUrl
      ? `<div class="people-portrait"><img src="${esc(previewUrl)}" alt="Предпросмотр фото"></div>`
      : portrait(profile || { role: user.role }, esc, api);
    bindPortrait(preview);
  }, { signal });

  panel.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (event.target.id !== 'profile-form' || saving) return;
    const form = event.target;
    const notice = form.querySelector('.people-feedback');
    const data = profilePayload(new FormData(form), user.role);
    if (!data.display_name) {
      notice.textContent = 'Введите имя.';
      form.elements.display_name.focus();
      return;
    }
    saving = true;
    const controls = [...form.elements];
    controls.forEach((element) => { element.disabled = true; });
    notice.textContent = 'Сохраняем…';
    let profileSaved = false;
    try {
      profile = await call('/api/profile', { method: profile ? 'PUT' : 'POST', body: JSON.stringify(data) });
      if (!active()) return;
      profileSaved = true;
      onIdentity(profile);
      if (image) {
        const upload = new FormData();
        upload.append('file', image);
        const result = await call('/api/profile/avatar', { method: 'POST', body: upload });
        if (!active()) return;
        profile.avatar_url = result.avatar_url;
      }
      resetImage();
      overview('Анкета сохранена.');
      panel.querySelector('[data-action="edit"]').focus({ preventScroll: true });
    } catch (error) {
      if (active()) notice.textContent = profileSaved ? `Анкета сохранена, фото не обновлено. ${error.message}` : error.message;
    } finally {
      saving = false;
      if (active()) controls.forEach((element) => { element.disabled = false; });
    }
  }, { signal });

  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    const action = button?.dataset.action;
    if (action === 'retry') load();
    if (action === 'edit') editor();
    if (action === 'cancel') { resetImage(); overview(); panel.querySelector('[data-action="edit"]').focus(); }
    if (action === 'logout-profile') signOut();
    if (action === 'theme') toggleTheme();
    if (['change', 'recover', 'delete'].includes(action)) showAuth(action, button);
  }, { signal });
  load();
  return resetImage;
}
