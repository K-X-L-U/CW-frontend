import './styles.css';
import { mountStudyPage } from './study-pages.js';

const API = (import.meta.env.VITE_API_URL || 'https://app.tutor-match-api.tech').replace(/\/$/, '');
const state = { token: localStorage.getItem('tm_token') || '', user: null, matches: [], activeMatchId: null, current: 'feed', messagesView: 'list', chatPoller: null, chatsLoaded: false, availableMatches: [], startedChats: JSON.parse(localStorage.getItem('tm_started_chats') || '[]'), profileConfigured: localStorage.getItem('tm_profile_configured') === '1', profileName: localStorage.getItem('tm_profile_name') || '', profilePhoto: localStorage.getItem('tm_profile_photo') || '', profileEducation: localStorage.getItem('tm_profile_education') || 'ege', profileHours: Number(localStorage.getItem('tm_profile_hours') || 6), profileSubjects: JSON.parse(localStorage.getItem('tm_profile_subjects') || '[\"math\"]') };
const SUBJECTS = { math: 'Математика', physics: 'Физика', chemistry: 'Химия', biology: 'Биология', russian: 'Русский язык', english: 'Английский язык', social: 'Обществознание', history: 'История', informatics: 'Информатика' };
const ROLE_LABELS = { student: 'Ученик', tutor: 'Преподаватель' }; const EDUCATION_LABELS = { ege: 'ЕГЭ', oge: 'ОГЭ', university: 'Университет' }; const roleLabel = (value) => ROLE_LABELS[value] || value || ''; const educationLabel = (value) => EDUCATION_LABELS[value] || value || 'Любой уровень';
const DEMO_FEED = [{ user_id: 21, email: 'Анна Петрова', display_name: 'Анна Петрова', role: 'student', bio: 'Готовлюсь к экзамену и ищу партнёра для регулярных занятий.', education_level: 'ЕГЭ', hours_per_week: 6, subjects: ['russian', 'english'] }, { user_id: 22, email: 'Илья Смирнов', display_name: 'Илья Смирнов', role: 'tutor', bio: 'Помогаю разобраться в математике спокойно и по шагам.', education_level: 'Университет', hours_per_week: 8, subjects: ['russian', 'history'], price_per_hour: 1200 }, { user_id: 23, email: 'Мария Волкова', display_name: 'Мария Волкова', role: 'student', bio: 'Ищу компанию для подготовки по физике.', education_level: 'ОГЭ', hours_per_week: 5, subjects: ['physics', 'math'] }];
const DEMO_NOTIFICATIONS = [{ type: 'match', title: 'Новый взаимный мэтч', body: 'Анна Петрова тоже поставила вам лайк', created_at: new Date().toISOString(), is_read: false }, { type: 'message', title: 'Новое сообщение', body: 'Илья Смирнов написал вам', created_at: new Date(Date.now() - 3600000).toISOString(), is_read: false }, { type: 'event', title: 'Напоминание о занятии', body: 'Разбор задач сегодня в 18:00', created_at: new Date(Date.now() - 86400000).toISOString(), is_read: true }];

const $ = (selector) => document.querySelector(selector);
const esc = (value = '') => String(value).replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
const avatarUrl = (value = '') => value ? (/^https?:\/\//i.test(value) ? value : `${API}${value}`) : '';

async function request(path, options = {}) {
  const headers = { ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}), ...(options.headers || {}) };
  const response = await fetch(`${API}${path}`, { ...options, headers });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) { const detail = typeof data === 'string' ? data : data?.message || data?.error || ''; throw new Error(`${response.status === 500 ? 'Ошибка сервера' : 'Ошибка запроса'} (${response.status})${detail ? `: ${detail}` : ''}`); }
  return data;
}

let unmountStudyPage;
let pageVersion = 0;

function stopPageWork() {
  pageVersion += 1;
  unmountStudyPage?.();
  unmountStudyPage = undefined;
}

function clearSession() {
  stopPageWork();
  stopChatPolling();
  Object.assign(state, {
    token: '', user: null, current: 'feed', matches: [], availableMatches: [],
    activeMatchId: null, messagesView: 'list', chatsLoaded: false, chatMessages: [],
  });
  localStorage.removeItem('tm_token');
}

async function restoreSession() {
  const token = state.token;
  if (!token) return;
  try {
    const user = await request('/api/me');
    if (state.token !== token) return;
    state.user = user;
    updateIdentity();
    if (state.current === 'groups' || state.current === 'calendar') renderPage();
  } catch {
    if (state.token !== token) return;
    clearSession();
    render();
  }
}

function setNotice(message, type = 'info') {
  const node = $('#notice');
  if (!node) return;
  node.textContent = message;
  node.className = `notice ${type}`;
  if (message) setTimeout(() => { if (node) { node.textContent = ''; node.className = 'notice'; } }, 5000);
}

function render() {
  applyTheme();
  if (!state.token) { stopPageWork(); stopChatPolling(); renderLanding(); return; }
  document.querySelector('#app').innerHTML = `
    <div class="shell">
      <aside class="sidebar">
        <div class="brand"><span class="brand-mark">✦</span><span>Tutor Match</span></div>
        <nav aria-label="Основная навигация">
          ${[
            ['profile','Аккаунт','◉'], ['feed','Лента','◌'], ['messages','Сообщения','▱','Чаты'],
            ['notifications','Уведомления','◷','Оповещ.'], ['groups','Группы','♧'], ['calendar','Календарь','▦'],
          ].map(([id,label,icon,short]) => `<button type="button" class="nav-item" data-page="${id}" aria-label="${label}" title="${label}"><span aria-hidden="true">${icon}</span><span class="nav-label">${label}</span><span class="nav-short" aria-hidden="true">${short || label}</span></button>`).join('')}
        </nav>
        <div class="sidebar-foot"><span class="avatar" id="user-avatar">?</span><div><b id="user-email">Гость</b><small id="user-role">Войдите для работы</small></div><button class="icon-btn" id="logout" title="Выйти">↪</button></div>
      </aside>
      <main class="main"><header class="topbar"><div><h1 id="page-title">Обзор</h1></div><div class="top-actions"></div></header><div id="notice" class="notice"></div><section id="content"></section></main>
    </div>
    <div class="modal-backdrop hidden" id="modal"><div class="modal" id="modal-content"></div></div>`;
  bindShell();
  updateIdentity();
  renderPage();
  checkHealth();
}

