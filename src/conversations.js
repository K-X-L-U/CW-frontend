import './conversations.css';
import { chatTarget, notificationLink, validId } from './chat-data.js';
import { dialogRows } from './chat-view.js';
import { mountThread } from './chat-thread.js';
import { mountGroupCreator } from './study-pages.js';
import { prepareDialog } from './chat-preferences.js';
import { visibleSummary } from './chat-visibility.js';
import { confirmChatAction } from './chat-actions.js';

const timestamp = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
let nextHistoryId = 0;
const notificationTypes = {
  message: ['✉', 'Сообщение'],
  match: ['♡', 'Взаимный мэтч'],
  event: ['◷', 'Событие'],
  homework: ['✎', 'Домашнее задание'],
  group: ['♧', 'Учебная группа'],
};

export function mountConversations(root, page, options) {
  const { request, user, esc, kind = 'match' } = options;
  const controller = new AbortController();
  const { signal } = controller;
  const read = (path, init) => request(path, { ...init, signal });
  const cleanup = page === 'notifications' ? mountNotifications() : mountMessages();
  return () => {
    controller.abort();
    cleanup();
  };

  function mountMessages() {
    const group = kind === 'group';
    const owner = group && user.role === 'tutor';
    const placeholder = group ? 'Выберите группу, чтобы открыть переписку.' : 'Выберите собеседника, чтобы открыть переписку.';
    const empty = group ? owner ? 'У вас пока нет групп. Нажмите «＋», чтобы создать первую.' : 'Вы пока не состоите ни в одной группе.'
      : 'Переписки появятся здесь после взаимного мэтча.';
    root.innerHTML = `<section class="tm-conversations" aria-label="Переписки">
      <div class="tm-conversations-panel tm-chat-layout">
        <div class="tm-chat-sidebar">
          <div class="tm-list-title"><h3>${group ? 'Мои группы' : 'Собеседники'}</h3>
            ${owner ? '<button type="button" class="ui-icon-button" data-new-group aria-label="Создать группу" aria-expanded="false">＋</button>' : ''}
          </div>
          ${owner ? '<div data-group-creator hidden></div>' : ''}
          <div class="tm-search" hidden>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/>
            </svg>
            <input type="search" autocomplete="off" placeholder="${group ? 'Найти группу' : 'Найти собеседника'}"
              aria-label="${group ? 'Найти группу' : 'Найти собеседника'}">
            <button type="button" aria-label="Очистить поиск" hidden>×</button>
          </div>
          <div data-match-status role="status"></div>
          <div data-match-list></div>
          <details class="tm-hidden-chats" hidden>
            <summary>Скрытые чаты</summary>
            <div></div>
          </details>
        </div>
        <div class="tm-chat-main" data-chat>
          <div class="tm-chat-placeholder">${placeholder}</div>
        </div>
      </div>
    </section>`;
    const section = root.firstElementChild;
    const sidebar = section.querySelector('.tm-chat-sidebar');
    const panel = section.querySelector('[data-chat]');
    const list = section.querySelector('[data-match-list]');
    const hiddenChats = section.querySelector('.tm-hidden-chats');
    const hiddenList = hiddenChats.querySelector('div');
    const status = section.querySelector('[data-match-status]');
    const search = section.querySelector('.tm-search');
    const input = search.querySelector('input');
    const clear = search.querySelector('button');
    const mobile = window.matchMedia('(max-width: 700px)');
    const onDialogChange = options.onDialogChange ?? options.onMatchChange;
    let desiredId = group ? options.openGroupId : options.openMatchId;
    let items;
    let active;
    let markup;
    let hiddenMarkup;
    let revision = 0;
    let loading = false;
    let queued = false;
    let timer;
    let scroll;

    function draw() {
      if (!items) return;
      const focus = list.contains(document.activeElement) && document.activeElement?.dataset;
      const focused = Number(focus?.matchId || focus?.groupChoice);
      const summaries = items.map(visibleSummary);
      const visible = summaries.filter(row => !row.chat_view?.hidden);
      const hidden = summaries.filter(row => row.chat_view?.hidden);
      hiddenChats.hidden = !hidden.length;
      const recovery = hidden.map(row => `<button type="button" class="tm-text-button" data-restore-chat="${row.id}">
        <span>${esc(row.name || row.display_name || 'Собеседник')}</span>Восстановить переписку</button>`).join('');
      if (hiddenMarkup !== recovery) {
        hiddenMarkup = recovery;
        hiddenList.innerHTML = recovery;
      }
      search.hidden = !visible.length && !input.value;
      clear.hidden = !input.value;
      const query = input.value.trim().toLocaleLowerCase('ru');
      const results = query ? visible.filter(row =>
        String(row.name || row.display_name || 'Собеседник').toLocaleLowerCase('ru').includes(query)) : visible;
      const html = results.length ? dialogRows(results, active, { ...options, kind })
        : `<p class="tm-conversations-state" role="status">${visible.length ? 'Ничего не найдено. Измените запрос.'
          : hidden.length ? 'Все чаты скрыты. Их можно восстановить ниже.' : empty}</p>`;
      if (markup === html) return;
      markup = html;
      list.innerHTML = html;
      if (validId(focused)) focusRow(focused);
    }

    function focusRow(id) {
      const row = list.querySelector(`[data-${group ? 'group-choice' : 'match-id'}="${id}"]`);
      row?.focus({ preventScroll: true });
    }

    function closeChat({ back = true, revoked = false } = {}) {
      if (!active) return;
      const { session, historyKey, target } = active;
      active = null;
      if (back && historyKey && history.state?.tmDialog === historyKey && !history.state.tmSheet) history.back();
      session.abort();
      onDialogChange?.(null);
      section.classList.remove('has-chat');
      panel.innerHTML = `<div class="tm-chat-placeholder">${placeholder}</div>`;
      if (revoked) {
        items = items.filter(({ id }) => id !== target.id);
        status.textContent = 'Доступ к переписке закрыт.';
      }
      draw();
      if (!revoked) focusRow(target.id);
      if (scroll) {
        sidebar.scrollTop = scroll.sidebar;
        window.scrollTo(0, scroll.page);
      }
    }

    function openChat(row) {
      if (active?.target.id === row.id) return;
      active?.session.abort();
      const session = new AbortController();
      const target = chatTarget(kind, row, user);
      const historyKey = mobile.matches ? `tm-chat-${++nextHistoryId}` : null;
      scroll = { sidebar: sidebar.scrollTop, page: window.scrollY };
      if (historyKey) history.pushState({ ...history.state, tmDialog: historyKey }, '');
      section.classList.add('has-chat');
      const thread = mountThread(panel, {
        ...options, row, target, signal: session.signal,
        onListChange(data) {
          if (data) {
            revision++;
            items = items.map((item) => item.id === target.id ? { ...item, ...data } : item);
            if (data.chat_view?.hidden) {
              closeChat();
              if (!hiddenChats.hidden) hiddenChats.querySelector('summary').focus();
            } else draw();
          }
          void refresh();
        },
        onRevoked: () => closeChat({ revoked: true }),
      });
      active = { ...thread, session, historyKey };
      onDialogChange?.(target.id);
      draw();
      if (mobile.matches) window.scrollTo(0, 0);
      panel.querySelector('[data-open-info]').focus({ preventScroll: true });
    }

    async function refresh(nextId) {
      if (signal.aborted) return;
      if (loading) {
        queued = true;
        if (validId(nextId)) desiredId = nextId;
        return;
      }
      clearTimeout(timer);
      if (validId(nextId)) desiredId = nextId;
      if (document.visibilityState === 'hidden') return;
      loading = true;
      const version = revision;
      if (!items) status.innerHTML = `<div class="tm-list-loading">Загружаем переписки…
        <span class="ui-skeleton"></span><span class="ui-skeleton"></span><span class="ui-skeleton"></span>
      </div>`;
      try {
        const response = await read(group ? '/api/groups' : '/api/matches');
        if (signal.aborted || version !== revision || (queued && desiredId)) return;
        if (!Array.isArray(response) || response.some((row) => !validId(row?.id))) throw new Error('Неверный список переписок.');
        const accessible = owner ? response.filter(({ tutor_id }) => tutor_id === user.user_id) : response;
        items = accessible.map(row => prepareDialog(row, options));
        status.textContent = '';
        if (active) {
          const row = items.find(({ id }) => id === active.target.id);
          if (!row || (group && row.tutor_id !== active.target.ownerId)) closeChat({ revoked: true });
          else if (visibleSummary(row).chat_view?.hidden) closeChat();
          else active.update(row);
        }
        draw();
        if (validId(desiredId)) {
          const row = items.find(({ id }) => id === desiredId);
          desiredId = null;
          if (row && visibleSummary(row).chat_view?.hidden) {
            hiddenChats.open = true;
            hiddenList.querySelector(`[data-restore-chat="${row.id}"]`)?.focus();
            onDialogChange?.(null);
          } else if (row) openChat(row);
          else {
            onDialogChange?.(null);
            status.textContent = 'Эта переписка недоступна.';
          }
        }
      } catch (error) {
        if (signal.aborted) return;
        if ([401, 403].includes(error.status)) {
          items = [];
          closeChat({ revoked: true });
          draw();
        }
        status.innerHTML = '<div class="tm-conversations-state">Не удалось обновить переписки. <button class="tm-text-button" data-retry-matches type="button">Повторить</button></div>';
      } finally {
        loading = false;
        if (!signal.aborted) {
          if (queued) {
            queued = false;
            void refresh();
          } else timer = setTimeout(() => refresh(), 4000);
        }
      }
    }

    if (owner) mountGroupCreator(sidebar, { request, signal, onCreate: refresh });
    input.addEventListener('input', draw, { signal });
    input.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.isComposing || !input.value) return;
      event.preventDefault();
      clear.click();
    }, { signal });
    clear.addEventListener('click', () => {
      input.value = '';
      draw();
      input.focus();
    }, { signal });
    section.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.hasAttribute('data-retry-matches')) void refresh();
      if (button.hasAttribute('data-close-chat')) closeChat();
      if (button.hasAttribute('data-restore-chat')) {
        const row = items?.find(item => item.id === Number(button.dataset.restoreChat));
        if (!row) return;
        const target = chatTarget(kind, row, user);
        confirmChatAction('restore', null, { ...options, target, signal }, () => {
          revision++;
          items = items.map(item => item.id === target.id ? { ...item, chat_view: null } : item);
          draw();
          focusRow(target.id);
          void refresh();
        });
        return;
      }
      const choice = Number(button.dataset.matchId || button.dataset.groupChoice);
      if (!validId(choice)) return;
      const row = items?.find(({ id }) => id === choice);
      if (row) openChat(row);
    }, { signal });
    window.addEventListener('popstate', (event) => {
      if (active?.historyKey && event.state?.tmDialog !== active.historyKey) closeChat({ back: false });
    }, { signal });
    window.addEventListener('online', () => refresh(), { signal });
    document.addEventListener('visibilitychange', () => refresh(), { signal });
    section.addEventListener('error', (event) => {
      if (event.target instanceof HTMLImageElement) event.target.remove();
    }, { capture: true, signal });
    void refresh();
    return () => {
      clearTimeout(timer);
      active?.session.abort();
    };
  }

  function mountNotifications() {
    let items;
    let notificationMarkup;
    let busy = false;
    let queuedAction;
    let timer;

    root.innerHTML = `<section class="tm-conversations" aria-label="Уведомления">
      <div class="tm-conversations-header tm-notification-header">
        <p data-notification-count></p>
        <button class="ui-button ui-button-outline" type="button" data-read-all hidden>Прочитать все</button>
      </div>
      <div class="tm-conversations-panel">
        <div class="tm-notification-status" role="status">Загружаем уведомления…</div>
        <ul class="tm-notification-list"></ul>
      </div>
    </section>`;

    const section = root.firstElementChild;
    const list = section.querySelector('ul');
    const status = section.querySelector('[role=status]');
    const count = section.querySelector('[data-notification-count]');
    const readAll = section.querySelector('[data-read-all]');

    function paint() {
      const unread = items.filter(({ is_read }) => !is_read).length;
      count.textContent = unread ? `Непрочитанных: ${unread}` : items.length ? 'Все уведомления прочитаны' : '';
      readAll.hidden = !unread;
      const focused = list.contains(document.activeElement) ? document.activeElement : null;
      const focusItem = focused?.closest('[data-notification-id]')?.dataset.notificationId;
      const focusAction = focused?.dataset.notificationAction;
      const markup = items.map((item) => {
        const [icon, label] = Object.hasOwn(notificationTypes, item.type) ? notificationTypes[item.type] : ['•', 'Обновление'];
        const link = notificationLink(item, options);
        return `<li class="tm-notification ${item.is_read ? '' : 'is-unread'}" data-notification-id="${item.id}">
          <span class="tm-notification-icon" aria-hidden="true">${icon}</span>
          <div class="tm-notification-copy">
            <div class="tm-notification-meta">${label}<time datetime="${esc(item.created_at)}">${timestamp.format(new Date(item.created_at))}</time></div>
            <h3>${esc(item.title)}</h3>
            ${item.body ? `<p>${esc(item.body)}</p>` : ''}
            <div class="tm-notification-actions">
              ${item.is_read ? '<span>Прочитано</span>' : '<button type="button" class="tm-text-button" data-notification-action="read">Отметить прочитанным</button>'}
              ${link ? `<button type="button" class="tm-text-button" data-notification-action="open">${link.label}</button>` : ''}
            </div>
          </div>
          ${item.is_read ? '' : '<span class="tm-notification-dot" role="img" aria-label="Непрочитанное уведомление"></span>'}
        </li>`;
      }).join('');
      if (notificationMarkup === markup) return;
      notificationMarkup = markup;
      list.innerHTML = markup;
      if (validId(Number(focusItem))) {
        const row = list.querySelector(`[data-notification-id="${focusItem}"]`);
        const button = row?.querySelector(`[data-notification-action="${focusAction}"]`) || row?.querySelector('button');
        if (button) button.focus({ preventScroll: true });
        else if (row) {
          row.tabIndex = -1;
          row.focus({ preventScroll: true });
        }
      }
    }

    async function refresh(mutation, after) {
      if (controller.signal.aborted) return;
      if (busy) {
        if (mutation && !queuedAction) queuedAction = () => void refresh(mutation, after);
        return;
      }
      clearTimeout(timer);
      busy = true;
      if (mutation) section.setAttribute('aria-busy', 'true');
      const buttons = mutation ? [...section.querySelectorAll('button')] : [];
      buttons.forEach((button) => { button.setAttribute('aria-disabled', 'true'); });
      if (mutation) status.textContent = 'Сохраняем изменения…';
      try {
        if (mutation) {
          await read(mutation.path, { method: mutation.method });
          if (controller.signal.aborted) return;
          for (const item of items) {
            if (!mutation.id || mutation.id === item.id) item.is_read = true;
          }
          paint();
          if (after) {
            status.textContent = '';
            after();
            return;
          }
        }
        const data = await read('/api/notifications');
        if (controller.signal.aborted) return;
        if (!Array.isArray(data) || data.some((item) => !validId(item?.id) || !Number.isFinite(Date.parse(item.created_at)))) {
          throw new Error('Неверный формат уведомлений.');
        }
        items = data;
        paint();
        status.textContent = items.length ? '' : 'Новых уведомлений пока нет.';
      } catch {
        if (!controller.signal.aborted) {
          status.textContent = mutation ? 'Не удалось обновить уведомления. Попробуйте ещё раз.' : 'Не удалось загрузить уведомления. ';
          if (!mutation) {
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.className = 'tm-text-button';
            retry.textContent = 'Повторить';
            retry.addEventListener('click', () => void refresh(), { once: true });
            status.append(retry);
          }
        }
      } finally {
        busy = false;
        section.removeAttribute('aria-busy');
        buttons.forEach((button) => { button.removeAttribute('aria-disabled'); });
        if (controller.signal.aborted) return;
        const next = queuedAction;
        queuedAction = undefined;
        if (next) next();
        else timer = setTimeout(() => void refresh(), 12000);
      }
    }

    section.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (button?.getAttribute('aria-disabled') === 'true') return;
      if (button === readAll) {
        void refresh({ path: '/api/notifications/read-all', method: 'POST' });
        return;
      }
      const action = button?.dataset.notificationAction;
      if (!action) return;
      const item = items.find(({ id }) => id === Number(button.closest('[data-notification-id]').dataset.notificationId));
      if (!item) return;
      const link = action === 'open' && notificationLink(item, options);
      const after = link ? () => {
        if (item.entity_type === 'event') {
          const trigger = list.querySelector(`[data-notification-id="${item.id}"] [data-notification-action="open"]`);
          link.open(item.entity_id, trigger);
        } else link.open(item.entity_id);
      } : undefined;
      if (item.is_read) after?.();
      else void refresh({ path: `/api/notifications/${item.id}/read`, method: 'PATCH', id: item.id }, after);
    }, { signal: controller.signal });
    void refresh();
    return () => clearTimeout(timer);
  }
}
