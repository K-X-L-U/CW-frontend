import './styles.css';
import './site.css';
import './fonts.css';
import { mountPeoplePage } from './people.js';
import { landingMarkup, sections, shellMarkup } from './interface.js';
import { makeAccessDialog } from './access-dialog.js';
import { mountStudyPage } from './study-pages.js';

const API = (import.meta.env.VITE_API_URL || 'https://app.tutor-match-api.tech').replace(/\/$/, '');
const state = {
  token: localStorage.getItem('tm_token') || '',
  user: null,
  displayName: '',
  sessionError: '',
  matches: [],
  activeMatchId: null,
  current: 'feed',
  messagesView: 'list',
  chatPoller: null,
  chatsLoaded: false,
  availableMatches: [],
  startedChats: [],
};
const ROLE_LABELS = { student: 'Ученик', tutor: 'Преподаватель' };
const roleLabel = (value) => ROLE_LABELS[value] || '';
const DEMO_NOTIFICATIONS = [{ type: 'match', title: 'Новый взаимный мэтч', body: 'Анна Петрова тоже поставила вам лайк', created_at: new Date().toISOString(), is_read: false }, { type: 'message', title: 'Новое сообщение', body: 'Илья Смирнов написал вам', created_at: new Date(Date.now() - 3600000).toISOString(), is_read: false }, { type: 'event', title: 'Напоминание о занятии', body: 'Разбор задач сегодня в 18:00', created_at: new Date(Date.now() - 86400000).toISOString(), is_read: true }];

const $ = (selector) => document.querySelector(selector);
const esc = (value = '') => String(value).replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
const avatarUrl = (value = '') => value ? (/^https?:\/\//i.test(value) ? value : `${API}${value}`) : '';

async function request(path, options = {}) {
  const headers = { ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}), ...(options.headers || {}) };
  let response;
  try {
    response = await fetch(`${API}${path}`, { ...options, headers });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('Не удалось связаться с сервером. Проверьте подключение и повторите.');
  }
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) { const detail = typeof data === 'string' ? data : data?.message || data?.error || ''; const error = new Error(`${response.status === 500 ? 'Ошибка сервера' : 'Ошибка запроса'} (${response.status})${detail ? `: ${detail}` : ''}`); error.status = response.status; throw error; }
  return data;
}

let unmountPage;
let pageVersion = 0;

function stopPageWork() {
  pageVersion += 1;
  unmountPage?.();
  unmountPage = undefined;
}

function clearSession() {
  stopPageWork();
  stopChatPolling();
  Object.assign(state, {
    token: '', user: null, displayName: '', sessionError: '', current: 'feed', matches: [], availableMatches: [], startedChats: [],
    activeMatchId: null, messagesView: 'list', chatsLoaded: false, chatMessages: [],
  });
  localStorage.removeItem('tm_token');
}

function restoreStartedChats() {
  try {
    state.startedChats = JSON.parse(localStorage.getItem(`tm_started_chats_${state.user.user_id}`) || '[]');
  } catch {
    state.startedChats = [];
  }
}