function renderLanding() {
  document.querySelector('#app').innerHTML = `<main class="public-home"><header class="public-nav"><div class="brand"><span class="brand-mark">✦</span><span>Tutor Match</span></div><div class="public-nav-actions"><button class="theme-toggle" id="theme-toggle" aria-label="Переключить тему">◐</button><button class="ghost-btn" id="public-login">Войти</button></div></header><div class="cursor-copy" aria-hidden="true">MATCH / LEARN / CONNECT / GROW / SHARE / FOCUS / DISCOVER / PRACTICE / SUPPORT / PROGRESS<br/>FIND YOUR RHYTHM / BUILD YOUR PACE / KEEP MOVING / STAY CURIOUS / MAKE IT CLICK<br/>SWIPE RIGHT FOR CURIOSITY / SMALL STEPS / BIG PROGRESS / TRUST / MOMENTUM / TOGETHER<br/>CREATE / EXPLORE / LEVEL UP / ASK WHY / TRY AGAIN / OPEN MINDS / KIND QUESTIONS<br/>LEARN WITH PEOPLE / NOT ALONE / NEW ROUTES / SHARED GOALS / GOOD ENERGY / YOUR NEXT STEP<br/>FROM INTEREST TO HABIT / FROM HABIT TO GROWTH / A LITTLE BRAVER / A LITTLE CLOSER<br/>FIND YOUR PEOPLE / SHARE KNOWLEDGE / SUPPORT EACH OTHER / CURIOUS TODAY / CONFIDENT TOMORROW<br/>MATCH / LEARN / CONNECT / GROW / SHARE / FOCUS / DISCOVER / PRACTICE / SUPPORT / PROGRESS<br/>KEEP GOING / TOGETHER / CREATE / EXPLORE / LEVEL UP / TRUST / RHYTHM / MOMENTUM / FOCUS</div><section class="public-hero"><div><span class="eyebrow accent">TUTOR MATCH</span><h1>Найдите человека,<br/><em>с которым легче учиться.</em></h1><p>Подбирайте учеников и преподавателей по предметам, уровню и ритму занятий. Общайтесь только после взаимной симпатии.</p><div class="landing-actions"><button class="primary-btn" id="public-register">Создать аккаунт <span>→</span></button><button class="ghost-btn" id="public-login-hero">У меня уже есть аккаунт</button></div></div><div class="public-visual"><div class="public-card pc-one">♡ <b>Взаимный мэтч</b><small>можно начинать общение</small></div><div class="public-card pc-two">◌ <b>Подбор по профилю</b><small>предметы и уровень</small></div><div class="public-core">✦</div></div></section><section class="public-faq" id="faq"><div><span class="eyebrow">FAQ</span><h2>Как это работает?</h2></div><div class="faq-list"><details><summary>Что нужно сделать сначала?</summary><p>Создайте аккаунт и выберите роль: ученик или преподаватель.</p></details><details><summary>Как найти подходящего человека?</summary><p>Заполните профиль, после чего лента подберёт анкеты по вашим параметрам.</p></details><details><summary>Когда можно написать?</summary><p>После взаимного лайка появится мэтч и откроется чат.</p></details></div></section><footer class="public-footer"><div><b>Tutor Match</b><span>Учебный сервис, где проще найти своего партнёра.</span></div><nav><a href="#faq">FAQ</a><a href="#how">Как это работает</a><a href="#privacy">Приватность</a></nav><small>© 2026 Tutor Match</small></footer><div class="modal-backdrop hidden" id="modal"><div class="modal" id="modal-content"></div></div></main>`;
  $('#public-login')?.addEventListener('click', () => showAuth('login'));
  $('#public-login-hero')?.addEventListener('click', () => showAuth('login'));
  $('#public-register')?.addEventListener('click', () => showAuth('register'));
  $('#theme-toggle')?.addEventListener('click', toggleTheme);
  const updateLandingScroll = () => { const progress = Math.min(window.scrollY / 360, 1); document.documentElement.style.setProperty('--landing-scroll', progress.toFixed(3)); };
  window.addEventListener('scroll', updateLandingScroll, { passive: true });
  window.addEventListener('pointermove', (event) => { document.documentElement.style.setProperty('--cursor-x', `${event.clientX}px`); document.documentElement.style.setProperty('--cursor-y', `${event.clientY}px`); const homeRect = document.querySelector('.public-home')?.getBoundingClientRect(); document.documentElement.style.setProperty('--copy-x', `${event.clientX}px`); document.documentElement.style.setProperty('--copy-y', `${event.clientY + window.scrollY}px`); document.documentElement.style.setProperty('--copy-local-x', `${event.clientX - (homeRect?.left || 0)}px`); document.documentElement.style.setProperty('--copy-local-y', `${event.clientY - (homeRect?.top || 0)}px`); }, { passive: true });
  updateLandingScroll();
  document.querySelectorAll('.faq-list details').forEach((item, index) => {
    const answer = item.querySelector('p');
    if (!answer) return;
    const fullText = answer.textContent;
    answer.dataset.full = fullText;
    item.addEventListener('toggle', () => {
      if (!item.open) { item.classList.remove('is-opening'); return; }
      item.classList.add('is-opening');
      if (item.dataset.typed) return;
      item.dataset.typed = 'true'; answer.textContent = '';
      [...fullText].forEach((char, charIndex) => setTimeout(() => { answer.textContent += char; }, charIndex * 18));
    });
    item.open = false;
  });
}

const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');

