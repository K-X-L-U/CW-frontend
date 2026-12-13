import './site.css';
import './fonts.css';
import { mountPeoplePage } from './people.js';
import { safePhoto } from './people-data.js';
import { mountConversations } from './conversations.js';
import { mountChatsWorkspace } from './chats-workspace.js';
import { landingMarkup, sections, shellMarkup } from './interface.js';
import { makeAccessDialog } from './access-dialog.js';
import { mountSchedule } from './schedule.js';
import { mountTimeline, openEventDetails } from './context-events.js';
import { openEventEditor } from './event-editor.js';

const API = (import.meta.env.VITE_API_URL || 'https://app.tutor-match-api.tech').replace(/\/$/, '');
const state = {
  token: localStorage.getItem('tm_token') || '',
  user: null,
  displayName: '',
  sessionError: '',
  current: 'feed',
  openMatchId: null,
  openGroupId: null,
};
const ROLE_LABELS = { student: 'Ученик', tutor: 'Преподаватель' };
const roleLabel = (value) => ROLE_LABELS[value] || '';
const $ = (selector) => document.querySelector(selector);
const esc = (value = '') => String(value).replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));

async function request(path, options = {}) {
  const { responseType, signal: parent, ...init } = options;
  const timeout = AbortSignal.timeout(options.body instanceof FormData || responseType === 'blob' ? 60000 : 15000);
  const signal = parent ? AbortSignal.any([parent, timeout]) : timeout;
  const headers = {
    ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
    ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
    ...options.headers,
  };
  let response, text;
  try {
    response = await fetch(`${API}${path}`, { ...init, signal, headers });
    if (response.ok && responseType === 'blob') return await response.blob();
    text = await response.text();
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    if (error.name === 'TimeoutError') throw new Error('Время ожидания истекло. Проверьте подключение и повторите.');
    throw new Error('Не удалось связаться с сервером. Проверьте подключение и повторите.');
  }
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) {
    const detail = typeof data === 'string' ? data : data?.message || data?.error || '';
    const label = response.status >= 500 ? 'Ошибка сервера' : 'Ошибка запроса';
    const error = new Error(`${label} (${response.status})${detail ? `: ${detail}` : ''}`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

let unmountPage;

function stopPageWork() {
  unmountPage?.();
  unmountPage = undefined;
}

function clearSession() {
  stopPageWork();
  Object.assign(state, {
    token: '', user: null, displayName: '', sessionError: '', current: 'feed', openMatchId: null, openGroupId: null,
  });
  localStorage.removeItem('tm_token');
}

async function restoreSession() {
  const token = state.token;
  if (!token) return;
  state.sessionError = '';
  try {
    const user = await request('/api/me');
    if (state.token !== token) return;
    state.user = user;
    updateIdentity();
    renderPage();
  } catch (error) {
    if (state.token !== token) return;
    if (error.status === 401) {
      clearSession();
      render();
    } else {
      state.sessionError = error.message;
      renderPage();
    }
  }
}

function clearLandingHash() {
  if (['#top', '#lesson', '#how'].includes(location.hash)) {
    history.replaceState(history.state, '', location.href.split('#')[0]);
  }
}

function scrollLanding(event) {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const section = document.getElementById(event.currentTarget.hash.slice(1));
  if (!section) return;
  event.preventDefault();
  clearLandingHash();
  const target = section.querySelector('.ui-brand') ?? section;
  if (target === section) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  section.scrollIntoView({ block: 'start' });
}

function render() {
  applyTheme();
  if (state.token || location.hash === '#top') clearLandingHash();
  if (!state.token) {
    stopPageWork();
    $('#app').innerHTML = landingMarkup();
    for (const link of document.querySelectorAll('.welcome a[href^="#"]')) {
      link.addEventListener('click', scrollLanding);
    }
    $('#public-login').onclick = (event) => showAuth('login', event.currentTarget);
    for (const button of document.querySelectorAll('[data-register-role]')) {
      button.onclick = () => showAuth('register', button, { role: button.dataset.registerRole });
    }
    $('#theme-toggle').onclick = toggleTheme;
    return;
  }
  $('#app').innerHTML = shellMarkup();
  bindShell();
  updateIdentity();
  renderPage();
}

const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');

function applyTheme() {
  const preference = localStorage.getItem('tm_theme') || 'system';
  const theme = preference === 'light' || preference === 'dark'
    ? preference
    : (systemTheme.matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name=theme-color]').content = theme === 'dark' ? '#18251f' : '#fbf7ee';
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
  window.scrollTo(0, 0);
}

function bindShell() {
  $('#logout')?.addEventListener('click', signOut);
  $('#theme-toggle')?.addEventListener('click', toggleTheme);
}

function updateIdentity(profile) {
  if (profile !== undefined) state.displayName = profile?.display_name || '';
  const name = state.displayName || state.user?.email || 'Мой аккаунт';
  const role = roleLabel(state.user?.role);
  const label = $('#user-email');
  const roleLabelNode = $('#user-role');
  const avatar = $('#user-avatar');
  if (label) { label.textContent = name; label.title = name; }
  if (roleLabelNode) roleLabelNode.textContent = role;
  if (avatar) avatar.textContent = (state.displayName || state.user?.email || role || '?')[0].toLocaleUpperCase('ru');
}

function navigate(page, matchId = null, groupId = null) {
  if (state.current === page && matchId === null && groupId === null) return;
  state.current = page;
  state.openMatchId = matchId;
  state.openGroupId = groupId;
  renderPage();
  window.scrollTo(0, 0);
  $('#page-title').focus({ preventScroll: true });
}

function enterMatchedChat(matchId) {
  navigate('messages', matchId);
}

function mountStudySection(content) {
  const life = new AbortController();
  const options = { request, user: state.user, esc, signal: life.signal };
  const root = document.createElement('div');
  content.replaceChildren(root);
  let dispose;
  if (state.current === 'schedule') {
    root.id = 'schedule-root';
    dispose = mountSchedule(root, options);
  } else {
    const chats = state.current === 'messages';
    const photoBase = new URL(API, location.href).href;
    root.id = chats ? 'chats-root' : 'conversations-root';
    const props = {
      ...options, openMatchId: state.openMatchId, openGroupId: state.openGroupId,
      avatarUrl: value => safePhoto(value, photoBase),
      onOpenMatch: enterMatchedChat, onOpenGroup: id => navigate('messages', null, id),
      onOpenEvent: (id, trigger, target, signal = life.signal) => openEventDetails({ ...options, id, trigger, target, signal }),
      onCreateEvent: (target, trigger, signal = life.signal) => openEventEditor({ ...options, target, trigger, signal,
        onSaved: () => root.dispatchEvent(new Event('eventsaved')) }),
      mountTimeline: (host, props) => mountTimeline(host, { ...options, ...props, workspace: root }),
    };
    dispose = chats ? mountChatsWorkspace(root, props) : mountConversations(root, state.current, props);
  }
  return () => { life.abort(); dispose?.(); };
}

function renderPage() {
  stopPageWork();
  $('#page-title').textContent = sections.find(({ id }) => id === state.current).title;
  document.querySelectorAll('.sidebar [data-page]').forEach((button) => {
    const current = button.dataset.page === state.current;
    button.classList.toggle('active', current);
    if (current) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  const content = $('#content');
  if (!state.user) {
    content.innerHTML = state.sessionError
      ? `<div class="people-state"><p role="alert">${esc(state.sessionError)}</p><button class="ui-button ui-button-outline" id="session-retry">Повторить</button><button class="ui-button" id="session-logout">Выйти</button></div>`
      : '<p role="status">Проверяем сессию…</p>';
    $('#session-retry')?.addEventListener('click', () => { state.sessionError = ''; renderPage(); restoreSession(); });
    $('#session-logout')?.addEventListener('click', signOut);
  } else if (state.current === 'profile' || state.current === 'feed') {
    content.innerHTML = '<div id="people-root"></div>';
    unmountPage = mountPeoplePage($('#people-root'), state.current, {
      request, user: state.user, esc, api: API, showAuth, signOut, toggleTheme,
      onNavigate: navigate, onMatch: enterMatchedChat, onIdentity: updateIdentity,
    });
  } else {
    unmountPage = mountStudySection(content);
  }
  document.querySelectorAll('.sidebar [data-page]').forEach((button) => {
    button.onclick = () => navigate(button.dataset.page);
  });
}

function finishSignIn(result) {
  state.token = result.token;
  state.user = result;
  state.displayName = '';
  state.current = 'feed';
  state.openMatchId = null;
  state.openGroupId = null;
  localStorage.setItem('tm_token', result.token);
  render();
  window.scrollTo(0, 0);
  $('#page-title').focus({ preventScroll: true });
}

const showAuth = makeAccessDialog({
  request, onAuthenticated: finishSignIn,
  onSessionEnd() {
    if (!state.token) return false;
    signOut();
    return true;
  },
});

render();
restoreSession();
