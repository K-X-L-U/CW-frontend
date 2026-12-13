import { icon } from './interface.js';
import { cropAvatar } from './avatar-crop.js';
import { cardSubjects, profilePayload, safePhoto } from './people-data.js';
import { mountFeedDetails } from './feed-details.js';
import { finishSwipe, mountFeedGesture } from './feed-gesture.js';
import './people.css';
import './feed-layout.css';

const levels = { oge: 'ОГЭ', ege: 'ЕГЭ', university: 'Университет' };
const roleName = (role) => role === 'tutor' ? 'Преподаватель' : 'Ученик';
const money = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const MAX_IMAGE = 5 * 1024 * 1024;
const allowedImages = ['image/jpeg', 'image/png', 'image/webp'];
const loading = '<p class="people-state" role="status">Загружаем…</p>';
const feedLoading = `<div class="feed-loading" role="status">
  <span class="people-visually-hidden">Загружаем анкеты…</span>
  <span class="ui-skeleton"></span><span class="ui-skeleton"></span><span class="ui-skeleton"></span>
</div>`;
const pencil = '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 6 4 4M4 20l4.4-1L20 7.4 16.6 4 5 15.6 4 20Z"/></svg>';

function getProfile(call) {
  return call('/api/profile').catch((error) => {
    if (error.status === 404) return null;
    throw error;
  });
}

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

function facts(profile, catalog, esc, feed, filter) {
  const subjects = cardSubjects(profile, feed, filter);
  return `<dl class="people-facts">
    <div><dt>Уровень</dt><dd>${esc(levels[profile.education_level] || 'Не указан')}</dd></div>
    <div><dt>Часов в неделю</dt><dd>${profile.hours_per_week == null ? 'Не указано' : `${esc(profile.hours_per_week)} ч/нед`}</dd></div>
    <div class="card-subjects"><dt>Предметы</dt>
      ${subjects.length ? subjects.map((slug) => `<dd>${esc(catalog.get(slug) || slug)}</dd>`).join('') : `<dd>${feed ? 'Нет общих предметов' : 'Предметы не указаны'}</dd>`}
    </div>
    ${profile.price_per_hour != null ? `<div><dt>Стоимость</dt><dd>${money.format(profile.price_per_hour)} ₽/ч</dd></div>` : ''}
  </dl>`;
}