function applyTheme() {
  const preference = localStorage.getItem('tm_theme') || 'system';
  const theme = preference === 'light' || preference === 'dark'
    ? preference
    : (systemTheme.matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = theme;
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('tm_theme', next);
  applyTheme();
}

systemTheme.addEventListener('change', applyTheme);

function signOut() {
  clearSession();
  render();
}

function bindShell() {
  $('#logout')?.addEventListener('click', signOut);
}

function updateIdentity() {
  const email = $('#user-email'); const role = $('#user-role'); const avatar = $('#user-avatar');
  if (email) email.textContent = state.user?.email || (state.token ? 'Авторизованный пользователь' : 'Гость');
  if (role) role.textContent = roleLabel(state.user?.role) || (state.token ? 'Авторизованный пользователь' : 'Войдите для работы');
  if (avatar) avatar.textContent = (state.user?.email || '?')[0].toUpperCase();
}

async function checkHealth() {
  const dot = $('#status-dot'); const label = $('#status-label'); if (!dot || !label) return;
  try { const health = await request('/health'); dot.className = 'status-dot online'; label.textContent = `API онлайн · ${health.database}`; }
  catch { dot.className = 'status-dot offline'; label.textContent = 'API недоступно'; }
}

function renderPage() {
  stopPageWork();
  if (state.current !== 'messages') stopChatPolling();
  const titles = { profile: 'Аккаунт', feed: 'Лента анкет', messages: 'Сообщения', notifications: 'Уведомления', groups: 'Группы', calendar: 'Календарь' };
  $('#page-title').textContent = titles[state.current];
  document.querySelectorAll('.sidebar [data-page]').forEach((button) => {
    const current = button.dataset.page === state.current;
    button.classList.toggle('active', current);
    if (current) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  const content = $('#content');
  if (state.current === 'groups' || state.current === 'calendar') {
    content.innerHTML = '<div id="study-root"></div>';
    const studyRoot = $('#study-root');
    if (state.user) unmountStudyPage = mountStudyPage(studyRoot, state.current, { request, user: state.user, esc });
    else studyRoot.innerHTML = '<p role="status">Проверяем сессию…</p>';
  } else {
    const pages = { profile: profilePage, feed: feedPage, messages: messagesPage, notifications: notificationsPage };
    content.innerHTML = pages[state.current]();
  }
  bindPage();
  const loaders = { profile: loadProfile, feed: loadFeed, messages: loadChats, notifications: loadNotifications };
  if (loaders[state.current] && state.token) loaders[state.current]();
}

function profileConstructorMarkup() { return `<section class="profile-constructor"><header class="constructor-head"><div><span class="eyebrow accent">ПРОФИЛЬ</span><h3>Соберите свою анкету</h3><p>Заполните профиль, чтобы вас могли найти подходящие партнёры.</p></div></header><form id="profile-form" class="constructor-form"><div class="profile-cover ${state.profilePhoto ? 'has-photo' : 'empty-photo'}" id="profile-cover" style="${state.profilePhoto ? `background-image:url('${esc(state.profilePhoto)}')` : ''}"><div class="profile-cover-placeholder" id="profile-photo-preview"></div><div class="profile-cover-gradient"></div><label class="photo-upload">${state.profilePhoto ? 'Изменить фото' : 'Загрузить фото'}<input id="profile-photo" type="file" accept="image/*"></label></div><div class="inline-profile-fields"><div class="inline-profile-field" data-edit-field><span class="field-display" data-field-display="display_name">${esc(state.profileName || 'Ваше имя')}</span><input class="inline-edit-control hidden" name="display_name" value="${esc(state.profileName)}" placeholder="Ваше имя" maxlength="60"><button type="button" class="edit-field" aria-label="Изменить имя">✎</button></div><div class="inline-profile-field multiline" data-edit-field><span class="field-display" data-field-display="bio">Ищу партнёра для регулярных занятий.</span><textarea class="inline-edit-control hidden" name="bio" rows="3" placeholder="Расскажите о своих целях">Ищу партнёра для регулярных занятий.</textarea><button type="button" class="edit-field" aria-label="Изменить описание">✎</button></div></div><div class="subjects-inline"><div class="study-row"><label>Уровень обучения<select name="education_level"><option value="ege" ${state.profileEducation === 'ege' ? 'selected' : ''}>ЕГЭ</option><option value="oge" ${state.profileEducation === 'oge' ? 'selected' : ''}>ОГЭ</option><option value="university" ${state.profileEducation === 'university' ? 'selected' : ''}>Университет</option></select></label><label>Часов в неделю<input name="hours_per_week" type="number" min="1" max="168" value="${state.profileHours}" required></label></div><div class="subjects-title">Предметы <span>выберите несколько</span></div><div class="subject-picker">${Object.entries(SUBJECTS).map(([value, label]) => `<label class="subject-choice"><input type="checkbox" name="subject_choice" value="${value}" ${state.profileSubjects.includes(value) ? 'checked' : ''}><span>${label}</span></label>`).join('')}</div></div><div class="constructor-actions"><button type="submit" class="primary-btn">Сохранить анкету <span>→</span></button></div></form><pre class="result" id="profile-result">Анкета ещё не загружена</pre></section>`; }

function profilePage() { return `<div class="page-intro"><span class="eyebrow">ACCOUNT / SETTINGS</span><p>Управляйте профилем и настройками приложения.</p></div><section class="account-profile-card"><div class="account-profile-preview"><div class="account-avatar" style="${state.profilePhoto ? `background-image:url('${esc(state.profilePhoto)}')` : ''}">${state.profilePhoto ? '' : esc((state.profileName || state.user?.email || '?')[0]).toUpperCase()}</div><div class="account-profile-name"><div><b>${esc(state.profileName || 'Анкета не настроена')}</b></div><small>${state.profileConfigured ? 'Профиль заполнен' : 'Добавьте информацию о себе'}</small></div></div><button class="inline-logout profile-logout" data-action="logout-profile" aria-label="Выйти" title="Выйти">↪</button><div class="account-profile-actions"><button class="primary-btn" data-action="open-profile-builder">${state.profileConfigured ? 'Изменить анкету' : 'Настроить анкету'} <span>→</span></button></div></section><div class="panel settings-panel"><div class="panel-head"><div><h3>Настройки приложения</h3><small>Тема и параметры аккаунта.</small></div></div><div class="settings-row"><div><b>Тема интерфейса</b><small>Переключите светлую или тёмную тему.</small></div><button class="ghost-btn" data-action="toggle-theme-account">Сменить тему</button></div><div class="settings-row"><div><b>Смена пароля</b><small>Обновите пароль текущего аккаунта.</small></div><button class="ghost-btn" data-action="change-password">Изменить пароль</button></div><div class="settings-row"><div><b>Восстановление пароля</b><small>Получить dev-токен и установить новый пароль.</small></div><button class="ghost-btn" data-action="forgot-password">Восстановить пароль</button></div><div class="settings-row"><div><b>Удаление аккаунта</b><small>Удаляет профиль и связанные данные.</small></div><button class="ghost-btn danger-btn" data-action="delete-account">Удалить</button></div></div>`; }

function feedPage() { const feedIntro = `<div class="page-intro feed-intro"><span class="eyebrow">DISCOVER / FEED</span><p>Мы подберём людей по вашим интересам и учебному ритму.</p></div>`; const profileNotice = state.profileConfigured ? `<div class="profile-summary"><div><b>${esc(state.profileName || 'Ваша анкета')}</b><small>Анкета настроена · её можно изменить в аккаунте.</small></div><button class="ghost-btn" data-page="profile">Изменить</button></div>` : `<div class="profile-alert"><div><b>Настройте анкету</b><span>Добавьте фото, имя, описание и предметы — так рекомендации будут точнее.</span></div><button class="primary-btn" data-action="open-profile-builder">Настроить анкету <span>→</span></button></div>`; return `${feedIntro}${profileNotice}<div class="gesture-hint"><span>← пропустить</span><b>Проведите карточку</b><span>понравился →</span></div><div id="feed-list" class="cards-grid empty-state">Подбираем анкеты…</div>`; }


function chatItems() { return (state.chatsLoaded ? state.matches.filter((item) => state.startedChats.includes(item.id)) : []).map((item) => ({ id: item.id, userId: item.user_id || item.id, name: item.display_name || item.name || `Мэтч #${item.id}`, subject: roleLabel(item.role) || item.subject || 'Взаимный мэтч', avatar: (item.display_name || item.name || '?')[0].toUpperCase(), online: item.is_online, preview: item.last_message || 'Откройте диалог', unread: item.unread_count || 0, time: item.last_message_at ? new Date(item.last_message_at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '' })); }
function availableChatItems() { return state.availableMatches.map((item) => ({ id: item.id, name: item.display_name || item.name || `Мэтч #${item.id}`, subject: roleLabel(item.role) || item.subject || 'Взаимный мэтч', avatar: (item.display_name || item.name || '?')[0].toUpperCase() })); }
function chatRowsMarkup() { if (!state.chatsLoaded) return '<div class="chat-loading">Загружаем чаты…</div>'; const items = chatItems(); return items.length ? items.map((match, index) => `<button class="telegram-row" data-draft-chat="${match.id}"><span class="chat-avatar">${match.avatar}</span><span class="chat-row-main"><b>${esc(match.name)}</b><small>${esc(match.preview)}</small></span><span class="chat-row-meta"><time>${match.time || ''}</time>${match.unread ? `<i>${match.unread}</i>` : ''}</span></button>`).join('') : '<div class="empty-state">Чатов пока нет.</div>'; }

function messagesPage() {
  if (state.messagesView === 'matches') return `<div class="messages-shell"><button class="back-link" data-messages-back>← <span>Все чаты</span></button><div class="messages-heading"><h2>Новый чат</h2><p>Выберите человека из взаимных мэтчей.</p></div><div class="chat-list-frame"><div class="telegram-chat-list draft-matches">${availableChatItems().map((match) => `<button class="telegram-row" data-draft-chat="${match.id}"><span class="chat-avatar">${match.avatar}</span><span class="chat-row-main"><b>${esc(match.name)}</b><small>${esc(match.subject)}</small></span><span class="chat-row-meta">›</span></button>`).join('') || '<div class="empty-state">Взаимных мэтчей пока нет.</div>'}</div></div></div>`;
  if (state.messagesView === 'chat') { const match = chatItems().find((item) => item.id === state.activeMatchId) || { name: 'Собеседник', avatar: '?', online: false }; return `<div class="messages-shell"><button class="back-link" data-messages-back>← <span>Все чаты</span></button><section class="telegram-chat"><header class="telegram-chat-header"><button class="back-icon" data-messages-back aria-label="Назад">←</button><span class="chat-avatar">${match.avatar}</span><div><b>${esc(match.name)}</b><small>${match.online ? 'в сети' : 'был(а) недавно'}</small></div></header><div class="draft-messages" id="messages">${(state.chatMessages || []).map((message) => `<div class="draft-bubble ${message.from === 'me' ? 'mine' : ''}"><span>${esc(message.text)}</span><small>${message.time}</small></div>`).join('') || '<div class="empty-state">Сообщений пока нет.</div>'}</div><form id="message-form" class="message-form"><input id="message-text" placeholder="Напишите сообщение..." maxlength="4000"><button class="primary-btn">Отправить</button></form></section></div>`; }
  return `<div class="messages-shell"><div class="messages-heading"><span class="eyebrow">MESSAGES / INBOX</span><p>Все ваши чаты в одном списке.</p></div><div class="chat-list-frame"><div class="telegram-chat-list"><button class="telegram-row pinned-row" data-new-chat><span class="chat-avatar new-chat-avatar">＋</span><span class="chat-row-main"><b>Новый чат</b><small>Выбрать человека из взаимных мэтчей</small></span><span class="chat-row-meta pin-mark">⌖</span></button>${chatRowsMarkup()}</div></div></div>`;
}

function notificationsPage() { return `<div class="page-intro"><span class="eyebrow">NOTIFICATIONS / ACTIVITY</span><p>Новые события и обновления в одном потоке.</p></div><div id="notifications-list" class="list-panel notifications-feed empty-state">Загружаем уведомления…</div>`; }


function bindPage() {
  document.querySelectorAll('[data-page]').forEach((button) => button.onclick = () => { state.current = button.dataset.page; renderPage(); });
  $('[data-action="start"]')?.addEventListener('click', () => { state.current = 'feed'; renderPage(); });
  $('#landing-register')?.addEventListener('click', () => showAuth('register'));
  $('#landing-login')?.addEventListener('click', () => showAuth('login'));
  $('[data-action="load-profile"]')?.addEventListener('click', loadProfile);
  $('[data-action="logout-profile"]')?.addEventListener('click', signOut);
  $('[data-action="delete-account"]')?.addEventListener('click', showDeleteConfirm);
  $('#profile-form')?.addEventListener('submit', saveProfile);
  $('#profile-photo')?.addEventListener('change', previewProfilePhoto);
  bindInlineProfileFields();
  document.querySelector('[data-action="open-profile-builder"]')?.addEventListener('click', openProfileBuilder);
  document.querySelector('[data-action="toggle-theme-account"]')?.addEventListener('click', toggleTheme);
  bindMobileProfileDrawer();
  $('[data-action="load-messages"]')?.addEventListener('click', loadMessages);
  $('#message-form')?.addEventListener('submit', sendMessage);
  $('#match-id')?.addEventListener('change', loadMessages);
  document.querySelector('[data-new-chat]')?.addEventListener('click', () => { state.messagesView = 'matches'; renderPage(); loadAvailableMatches(); });
  document.querySelectorAll('[data-draft-chat]').forEach((button) => button.addEventListener('click', () => openChat(Number(button.dataset.draftChat))));
  document.querySelectorAll('[data-messages-back]').forEach((button) => button.addEventListener('click', () => { stopChatPolling(); state.messagesView = 'list'; renderPage(); }));
  if (state.current === 'chat' && state.token) hydrateChatMatches();
}

function isCurrentPage(version, page) {
  return state.token && pageVersion === version && state.current === page;
}

function isChatPage(version, view) {
  return isCurrentPage(version, 'messages')
    && (!view || state.messagesView === view);
}

async function loadAvailableMatches() {
  if (!ensureAuth()) return;
  const version = pageVersion;
  let matches = [];
  try { matches = await request('/api/matches'); } catch {}
  if (!isChatPage(version, 'matches')) return;
  state.availableMatches = matches;
  $('#content').innerHTML = messagesPage();
  bindPage();
}

async function loadChats() {
  if (!ensureAuth() || state.messagesView !== 'list') return;
  const version = pageVersion;
  let matches = [];
  try { matches = await request('/api/chats'); } catch {}
  if (!isChatPage(version, 'list')) return;
  state.matches = matches;
  state.chatsLoaded = true;
  $('#content').innerHTML = messagesPage();
  bindPage();
}
function stopChatPolling() { if (state.chatPoller) { clearInterval(state.chatPoller); state.chatPoller = null; } }
function openChat(id) { stopChatPolling(); if (!state.startedChats.includes(id)) { state.startedChats.push(id); localStorage.setItem('tm_started_chats', JSON.stringify(state.startedChats)); request('/api/chats', { method: 'POST', body: JSON.stringify({ user_id: state.availableMatches.find((item) => item.id === id)?.user_id || chatItems().find((item) => item.id === id)?.userId || id }) }).catch(() => {}); } state.activeMatchId = id; state.messagesView = 'chat'; state.chatMessages = []; renderPage(); loadMessages(); state.chatPoller = setInterval(() => { if (state.current === 'messages' && state.messagesView === 'chat') loadMessages(); }, 5000); }


async function hydrateChatMatches() {
  try { state.matches = await request('/api/matches'); const select = $('#match-id'); if (select) select.innerHTML = `<option value="">Выберите мэтч</option>${state.matches.map((match) => `<option value="${match.id}">Мэтч #${match.id}</option>`).join('')}`; } catch (error) { setNotice(error.message, 'error'); }
}

function ensureAuth() { if (!state.token) { showAuth('login'); setNotice('Сначала войдите или зарегистрируйтесь', 'error'); return false; } return true; }
async function loadProfile() { if (!ensureAuth()) return; const version = pageVersion; try { const data = await request('/api/profile'); if (pageVersion !== version || !state.token) return; const form = $('#profile-form'); Object.entries(data).forEach(([key, value]) => { const input = form?.elements[key]; if (value == null) return; if (key === 'subjects' && Array.isArray(value)) { if (!form) return; form.querySelectorAll('input[name=subject_choice]').forEach((choice) => { choice.checked = value.includes(choice.value); }); if (input?.multiple) [...input.options].forEach((option) => { option.selected = value.includes(option.value); }); return; } if (input) input.value = value; }); if (data.education_level) { state.profileEducation = data.education_level; localStorage.setItem('tm_profile_education', data.education_level); } if (data.hours_per_week) { state.profileHours = Number(data.hours_per_week); localStorage.setItem('tm_profile_hours', String(state.profileHours)); } if (Array.isArray(data.subjects)) { state.profileSubjects = data.subjects; localStorage.setItem('tm_profile_subjects', JSON.stringify(data.subjects)); } document.querySelectorAll('[data-edit-field]').forEach((row) => { const control = row.querySelector('.inline-edit-control'); const display = row.querySelector('.field-display'); if (control && display) { if (control.name === 'education_level') display.textContent = ({ ege: 'ЕГЭ', oge: 'ОГЭ', university: 'Университет' })[control.value] || 'Уровень обучения'; else if (control.name === 'hours_per_week') display.textContent = `${control.value || 0} часов в неделю`; else display.textContent = control.value || (control.name === 'display_name' ? 'Ваше имя' : 'Расскажите о своих целях'); } }); if ($('#profile-result')) $('#profile-result').textContent = JSON.stringify(data, null, 2); } catch (error) { if (pageVersion === version && state.token && !error.message.includes('(404)')) setNotice(error.message, 'error'); } }
function bindMobileProfileDrawer() { const panel = document.querySelector('.profile-summary'); if (!panel) return; panel.addEventListener('click', (event) => { if (event.target.closest('button')) return; panel.classList.toggle('is-open'); }); }

function bindInlineProfileFields() { document.querySelectorAll('[data-edit-field]').forEach((row) => { const control = row.querySelector('.inline-edit-control'); const display = row.querySelector('.field-display'); const edit = row.querySelector('.edit-field'); if (!control || !display) return; const sync = () => { if (control.name === 'education_level') { const labels = { ege: 'ЕГЭ', oge: 'ОГЭ', university: 'Университет' }; display.textContent = labels[control.value] || 'Уровень обучения'; } else if (control.name === 'hours_per_week') display.textContent = `${control.value || 0} часов в неделю`; else display.textContent = control.value || (control.name === 'display_name' ? 'Ваше имя' : 'Расскажите о своих целях'); }; const open = () => { display.classList.add('hidden'); control.classList.remove('hidden'); edit?.classList.add('active'); control.focus(); if (typeof control.setSelectionRange === 'function') { const end = control.value.length; control.setSelectionRange(end, end); } }; const close = () => { sync(); control.classList.add('hidden'); display.classList.remove('hidden'); edit?.classList.remove('active'); }; row.addEventListener('click', (event) => { if (event.target !== control && event.target !== edit) open(); }); edit?.addEventListener('click', (event) => { event.stopPropagation(); open(); }); control.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); close(); } }); control.addEventListener('blur', close); control.addEventListener('change', close); control.addEventListener('input', sync); }); }

function previewProfilePhoto(event) { const file = event.target.files?.[0]; if (!file) return; const reader = new FileReader(); reader.onload = () => openPhotoCropper(String(reader.result)); reader.readAsDataURL(file); }
function openPhotoCropper(dataUrl) { const modal = $('#modal'); const content = $('#modal-content'); if (!modal || !content) return; modal.classList.remove('hidden'); content.className = 'modal cropper-modal'; content.innerHTML = `<div class="cropper-stage" id="cropper-stage"><img id="crop-image" src="${esc(dataUrl)}" alt="Предпросмотр фото"><div class="crop-frame" id="crop-frame"><span></span><i class="crop-handle nw"></i><i class="crop-handle ne"></i><i class="crop-handle sw"></i><i class="crop-handle se"></i></div></div><div class="cropper-toolbar"><div class="crop-hint">Перетащите квадрат, чтобы выбрать область фото</div><div class="crop-actions"><button type="button" class="ghost-btn" id="crop-cancel">Отмена</button><button type="button" class="primary-btn" id="crop-save">Сохранить</button></div></div>`; const stage = $('#cropper-stage'); const frame = $('#crop-frame'); const image = $('#crop-image'); let startX = 0; let startY = 0; let originX = 0; let originY = 0; let mode = 'move'; const imageBounds = () => { const ratio = image.naturalWidth / image.naturalHeight || 1; const sw = stage.clientWidth; const sh = stage.clientHeight; let width = sw; let height = sw / ratio; if (height > sh) { height = sh; width = sh * ratio; } return { left: (sw - width) / 2, top: (sh - height) / 2, width, height }; }; let corner = ''; let startSize = 0; let startLeft = 0; let startTop = 0; const move = (event) => { if (!startX) return; const point = event; const stageRect = stage.getBoundingClientRect(); const dx = point.clientX - startX; const dy = point.clientY - startY; if (mode === 'move') { const bounds = imageBounds(); const maxX = bounds.left + bounds.width - frame.offsetWidth; const maxY = bounds.top + bounds.height - frame.offsetHeight; const left = Math.max(bounds.left, Math.min(maxX, originX + dx)); const top = Math.max(bounds.top, Math.min(maxY, originY + dy)); frame.style.left = `${left + frame.offsetWidth / 2}px`; frame.style.top = `${top + frame.offsetHeight / 2}px`; } else { const minSize = 120; const bounds = imageBounds(); const maxSize = Math.min(bounds.width, bounds.height); let size = startSize; if (corner === 'se') size = startSize + Math.max(dx, dy); if (corner === 'sw') size = startSize + Math.max(-dx, dy); if (corner === 'ne') size = startSize + Math.max(dx, -dy); if (corner === 'nw') size = startSize + Math.max(-dx, -dy); size = Math.max(minSize, Math.min(maxSize, size)); let left = startLeft; let top = startTop; if (corner.includes('w')) left = startLeft + startSize - size; if (corner.includes('n')) top = startTop + startSize - size; left = Math.max(bounds.left, Math.min(bounds.left + bounds.width - size, left)); top = Math.max(bounds.top, Math.min(bounds.top + bounds.height - size, top)); frame.style.width = `${size}px`; frame.style.height = `${size}px`; frame.style.left = `${left + size / 2}px`; frame.style.top = `${top + size / 2}px`; } }; const stop = () => { startX = 0; frame.classList.remove('dragging'); }; const begin = (event) => { event.preventDefault(); frame.setPointerCapture?.(event.pointerId); const point = event; const rect = frame.getBoundingClientRect(); const stageRect = stage.getBoundingClientRect(); startX = point.clientX; startY = point.clientY; originX = rect.left - stageRect.left; originY = rect.top - stageRect.top; startSize = rect.width; startLeft = originX; startTop = originY; mode = event.target.classList.contains('crop-handle') ? 'resize' : 'move'; corner = event.target.dataset.corner || [...event.target.classList].find((name) => ['nw','ne','sw','se'].includes(name)) || ''; frame.classList.add('dragging'); }; frame.addEventListener('pointerdown', begin); window.addEventListener('pointermove', move); window.addEventListener('pointerup', stop); requestAnimationFrame(() => { const bounds = imageBounds(); const size = Math.min(bounds.width, bounds.height) * .6; frame.style.width = `${size}px`; frame.style.height = `${size}px`; frame.style.left = `${bounds.left + bounds.width / 2}px`; frame.style.top = `${bounds.top + bounds.height / 2}px`; }); const restoreProfileEditor = () => { content.className = 'modal profile-builder-modal'; content.innerHTML = `<button class="modal-close" id="modal-close" aria-label="Закрыть">×</button>${profileConstructorMarkup()}`; $('#modal-close').onclick = closeModal; bindPage(); loadProfile(); }; const close = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop); restoreProfileEditor(); }; $('#crop-cancel').onclick = close; $('#crop-save').onclick = () => { const bounds = imageBounds(); const stageRect = stage.getBoundingClientRect(); const fr = frame.getBoundingClientRect(); const sx = Math.max(0, (fr.left - stageRect.left - bounds.left) / bounds.width * image.naturalWidth); const sy = Math.max(0, (fr.top - stageRect.top - bounds.top) / bounds.height * image.naturalHeight); const sw = Math.min(image.naturalWidth - sx, fr.width / bounds.width * image.naturalWidth); const sh = Math.min(image.naturalHeight - sy, fr.height / bounds.height * image.naturalHeight); const crop = Math.min(sw, sh); const canvas = document.createElement('canvas'); canvas.width = 800; canvas.height = 800; const ctx = canvas.getContext('2d'); ctx.drawImage(image, sx, sy, crop, crop, 0, 0, 800, 800); state.profilePhoto = canvas.toDataURL('image/jpeg', .9); localStorage.setItem('tm_profile_photo', state.profilePhoto); const cover = $('#profile-cover'); if (cover) { cover.classList.remove('empty-photo'); cover.classList.add('has-photo'); cover.style.backgroundImage = `url("${state.profilePhoto}")`; cover.style.backgroundSize = 'cover'; } close(); }; }

