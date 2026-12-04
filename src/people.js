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
  return `<div class="people-portrait" aria-hidden="true">
    <span>${esc(initials(name, role))}</span>
    ${src ? `<img src="${esc(src)}" alt="" draggable="false">` : ''}
  </div>`;
}

function bindPortrait(root, onError = () => {}) {
  root.querySelectorAll('.people-portrait img').forEach((image) => {
    const showFallback = () => {
      image.remove();
      onError();
    };
    if (image.complete && !image.naturalWidth) showFallback();
    else image.addEventListener('error', showFallback, { once: true });
  });
}

function facts(profile, catalog, esc) {
  const subjects = profile.subjects || [];
  return `<dl class="people-facts">
    <div><dt>Уровень</dt><dd>${esc(levels[profile.education_level] || 'Не указан')}</dd></div>
    <div><dt>Часов в неделю</dt><dd>${profile.hours_per_week == null ? 'Не указано' : `${esc(profile.hours_per_week)} ч/нед`}</dd></div>
    <div><dt>Предметы</dt>
      ${subjects.length ? subjects.map((slug) => `<dd>${esc(catalog.get(slug) || slug)}</dd>`).join('') : '<dd>Предметы не указаны</dd>'}
    </div>
    ${profile.price_per_hour != null ? `<div><dt>Стоимость</dt><dd>${money.format(profile.price_per_hour)} ₽/ч</dd></div>` : ''}
  </dl>`;
}