function profileCard({ profile, role, catalog, esc, api, actions, feed = false, filter }) {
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
        ${feed ? '<button class="feed-more" type="button" hidden>ещё</button>' : ''}
      </header>
      ${profile ? facts(profile, catalog, esc, feed, filter) : ''}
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

function mountFeed(context) {
  const { root, active, call, signal, esc, api, user, onMatch, onIdentity } = context;
  root.innerHTML = `<div class="people-page feed-page">
    <div class="feed-toolbar">
      <section class="feed-controls" aria-label="Фильтр ленты">
        <label for="feed-subject">Предмет</label><select id="feed-subject" disabled><option value="">Все предметы</option></select>
        <button type="button" class="ui-icon-button" data-clear-subject hidden aria-label="Сбросить предмет" title="Все предметы">${icon('close')}</button>
      </section>
      <details class="feed-own-profile" hidden>
        <summary>Моя анкета</summary>
        <div data-feed-profile></div>
      </details>
    </div>
    <div id="feed-list"></div>
    <p class="people-feedback" role="status"></p>
    <dialog class="account-editor" aria-labelledby="profile-editor-title"></dialog>
  </div>`;
  const select = root.querySelector('#feed-subject');
  const clear = root.querySelector('[data-clear-subject]');
  const list = root.querySelector('#feed-list');
  const notice = root.querySelector('.people-feedback');
  const quick = root.querySelector('.feed-own-profile');
  const quickPanel = quick.querySelector('[data-feed-profile]');
  let ownProfile;
  let catalog = new Map();
  let queue = [];
  let details;
  let version = 0;
  let ready = false;
  let busy = false;

  function showOwnProfile() {
    quick.hidden = false;
    quickPanel.innerHTML = `<div class="feed-own-info">
      <div class="account-avatar">${portrait(ownProfile || { role: user.role }, esc, api)}</div>
      <span>${esc(ownProfile?.display_name || 'Анкета не настроена')}</span>
    </div><button type="button" class="ui-button ui-button-outline" data-action="profile">${ownProfile ? 'Изменить анкету' : 'Создать анкету'}</button>`;
    bindPortrait(quickPanel);
  }

  const editor = mountProfileEditor(context, {
    getProfile: () => ownProfile,
    getCatalog: () => catalog,
    onSaved(profile, complete) {
      const needsFeed = ownProfile?.education_level !== profile.education_level
        || ownProfile?.subjects?.length !== profile.subjects?.length
        || ownProfile?.subjects?.some((subject) => !profile.subjects?.includes(subject));
      ownProfile = profile;
      showOwnProfile();
      if (needsFeed) {
        queue = [];
        load();
      }
      if (complete) notice.textContent = 'Анкета сохранена.';
    },
  });

  function draw(focus = false) {
    details?.abort();
    const profile = queue[0];
    if (!profile) {
      list.innerHTML = `<div class="people-state"><h2>Подходящих анкет пока нет</h2>
        <p>Попробуйте другой предмет или обновите ленту позже.</p>
        <button class="ui-button ui-button-outline" type="button" data-action="retry">Обновить ленту</button></div>`;
      if (focus) list.querySelector('button').focus();
      return;
    }
    list.innerHTML = profileCard({
      profile, role: profile.role, catalog, esc, api, feed: true, filter: select.value,
      actions: `<div class="feed-decisions">
        <button type="button" class="ui-button ui-button-outline" data-swipe="dislike" aria-label="Пропустить" title="Пропустить">${icon('close')}</button>
        <button type="button" class="ui-button ui-button-primary" data-swipe="like" aria-label="Нравится" title="Нравится">
          <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-8-4.9-8-10.2a4.4 4.4 0 0 1 8-2.5 4.4 4.4 0 0 1 8 2.5C20 15.1 12 20 12 20Z"/></svg>
        </button>
      </div>`,
    });
    bindPortrait(list);
    const card = list.querySelector('[data-card]');
    details = new AbortController();
    mountFeedDetails(card, details.signal);
    mountFeedGesture(card, details.signal, swipe);
    if (focus) {
      if (card.getBoundingClientRect().top < 0) card.scrollIntoView({ block: 'start' });
      card.querySelector('h2').focus({ preventScroll: true });
    }
  }

  async function load(focus = false) {
    if (busy) return;
    clear.hidden = !select.value;
    details?.abort();
    const current = ++version;
    list.innerHTML = feedLoading;
    notice.textContent = '';
    try {
      if (!ready) {
        const [subjects, profile] = await Promise.all([
          call('/api/subjects'),
          getProfile(call),
        ]);
        if (!active() || current !== version) return;
        ownProfile = profile;
        onIdentity(profile);
        catalog = new Map(subjects.map(({ slug, name }) => [slug, name]));
        select.innerHTML += subjects.map(({ slug, name }) => `<option value="${esc(slug)}">${esc(name)}</option>`).join('');
        ready = true;
        showOwnProfile();
      }
      if (!ownProfile) {
        list.innerHTML = `<div class="people-state"><h2>Начните с анкеты</h2><p>Профиль помогает подобрать людей по уровню и предметам.</p>
          <button type="button" class="ui-button ui-button-primary" data-action="profile">Заполнить анкету</button></div>`;
        return;
      }
      select.disabled = false;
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
    const card = list.querySelector('[data-card]');
    if (busy || !profile || !card || !['like', 'dislike'].includes(action)) return;
    busy = true;
    card.dataset.pending = action;
    card.querySelector(`[data-swipe="${action}"]`).setAttribute('aria-busy', 'true');
    clear.disabled = true;
    select.disabled = true;
    quickPanel.querySelector('button').disabled = true;
    list.querySelectorAll('[data-swipe]').forEach((button) => { button.disabled = true; });
    notice.textContent = '';
    let result;
    try {
      result = await call('/api/swipes', { method: 'POST', body: JSON.stringify({ target_id: profile.user_id, action }) });
    } catch (error) {
      if (!active()) return;
      busy = false;
      select.disabled = false;
      clear.disabled = false;
      quickPanel.querySelector('button').disabled = false;
      delete card.dataset.pending;
      card.querySelector('[aria-busy=true]')?.removeAttribute('aria-busy');
      card.querySelectorAll('[data-swipe]').forEach(button => { button.disabled = false; });
      notice.textContent = error.message + ' Повторите действие.';
      card.querySelector(`[data-swipe="${action}"]`).focus();
      return;
    }
    if (!active()) return;
    queue.shift();
    await finishSwipe(card, action);
    if (!active()) return;
    if (result?.matched && result.match_id != null) return onMatch(result.match_id);
    busy = false;
    select.disabled = false;
    clear.disabled = false;
    quickPanel.querySelector('button').disabled = false;
    if (queue.length) draw(true);
    else load(true);
  }

  select.addEventListener('change', () => load(), { signal });
  clear.addEventListener('click', () => {
    select.value = '';
    select.focus();
    void load();
  }, { signal });
  root.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button?.dataset.swipe) swipe(button.dataset.swipe);
    if (button?.dataset.action === 'retry') load();
    if (button?.dataset.action === 'profile' && !busy) editor.open(button);
  }, { signal });
  load();
  return () => { details?.abort(); editor.dispose(); };
}