async function saveProfile(event) { event.preventDefault(); if (!ensureAuth()) return; const data = Object.fromEntries(new FormData(event.target)); state.profileName = String(data.display_name || '').trim(); localStorage.setItem('tm_profile_name', state.profileName); localStorage.setItem('tm_profile_configured', '1'); localStorage.setItem('tm_profile_owner', String(state.user?.user_id || '')); state.profileConfigured = true; data.hours_per_week = Number(data.hours_per_week); data.price_per_hour = data.price_per_hour ? Number(data.price_per_hour) : null; data.subjects = [...(event.target?.querySelectorAll('input[name=subject_choice]:checked') || [])].map((choice) => choice.value); state.profileEducation = String(data.education_level || 'ege'); state.profileHours = Number(data.hours_per_week || 6); state.profileSubjects = data.subjects; localStorage.setItem('tm_profile_education', state.profileEducation); localStorage.setItem('tm_profile_hours', String(state.profileHours)); localStorage.setItem('tm_profile_subjects', JSON.stringify(state.profileSubjects)); data.display_name = state.profileName; delete data.subject_choice; delete data.profile_photo; const photo = event.target.querySelector('#profile-photo')?.files?.[0]; try { if (photo) { const upload = new FormData(); upload.append('file', photo); const uploaded = await request('/api/profile/avatar', { method: 'POST', body: upload }); if (uploaded?.avatar_url) data.avatar_url = uploaded.avatar_url; } const result = await request('/api/profile', { method: 'POST', body: JSON.stringify(data) }); if ($('#profile-result')) $('#profile-result').textContent = JSON.stringify(result, null, 2); setNotice('Анкета сохранена', 'success'); if (!$('#modal')?.classList.contains('hidden')) closeModal(); renderPage(); } catch (error) { if (!$('#modal')?.classList.contains('hidden')) closeModal(); renderPage(); setNotice(`Анкета сохранена локально. API: ${error.message}`, 'info'); } }