function profileCard({ profile, role, catalog, esc, api, actions, feed = false }) {
  const name = profile?.display_name?.trim() || (feed ? roleName(role) : profile ? 'Моя анкета' : 'Заполните анкету');
  const description = profile
    ? profile.bio?.trim() || 'Описание пока не добавлено.'
    : 'Укажите интересующие предметы и уровень подготовки, чтобы начать подбор.';
  return `<article class="people-card${feed ? ' feed-person' : ''}" ${feed ? 'data-card' : ''}>
    ${portrait(profile || { role }, esc, api)}
    <div class="people-card-body">
      <header>
        <p class="people-role">${roleName(role)}</p>
        <h2 tabindex="-1">${esc(name)}</h2>
        <p class="people-bio">${esc(description)}</p>
      </header>
      ${profile ? facts(profile, catalog, esc) : ''}
      ${actions}
    </div>
  </article>`;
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
  root.innerHTML = `<div class="people-page feed-page">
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
    list.innerHTML = profileCard({
      profile, role: profile.role, catalog, esc, api, feed: true,
      actions: `<div class="feed-decisions">
        <button type="button" class="ui-button ui-button-outline" data-swipe="dislike" aria-label="Пропустить" title="Пропустить">${icon('close')}</button>
        <button type="button" class="ui-button ui-button-primary" data-swipe="like" aria-label="Нравится" title="Нравится">
          <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-8-4.9-8-10.2a4.4 4.4 0 0 1 8-2.5 4.4 4.4 0 0 1 8 2.5C20 15.1 12 20 12 20Z"/></svg>
        </button>
      </div>`,
    });
    bindPortrait(list);
    const card = list.querySelector('[data-card]');
    let start;
    card.addEventListener('pointerdown', (event) => {
      if (busy || !event.isPrimary || event.button !== 0 || event.target.closest('button')) return;
      if (event.pointerType === 'mouse' && event.target.closest('.people-card-body')) return;
      start = { id: event.pointerId, x: event.clientX, y: event.clientY };
      card.setPointerCapture(event.pointerId);
    });
    card.addEventListener('lostpointercapture', () => { start = undefined; });
    card.addEventListener('pointerup', (event) => {
      if (start?.id !== event.pointerId) return;
      const x = event.clientX - start.x;
      const y = event.clientY - start.y;
      start = undefined;
      if (Math.abs(x) > 65 && Math.abs(x) > Math.abs(y) * 1.15) swipe(x > 0 ? 'like' : 'dislike');
    });
    if (focus) {
      if (card.getBoundingClientRect().top < 0) card.scrollIntoView({ block: 'start' });
      card.querySelector('h2').focus({ preventScroll: true });
    }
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
        onMatch(result.match_id);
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
    <dialog class="account-editor" aria-labelledby="profile-editor-title"></dialog>
  </div>`;
  const panel = root.querySelector('[data-account-profile]');
  const dialog = root.querySelector('dialog');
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
    panel.innerHTML = profileCard({
      profile, role: user.role, catalog, esc, api,
      actions: `<div><button type="button" class="ui-button ui-button-primary" data-action="edit">${profile ? 'Изменить анкету' : 'Создать анкету'} ${icon('arrow')}</button></div>`,
    }) + `<p class="people-success" role="status">${esc(feedback)}</p>`;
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
    dialog.innerHTML = `<form id="profile-form">
        <div class="profile-editor-cover">
          <div class="profile-photo-preview" data-photo-preview>${portrait({ ...draft, role: user.role }, esc, api)}</div>
          <header class="profile-editor-header">
            <h2 id="profile-editor-title" tabindex="-1" autofocus>${profile ? 'Редактировать анкету' : 'Создать анкету'}</h2>
            <button type="button" class="ui-button ui-button-outline profile-close" data-action="cancel" aria-label="Закрыть">${icon('close')}</button>
          </header>
          <div class="profile-cover-fields">
            <div class="profile-photo-field">
              <label for="profile-photo" class="ui-button ui-button-outline profile-photo-action">${safePhoto(draft.avatar_url, api) ? 'Изменить фото' : 'Загрузить фото'}</label>
              <small id="profile-photo-hint">JPG, PNG или WebP до 5 МиБ</small>
              <input id="profile-photo" class="people-visually-hidden" name="photo" type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="profile-photo-hint profile-photo-name profile-photo-error">
              <span id="profile-photo-name"></span>
              <p class="profile-photo-error" id="profile-photo-error" role="status"></p>
            </div>
            <label for="profile-name">Имя</label>
            <input id="profile-name" name="display_name" maxlength="80" autocomplete="name" value="${esc(draft.display_name || '')}" required>
            <label for="profile-bio">О себе</label>
            <textarea id="profile-bio" name="bio" rows="3" maxlength="2000">${esc(draft.bio || '')}</textarea>
          </div>
        </div>
        <div class="profile-editor-details">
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
          <div class="profile-save">
            <button class="ui-button ui-button-primary" type="submit">Сохранить анкету</button>
            <button class="ui-button ui-button-outline" type="button" data-action="cancel">Отмена</button>
          </div>
        </div>
      </form>`;
    bindPortrait(dialog);
    dialog.showModal();
    dialog.scrollTop = 0;
  }

  function showSavedPhoto(preview) {
    preview.innerHTML = portrait(profile || { role: user.role }, esc, api);
    bindPortrait(preview);
  }

  dialog.addEventListener('change', (event) => {
    if (event.target.id !== 'profile-photo') return;
    resetImage();
    const candidate = event.target.files[0];
    const notice = dialog.querySelector('.profile-photo-error');
    const filename = dialog.querySelector('#profile-photo-name');
    const preview = dialog.querySelector('[data-photo-preview]');
    filename.textContent = '';
    if (candidate && (!allowedImages.includes(candidate.type) || !candidate.size || candidate.size > MAX_IMAGE)) {
      notice.textContent = 'Выберите JPG, PNG или WebP размером до 5 МиБ.';
      event.target.value = '';
    } else {
      image = candidate;
      if (image) previewUrl = URL.createObjectURL(image);
      notice.textContent = '';
    }
    if (!previewUrl) {
      showSavedPhoto(preview);
      return;
    }
    const source = previewUrl;
    filename.textContent = image.name;
    preview.innerHTML = `<div class="people-portrait"><img src="${esc(source)}" alt="Предпросмотр фото"></div>`;
    bindPortrait(preview, () => {
      if (previewUrl !== source) return;
      resetImage();
      event.target.value = '';
      filename.textContent = '';
      notice.textContent = 'Не удалось прочитать фото. Выберите другой файл.';
      showSavedPhoto(preview);
    });
  }, { signal });

  dialog.addEventListener('submit', async (event) => {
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
    const selectedImage = image;
    const controls = [...form.elements];
    controls.forEach((element) => { element.disabled = true; });
    notice.textContent = 'Сохраняем…';
    let profileSaved = false;
    try {
      profile = await call('/api/profile', { method: profile ? 'PUT' : 'POST', body: JSON.stringify(data) });
      if (!active()) return;
      profileSaved = true;
      if (selectedImage) {
        const upload = new FormData();
        upload.append('file', selectedImage);
        const result = await call('/api/profile/avatar', { method: 'POST', body: upload });
        if (!active()) return;
        profile.avatar_url = result.avatar_url;
      }
      onIdentity(profile);
      dialog.close();
      overview('Анкета сохранена.');
    } catch (error) {
      if (active()) {
        if (profileSaved) {
          onIdentity(profile);
          overview();
        }
        notice.textContent = profileSaved ? `Анкета сохранена, фото не обновлено. ${error.message}` : error.message;
      }
    } finally {
      saving = false;
      if (active()) controls.forEach((element) => { element.disabled = false; });
    }
  }, { signal });

  dialog.addEventListener('cancel', (event) => {
    if (saving) event.preventDefault();
  }, { signal });
  dialog.addEventListener('close', () => {
    resetImage();
    panel.querySelector('[data-action="edit"]')?.focus({ preventScroll: true });
  }, { signal });

  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    const action = button?.dataset.action;
    if (action === 'retry') load();
    if (action === 'edit') editor();
    if (action === 'cancel' && !saving) dialog.close();
    if (action === 'logout-profile') signOut();
    if (action === 'theme') toggleTheme();
    if (['change', 'recover', 'delete'].includes(action)) showAuth(action, button);
  }, { signal });
  load();
  return resetImage;
}