function settingsRow(title, description, action, label) {
  return `<div class="settings-row">
    <div><h3>${title}</h3><p>${description}</p></div>
    <button type="button" class="ui-button ui-button-outline${action === 'delete' ? ' account-danger' : ''}" data-action="${action}">${label}</button>
  </div>`;
}

function mountAccount(context) {
  const { root, active, call, signal, user, esc, api, showAuth, signOut, toggleTheme, onIdentity } = context;
  root.innerHTML = `<div class="people-page account-layout">
    <section data-account-profile aria-label="Моя анкета">${loading}</section>
    <section class="people-panel account-settings">
      <h2>Настройки приложения</h2>
      ${settingsRow('Тема интерфейса', 'Светлая или тёмная тема.', 'theme', 'Сменить тему')}
      ${settingsRow('Смена пароля', 'Обновите пароль текущего аккаунта.', 'change', 'Изменить пароль')}
      ${settingsRow('Восстановление пароля', 'Получите код для смены пароля.', 'recover', 'Восстановить пароль')}
      ${settingsRow('Удаление аккаунта', 'Удаляет профиль и связанные данные.', 'delete', 'Удалить')}
    </section>
    <dialog class="account-editor" aria-labelledby="profile-editor-title"></dialog>
  </div>`;
  const panel = root.querySelector('[data-account-profile]');
  let profile;
  let catalog = new Map();

  function overview({ feedback = '', error, pending = false } = {}) {
    panel.innerHTML = `<div class="people-panel account-profile-card">
      <div class="account-avatar">${portrait(profile || { display_name: user.email, role: user.role }, esc, api)}</div>
      <div class="account-profile-name">
        <h2>${esc(profile?.display_name || (error || pending ? 'Моя анкета' : 'Анкета не настроена'))}</h2>
        ${error ? `<p role="alert">${esc(error.message)}</p>` : pending ? '<p role="status">Загружаем…</p>'
        : `<p>${profile ? 'Профиль заполнен' : 'Добавьте информацию о себе'}</p>`}
      </div>
      <button type="button" class="ui-icon-button profile-logout" data-action="logout-profile" aria-label="Выйти" title="Выйти">${icon('logout')}</button>
      ${error ? '<button type="button" class="ui-button ui-button-outline" data-action="retry">Повторить</button>'
      : pending ? '' : `<button type="button" class="ui-button ui-button-primary" data-action="edit">${profile ? 'Изменить анкету' : 'Создать анкету'} ${icon('arrow')}</button>`}
    </div><p class="people-success" role="status">${esc(feedback)}</p>`;
    bindPortrait(panel);
  }

  async function load(restoreFocus = false) {
    overview({ pending: true });
    try {
      const [subjects, data] = await Promise.all([
        call('/api/subjects'),
        getProfile(call),
      ]);
      if (!active()) return;
      catalog = new Map(subjects.map(({ slug, name }) => [slug, name]));
      profile = data;
      onIdentity(profile);
      overview();
    } catch (error) {
      if (active()) overview({ error });
    }
    if (active() && restoreFocus && document.activeElement === document.body) {
      panel.querySelector('[data-action="edit"], [data-action="retry"]')?.focus();
    }
  }

  const editor = mountProfileEditor(context, {
    getProfile: () => profile,
    getCatalog: () => catalog,
    onSaved(next, complete) {
      profile = next;
      overview({ feedback: complete ? 'Анкета сохранена.' : '' });
    },
  });
  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    const action = button?.dataset.action;
    if (action === 'retry') load(true);
    if (action === 'edit') editor.open(button);
    if (action === 'logout-profile') signOut();
    if (action === 'theme') toggleTheme();
    if (['change', 'recover', 'delete'].includes(action)) showAuth(action, button, { accountEmail: user.email });
  }, { signal });
  load();
  return editor.dispose;
}