function renderFeedCards(data) { const list = $('#feed-list'); if (!list) return; list.className = 'cards-grid feed-deck'; list.innerHTML = data.length ? data.map((profile, index) => { const image = avatarUrl(profile.avatar_url); const matchedSubjects = profile.matched_subjects || profile.subjects || []; return `<article class="profile-card deck-card feed-profile-card" data-card data-index="${index}" style="${image ? `background-image:url('${esc(image)}')` : ''}"><div class="feed-card-shade"></div><div class="feed-card-content"><div class="feed-card-top"></div><div class="feed-card-copy"><h3>${esc(profile.display_name || profile.email || 'Пользователь')}</h3><p>${esc(profile.bio || 'Описание не заполнено')}</p><div class="feed-card-meta"><span>${esc(educationLabel(profile.education_level))}</span><span>${Number(profile.hours_per_week || 0) || '—'} ч/нед</span>${matchedSubjects.map((subject) => `<span>${esc(SUBJECTS[subject] || subject)}</span>`).join('')}${profile.price_per_hour ? `<span>${profile.price_per_hour} ₽/ч</span>` : ''}</div></div><div class="swipe-actions"><button class="swipe dislike" data-swipe="dislike" data-id="${profile.user_id}" aria-label="Пропустить">×</button><button class="swipe like" data-swipe="like" data-id="${profile.user_id}" aria-label="Нравится">♡</button></div></div></article>`; }).join('') : '<div class="empty-state">Подходящих анкет пока нет.</div>'; document.querySelectorAll('[data-swipe]').forEach((button) => button.onclick = () => swipe(button.dataset.id, button.dataset.swipe)); bindSwipeGestures(); }