async function restoreSession() {
  const token = state.token;
  if (!token) return;
  state.sessionError = '';
  try {
    const user = await request('/api/me');
    if (state.token !== token) return;
    state.user = user;
    restoreStartedChats();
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

function setNotice(message, type = 'info') {
  const node = $('#notice');
  if (!node) return;
  node.textContent = message;
  node.className = `notice ${type}`;
  if (message) setTimeout(() => { if (node) { node.textContent = ''; node.className = 'notice'; } }, 5000);
}

function render() {
  applyTheme();
  if (!state.token) {
    stopPageWork();
    stopChatPolling();
    $('#app').innerHTML = landingMarkup();
    $('#public-login').onclick = (event) => showAuth('login', event.currentTarget);
    $('#public-register').onclick = (event) => showAuth('register', event.currentTarget);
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

function navigate(page) {
  if (state.current === page) return;
  state.current = page;
  renderPage();
  window.scrollTo(0, 0);
  $('#page-title').focus({ preventScroll: true });
}

function enterMatchedChat(matchId, userId) {
  state.current = 'messages';
  openChat(matchId, userId);
  window.scrollTo(0, 0);
  $('#page-title').focus({ preventScroll: true });
}

function renderPage() {
  stopPageWork();
  if (state.current !== 'messages') stopChatPolling();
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
  } else if (state.current === 'groups' || state.current === 'calendar') {
    content.innerHTML = '<div id="study-root"></div>';
    unmountPage = mountStudyPage($('#study-root'), state.current, { request, user: state.user, esc });
  } else if (state.current === 'profile' || state.current === 'feed') {
    content.innerHTML = '<div id="people-root"></div>';
    unmountPage = mountPeoplePage($('#people-root'), state.current, {
      request, user: state.user, esc, api: API, showAuth, signOut, toggleTheme,
      onNavigate: navigate, onMatch: enterMatchedChat, onIdentity: updateIdentity,
    });
  } else {
    content.innerHTML = state.current === 'messages' ? messagesPage() : notificationsPage();
  }
  bindPage();
  if (state.user && state.current === 'messages') loadChats();
  if (state.user && state.current === 'notifications') loadNotifications();
}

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
  document.querySelectorAll('[data-page]').forEach((button) => button.onclick = () => navigate(button.dataset.page));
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
function openChat(id, targetUserId) { stopChatPolling(); if (!state.startedChats.includes(id)) { state.startedChats.push(id); localStorage.setItem(`tm_started_chats_${state.user.user_id}`, JSON.stringify(state.startedChats)); request('/api/chats', { method: 'POST', body: JSON.stringify({ user_id: targetUserId || state.availableMatches.find((item) => item.id === id)?.user_id || chatItems().find((item) => item.id === id)?.userId || id }) }).catch(() => {}); } state.activeMatchId = id; state.messagesView = 'chat'; state.chatMessages = []; renderPage(); loadMessages(); state.chatPoller = setInterval(() => { if (state.current === 'messages' && state.messagesView === 'chat') loadMessages(); }, 5000); }


async function hydrateChatMatches() {
  try { state.matches = await request('/api/matches'); const select = $('#match-id'); if (select) select.innerHTML = `<option value="">Выберите мэтч</option>${state.matches.map((match) => `<option value="${match.id}">Мэтч #${match.id}</option>`).join('')}`; } catch (error) { setNotice(error.message, 'error'); }
}

function ensureAuth() { if (!state.token) { showAuth('login'); setNotice('Сначала войдите или зарегистрируйтесь', 'error'); return false; } return true; }
async function loadMessages() { if (!ensureAuth()) return; const version = pageVersion; const id = state.activeMatchId; if (!id) return setNotice('Укажите ID мэтча', 'error'); try { const data = await request(`/api/chats/${id}/messages`); if (!isChatPage(version, 'chat') || state.activeMatchId !== id) return; state.chatMessages = data; const messages = $('#messages'); if (!messages) return; messages.innerHTML = data.length ? data.map((message) => { const person = chatItems().find((item) => item.userId === message.sender_id); const senderName = message.sender_id === state.user?.user_id ? 'Вы' : (person?.name || 'Собеседник'); return `<div class="message"><span>${esc(senderName)}</span><p>${esc(message.text)}</p><small>${new Date(message.created_at).toLocaleString('ru-RU')}</small></div>`; }).join('') : '<div class="empty-state">Сообщений пока нет.</div>'; } catch (error) { if (isChatPage(version, 'chat')) setNotice(error.message, 'error'); } }
async function sendMessage(event) { event.preventDefault(); if (!ensureAuth()) return; const version = pageVersion; const id = state.activeMatchId; const text = $('#message-text').value.trim(); if (!id || !text) return setNotice('Выберите собеседника и введите сообщение', 'error'); try { await request(`/api/chats/${id}/messages`, { method: 'POST', body: JSON.stringify({ text }) }); if (!isChatPage(version, 'chat') || state.activeMatchId !== id) return; $('#message-text').value = ''; loadMessages(); } catch (error) { if (isChatPage(version, 'chat')) setNotice(error.message, 'error'); } }
async function loadNotifications() { if (!ensureAuth()) return; const version = pageVersion; let data; try { data = await request('/api/notifications'); } catch { data = DEMO_NOTIFICATIONS; } if (!isCurrentPage(version, 'notifications')) return; const list = $('#notifications-list'); if (!list) return; list.className = 'list-panel notifications-feed'; list.innerHTML = data.length ? data.map((item) => `<article class="notification-item ${item.is_read ? '' : 'unread'}"><span class="notification-icon ${esc(item.type || 'system')}">${item.type === 'message' ? '✉' : item.type === 'match' ? '♡' : '◷'}</span><div><b>${esc(item.title)}</b><small>${esc(item.body || '')} · ${item.created_at ? new Date(item.created_at).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}</small></div></article>`).join('') : '<div class="empty-state">Новых уведомлений пока нет.</div>'; }


function finishSignIn(result) {
  state.token = result.token;
  state.user = result;
  state.displayName = '';
  state.current = 'feed';
  restoreStartedChats();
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