function inlineField(name, label, value, placeholder, esc) {
  const id = `profile-${name}`;
  const action = name === 'bio' ? 'Изменить описание' : 'Изменить имя';
  const attributes = `id="${id}" name="${name}" placeholder="${placeholder}" aria-label="${label}" class="inline-edit-control" hidden`;
  return `<div class="inline-profile-field" data-edit-field>
    <button type="button" class="field-display" aria-label="${action}" aria-controls="${id}">
      <span>${esc(value || placeholder)}</span>${pencil}
    </button>
    ${name === 'bio' ? `<textarea ${attributes} rows="3" maxlength="2000">${esc(value)}</textarea>`
    : `<input ${attributes} maxlength="80" autocomplete="name" value="${esc(value)}" required>`}
  </div>`;
}

function bindInlineProfileFields(form) {
  for (const row of form.querySelectorAll('[data-edit-field]')) {
    const button = row.querySelector('button');
    const control = row.querySelector('.inline-edit-control');
    let originalValue;
    function close() {
      button.querySelector('span').textContent = control.value.trim() || control.placeholder;
      control.hidden = true;
      button.hidden = false;
    }
    button.addEventListener('click', () => {
      originalValue = control.value;
      button.hidden = true;
      control.hidden = false;
      control.focus();
      control.setSelectionRange(control.value.length, control.value.length);
    });
    control.addEventListener('blur', close);
    control.addEventListener('keydown', (event) => {
      if (event.isComposing || (event.key !== 'Escape' && (event.key !== 'Enter' || (control.name === 'bio' && !event.ctrlKey && !event.metaKey)))) return;
      event.preventDefault();
      if (event.key === 'Escape') control.value = originalValue;
      close();
      button.focus();
    });
  }
}