async function loadFeed() { if (!ensureAuth()) return; const version = pageVersion; try { const profiles = await request('/api/feed?limit=20'); if (isCurrentPage(version, 'feed')) renderFeedCards(profiles); } catch { if (isCurrentPage(version, 'feed')) renderFeedCards(DEMO_FEED); } }

function bindSwipeGestures() { document.querySelectorAll('[data-card]').forEach((card) => { let startX = 0; let dx = 0; card.addEventListener('pointerdown', (event) => { startX = event.clientX; dx = 0; card.setPointerCapture?.(event.pointerId); card.classList.add('dragging'); }); card.addEventListener('pointermove', (event) => { if (!startX) return; dx = event.clientX - startX; card.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`; }); card.addEventListener('pointerup', () => { if (!startX) return; card.classList.remove('dragging'); const id = card.querySelector('[data-id]')?.dataset.id; if (Math.abs(dx) > 90 && id) { const action = dx > 0 ? 'like' : 'dislike'; card.classList.add(dx > 0 ? 'swipe-out-right' : 'swipe-out-left'); setTimeout(() => swipe(id, action), 160); } else card.style.transform = ''; startX = 0; }); }); }
async function swipe(id, action) { try { const data = await request('/api/swipes', { method: 'POST', body: JSON.stringify({ target_id: Number(id), action }) }); setNotice(data.matched ? 'Мэтч создан ✦' : `Действие «${action}» сохранено`, 'success'); loadFeed(); } catch (error) { setNotice(error.message, 'error'); } }
async function loadMessages() { if (!ensureAuth()) return; const version = pageVersion; const id = state.activeMatchId; if (!id) return setNotice('Укажите ID мэтча', 'error'); try { const data = await request(`/api/chats/${id}/messages`); if (!isChatPage(version, 'chat') || state.activeMatchId !== id) return; state.chatMessages = data; const messages = $('#messages'); if (!messages) return; messages.innerHTML = data.length ? data.map((message) => { const person = chatItems().find((item) => item.userId === message.sender_id); const senderName = message.sender_id === state.user?.user_id ? 'Вы' : (person?.name || 'Собеседник'); return `<div class="message"><span>${esc(senderName)}</span><p>${esc(message.text)}</p><small>${new Date(message.created_at).toLocaleString('ru-RU')}</small></div>`; }).join('') : '<div class="empty-state">Сообщений пока нет.</div>'; } catch (error) { if (isChatPage(version, 'chat')) setNotice(error.message, 'error'); } }
async function sendMessage(event) { event.preventDefault(); if (!ensureAuth()) return; const version = pageVersion; const id = state.activeMatchId; const text = $('#message-text').value.trim(); if (!id || !text) return setNotice('Выберите собеседника и введите сообщение', 'error'); try { await request(`/api/chats/${id}/messages`, { method: 'POST', body: JSON.stringify({ text }) }); if (!isChatPage(version, 'chat') || state.activeMatchId !== id) return; $('#message-text').value = ''; loadMessages(); } catch (error) { if (isChatPage(version, 'chat')) setNotice(error.message, 'error'); } }
async function loadNotifications() { if (!ensureAuth()) return; const version = pageVersion; let data; try { data = await request('/api/notifications'); } catch { data = DEMO_NOTIFICATIONS; } if (!isCurrentPage(version, 'notifications')) return; const list = $('#notifications-list'); if (!list) return; list.className = 'list-panel notifications-feed'; list.innerHTML = data.length ? data.map((item) => `<article class="notification-item ${item.is_read ? '' : 'unread'}"><span class="notification-icon ${esc(item.type || 'system')}">${item.type === 'message' ? '✉' : item.type === 'match' ? '♡' : '◷'}</span><div><b>${esc(item.title)}</b><small>${esc(item.body || '')} · ${item.created_at ? new Date(item.created_at).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}</small></div></article>`).join('') : '<div class="empty-state">Новых уведомлений пока нет.</div>'; }


function openProfileBuilder() { const modal = $('#modal'); const content = $('#modal-content'); if (!modal || !content) return; modal.classList.remove('hidden'); content.className = 'modal profile-builder-modal'; content.innerHTML = `<button class="modal-close" id="modal-close" aria-label="Закрыть">×</button>${profileConstructorMarkup()}`; $('#modal-close').onclick = closeModal; bindPage(); loadProfile(); }

function showAuth(mode) { $('#modal').classList.remove('hidden'); $('#modal-content').className = 'modal'; $('#modal-content').innerHTML = `<button class="modal-close" id="modal-close">×</button><span class="eyebrow">AUTH / ${mode.toUpperCase()}</span><h2>${mode === 'login' ? 'С возвращением' : 'Создать аккаунт'}</h2><p class="muted">API: ${API}</p><form id="auth-form"><label>Email<input name="email" type="email" placeholder="you@example.com" required></label><label>Пароль<input name="password" type="password" minlength="6" placeholder="минимум 6 символов" required></label>${mode === 'register' ? '<label>Роль<select name="role"><option value="student">Ученик</option><option value="tutor">Преподаватель</option></select></label>' : ''}<button class="primary-btn full-btn">${mode === 'login' ? 'Войти →' : 'Зарегистрироваться →'}</button></form><button class="switch-auth" id="switch-auth">${mode === 'login' ? 'Нет аккаунта? Зарегистрироваться' : 'Уже есть аккаунт? Войти'}</button>`; $('#modal-close').onclick = closeModal; $('#modal').onclick = (event) => { if (event.target.id === 'modal') closeModal(); }; $('#switch-auth').onclick = () => showAuth(mode === 'login' ? 'register' : 'login'); $('#auth-form').onsubmit = (event) => submitAuth(event, mode); }
function showAccountAction(type) { const reset = type === 'reset'; $('#modal').classList.remove('hidden'); $('#modal-content').innerHTML = `<button class="modal-close" id="modal-close">×</button><span class="eyebrow">ACCOUNT / ${reset ? 'RESET PASSWORD' : 'CHANGE PASSWORD'}</span><h2>${reset ? 'Восстановление пароля' : 'Смена пароля'}</h2><p class="muted">${reset ? 'Введите email, чтобы получить токен восстановления.' : 'Введите текущий и новый пароль.'}</p><form id="account-action-form">${reset ? '<label>Email<input name="email" type="email" value="'+esc(state.user?.email || '')+'" required></label><div id="reset-step-two" class="hidden"><label>Токен<input name="token" placeholder="Токен из ответа API"></label><label>Новый пароль<input name="new_password" type="password" minlength="6"></label></div><button type="button" class="ghost-btn full-btn" id="request-reset">Получить токен</button><button type="submit" class="primary-btn full-btn hidden" id="apply-reset">Установить новый пароль</button>' : '<label>Текущий пароль<input name="current_password" type="password" required></label><label>Новый пароль<input name="new_password" type="password" minlength="6" required></label><button class="primary-btn full-btn">Изменить пароль</button>'}</form>`; $('#modal-close').onclick=closeModal; if(reset) $('#request-reset').onclick=requestResetFromModal; $('#account-action-form').onsubmit=(event)=>submitAccountAction(event,type); }
async function requestResetFromModal() { const form=$('#account-action-form'); const email=form.elements.email.value; try { const data=await request('/api/auth/forgot-password',{method:'POST',body:JSON.stringify({email})}); const step=form.querySelector('#reset-step-two'); step.classList.remove('hidden'); form.elements.token.value=data.reset_token || ''; form.elements.token.required=true; form.elements.new_password.required=true; $('#request-reset').classList.add('hidden'); $('#apply-reset').classList.remove('hidden'); setNotice(data.reset_token ? 'Токен получен, введите новый пароль' : 'Инструкция отправлена на email','success'); } catch(error){setNotice(error.message,'error');} }
async function submitAccountAction(event,type) { event.preventDefault(); const data=Object.fromEntries(new FormData(event.target)); try { if(type==='change') { await request('/api/me/password',{method:'POST',body:JSON.stringify(data)}); setNotice('Пароль изменён','success'); closeModal(); } else { await request('/api/auth/reset-password',{method:'POST',body:JSON.stringify({token:data.token,new_password:data.new_password})}); setNotice('Пароль восстановлен','success'); closeModal(); } } catch(error){setNotice(error.message,'error');} }
function closeModal() { $('#modal').classList.add('hidden'); $('#modal-content').className = 'modal'; }
function showDeleteConfirm() { $('#modal').classList.remove('hidden'); $('#modal-content').innerHTML = `<button class="modal-close" id="modal-close">×</button><span class="eyebrow">ACCOUNT / DELETE</span><h2>Удалить аккаунт?</h2><p class="muted">Профиль, анкета, мэтчи, сообщения и группы будут удалены без возможности восстановления.</p><div class="confirm-actions"><button class="ghost-btn" id="cancel-delete">Отмена</button><button class="danger-btn primary-btn" id="confirm-delete">Удалить аккаунт</button></div>`; $('#modal-close').onclick=closeModal; $('#cancel-delete').onclick=closeModal; $('#confirm-delete').onclick=deleteAccount; }
function clearLocalProfile() { ['tm_profile_configured','tm_profile_name','tm_profile_photo','tm_profile_education','tm_profile_hours','tm_profile_subjects','tm_profile_owner'].forEach((key) => localStorage.removeItem(key)); state.profileConfigured = false; state.profileName = ''; state.profilePhoto = ''; state.profileEducation = 'ege'; state.profileHours = 6; state.profileSubjects = ['math']; }

async function deleteAccount() { try { await request('/api/me',{method:'DELETE'}); clearSession(); clearLocalProfile(); closeModal(); render(); } catch(error){setNotice(error.message,'error');} }
async function submitAuth(event, mode) { event.preventDefault(); const data = Object.fromEntries(new FormData(event.target)); try { const result = await request(`/api/auth/${mode}`, { method: 'POST', body: JSON.stringify(data) }); const savedOwner = localStorage.getItem('tm_profile_owner'); if (savedOwner && savedOwner !== String(result.user_id)) clearLocalProfile(); state.token = result.token; state.user = result; state.current = 'feed'; localStorage.setItem('tm_token', result.token); closeModal(); updateIdentity(); setNotice(mode === 'login' ? 'Вход выполнен' : 'Аккаунт создан и вход выполнен', 'success'); render(); } catch (error) { setNotice(error.message, 'error'); } }

render();
restoreSession();