function mountProfileEditor({ root, active, call, signal, user, esc, api, onIdentity }, state) {
  const dialog = root.querySelector('.account-editor');
  let image;
  let previewUrl;
  let saving = false;
  let cropping = false;
  let trigger;

  function resetImage() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = undefined;
    image = undefined;
  }

  function open(button) {
    if (dialog.open) return;
    resetImage();
    trigger = button;
    const draft = state.getProfile() || {};
    dialog.innerHTML = `<form id="profile-form" novalidate>
        <div class="profile-editor-cover">
          <div class="profile-photo-preview" data-photo-preview>${portrait({ ...draft, role: user.role }, esc, api)}</div>
          <header class="profile-editor-header">
            <h2 id="profile-editor-title" tabindex="-1" autofocus>${state.getProfile() ? 'Редактировать анкету' : 'Создать анкету'}</h2>
            <button type="button" class="ui-button ui-button-outline profile-close" data-action="cancel" aria-label="Закрыть">${icon('close')}</button>
          </header>
          <div class="profile-cover-fields">
            <div class="profile-photo-field">
              <button type="button" class="ui-button ui-button-outline profile-photo-action" aria-describedby="profile-photo-hint profile-photo-name profile-photo-error">${safePhoto(draft.avatar_url, api) ? 'Изменить фото' : 'Загрузить фото'}</button>
              <small id="profile-photo-hint">JPG, PNG или WebP до 5 МиБ</small>
              <input id="profile-photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp" hidden>
              <span id="profile-photo-name"></span>
              <p class="profile-photo-error" id="profile-photo-error" role="status"></p>
            </div>
            ${inlineField('display_name', 'Имя', draft.display_name || '', 'Ваше имя', esc)}
            ${inlineField('bio', 'О себе', draft.bio || '', 'Расскажите о себе', esc)}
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
            ${[...state.getCatalog()].map(([slug, name]) => `<label><input class="people-visually-hidden" type="checkbox" name="subjects" value="${esc(slug)}"
              ${draft.subjects?.includes(slug) ? 'checked' : ''}><span>${esc(name)}</span></label>`).join('')}
          </div></fieldset>
          <p class="people-feedback" role="status"></p>
          <div class="profile-save">
            <button class="ui-button ui-button-primary" type="submit">Сохранить анкету</button>
            <button class="ui-button ui-button-outline" type="button" data-action="cancel">Отмена</button>
          </div>
        </div>
      </form>`;
    bindPortrait(dialog, () => {
      if (!image) dialog.querySelector('.profile-photo-action').textContent = 'Загрузить фото';
    });
    bindInlineProfileFields(dialog.querySelector('form'));
    dialog.showModal();
    dialog.scrollTop = 0;
  }

  dialog.addEventListener('change', async (event) => {
    if (event.target.id !== 'profile-photo' || cropping) return;
    const candidate = event.target.files[0];
    event.target.value = '';
    if (!candidate) return;
    const notice = dialog.querySelector('.profile-photo-error');
    const filename = dialog.querySelector('#profile-photo-name');
    const preview = dialog.querySelector('[data-photo-preview]');
    const choose = dialog.querySelector('.profile-photo-action');
    if (!allowedImages.includes(candidate.type) || !candidate.size || candidate.size > MAX_IMAGE) {
      notice.textContent = 'Выберите JPG, PNG или WebP размером до 5 МиБ.';
      return;
    }
    cropping = true;
    notice.textContent = '';
    try {
      const cropped = await cropAvatar(candidate, { signal });
      if (!cropped || !active() || !dialog.open) return;
      if (!allowedImages.includes(cropped.type) || !cropped.size || cropped.size > MAX_IMAGE) {
        notice.textContent = 'Обработанное фото превышает допустимый размер или имеет неподдерживаемый формат.';
        return;
      }
      const nextUrl = URL.createObjectURL(cropped);
      resetImage();
      image = cropped;
      previewUrl = nextUrl;
      filename.textContent = image.name;
      choose.textContent = 'Изменить фото';
      preview.innerHTML = `<div class="people-portrait"><img src="${esc(previewUrl)}" alt="Предпросмотр фото"></div>`;
    } catch (error) {
      if (active() && dialog.open) notice.textContent = error.message || 'Не удалось обработать фото.';
    } finally {
      cropping = false;
      if (active() && dialog.open) choose.focus({ preventScroll: true });
    }
  }, { signal });

  dialog.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (event.target.id !== 'profile-form' || saving || cropping) return;
    const form = event.target;
    const notice = form.querySelector('.people-feedback');
    const data = profilePayload(new FormData(form), user.role);
    if (!data.display_name) {
      notice.textContent = 'Введите имя.';
      const name = form.elements.display_name;
      if (name.hidden) name.closest('[data-edit-field]').querySelector('button').click();
      else name.focus();
      return;
    }
    if (!form.reportValidity()) return;
    saving = true;
    const selectedImage = image;
    const controls = [...form.elements].filter((element) => !element.disabled);
    controls.forEach((element) => { element.disabled = true; });
    form.setAttribute('aria-busy', 'true');
    notice.textContent = 'Сохраняем…';
    let savedProfile;
    try {
      const existing = state.getProfile();
      const body = JSON.stringify(data);
      savedProfile = await call('/api/profile', { method: existing ? 'PUT' : 'POST', body });
      if (!active()) return;
      if (selectedImage) {
        const upload = new FormData();
        upload.append('file', selectedImage);
        const result = await call('/api/profile/avatar', { method: 'POST', body: upload });
        if (!active()) return;
        savedProfile.avatar_url = result.avatar_url;
      }
      onIdentity(savedProfile);
      state.onSaved(savedProfile, true);
      dialog.close();
    } catch (error) {
      if (active()) {
        if (savedProfile) {
          onIdentity(savedProfile);
          state.onSaved(savedProfile, false);
        }
        notice.textContent = savedProfile ? `Данные анкеты сохранены. Не удалось обновить фото. ${error.message}` : error.message;
      }
    } finally {
      saving = false;
      if (active()) {
        controls.forEach((element) => { element.disabled = false; });
        form.removeAttribute('aria-busy');
        if (dialog.open) form.querySelector('[type="submit"]').focus({ preventScroll: true });
      }
    }
  }, { signal });

  dialog.addEventListener('cancel', (event) => {
    if (saving || cropping) event.preventDefault();
  }, { signal });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    resetImage();
    const fallback = root.querySelector('.feed-own-profile[open] [data-action="profile"]')
      || root.querySelector('.feed-own-profile summary, [data-action="edit"]');
    (trigger?.isConnected ? trigger : fallback)?.focus({ preventScroll: true });
  }, { signal });
  dialog.addEventListener('click', (event) => {
    if (saving || cropping) return;
    if (event.target.closest('[data-action="cancel"]')) dialog.close();
    if (event.target.closest('.profile-photo-action')) dialog.querySelector('#profile-photo').click();
  }, { signal });
  return { open, dispose: resetImage };
}
