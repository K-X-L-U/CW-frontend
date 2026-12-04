import './conversations.css';
import { mountEventMenu } from './event-menu.js';

const PAGE_SIZE = 50;
const MAX_OFFSET = 10_000;
const POLL_DELAY = 4000;
const drafts = new Map();
const pendingSends = new Map();
const timestamp = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
const shortTime = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
const dayLabel = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long' });
const roles = { student: 'Ученик', tutor: 'Преподаватель' };
const notificationTypes = {
  message: ['✉', 'Сообщение'],
  match: ['♡', 'Взаимный мэтч'],
  event: ['◷', 'Занятие'],
  group: ['♧', 'Учебная группа'],
};

const order = (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id - b.id;
const validId = (id) => Number.isSafeInteger(Number(id)) && Number(id) > 0;
const initials = (name) => [...name.trim().split(/\s+/).slice(0, 2).map((part) => [...part][0])].join('').toLocaleUpperCase('ru-RU') || '•';

export function mountConversations(root, page, { request, user, esc, openMatchId, onOpenMatch, onMatchChange, avatarUrl }) {
  const accountId = user?.user_id ?? user?.id;
  const controller = new AbortController();
  const read = (path, options) => request(path, { ...options, signal: controller.signal });

  const cleanup = page === 'notifications' ? mountNotifications() : mountMessages();
  return () => {
    controller.abort();
    cleanup();
  };

  function avatar(match) {
    const name = match.display_name || 'Собеседник';
    const candidate = avatarUrl?.(match.avatar_url);
    const image = /^(https?:\/\/|\/(?!\/))/i.test(candidate || '')
      ? `<img src="${esc(candidate)}" alt="" loading="lazy">`
      : '';
    return `<span class="tm-dialog-avatar" aria-hidden="true">${esc(initials(name))}${image}</span>`;
  }

  function mountMessages() {
    let matches;
    let active;
    let timer;
    let busy = false;
    let matchMarkup;

    const alive = () => !controller.signal.aborted;
    const chatIsActive = (chat) => alive() && active === chat;
    const schedule = (callback) => {
      clearTimeout(timer);
      timer = setTimeout(callback, POLL_DELAY);
    };

    root.innerHTML = `<section class="tm-conversations" aria-label="Переписки">
      <div class="tm-conversations-panel tm-chat-layout">
        <div class="tm-chat-sidebar">
          <h3>Собеседники</h3>
          <div data-match-status role="status"></div>
          <div data-match-list></div>
        </div>
        <div class="tm-chat-main" data-chat>
          <div class="tm-chat-placeholder">Выберите собеседника, чтобы открыть переписку.</div>
        </div>
      </div>
    </section>`;

    const section = root.firstElementChild;
    const panel = section.querySelector('[data-chat]');
    const matchList = section.querySelector('[data-match-list]');
    const matchStatus = section.querySelector('[data-match-status]');

    function drawMatches() {
      if (!matches) return;
      const focused = document.activeElement?.dataset.matchId;
      const markup = matches.map((match) => {
        const name = match.display_name || 'Собеседник';
        const selected = active?.id === match.id;
        const preview = match.last_message || roles[match.role] || 'Можно начать переписку';
        const unread = selected ? 0 : match.unread_count;
        return `<button class="tm-match" type="button" data-match-id="${match.id}" ${selected ? 'aria-current="true"' : ''}>
          ${avatar(match)}
          <span class="tm-match-copy"><strong>${esc(name)}</strong><small>${esc(preview)}</small></span>
          <span class="tm-match-meta">
            ${match.last_message_at ? `<time datetime="${esc(match.last_message_at)}" title="${timestamp.format(new Date(match.last_message_at))}">${shortTime.format(new Date(match.last_message_at))}</time>` : ''}
            ${unread ? `<span class="tm-unread" aria-label="Непрочитанных сообщений: ${unread}">${Math.min(unread, 99)}${unread > 99 ? '+' : ''}</span>` : ''}
          </span>
        </button>`;
      }).join('');
      if (matchMarkup === markup) return;
      matchMarkup = markup;
      matchList.innerHTML = markup || '<p class="tm-conversations-state">Переписки появятся здесь после взаимного мэтча.</p>';
      if (validId(focused)) matchList.querySelector(`[data-match-id="${focused}"]`)?.focus({ preventScroll: true });
    }

    async function refreshMatches() {
      if (busy || !alive()) return;
      busy = true;
      if (!matches) matchStatus.textContent = 'Загружаем переписки…';
      try {
        const response = await read('/api/matches');
        if (!alive()) return;
        matches = response;
        matchStatus.textContent = '';
        if (validId(openMatchId)) {
          const match = matches.find(({ id }) => id === Number(openMatchId));
          openMatchId = undefined;
          if (match) openChat(match, false);
          else {
            onMatchChange?.(null);
            matchStatus.textContent = 'Эта переписка недоступна.';
          }
        }
        drawMatches();
      } catch {
        if (alive()) matchStatus.innerHTML = '<div class="tm-conversations-state">Не удалось обновить переписки. <button class="tm-text-button" data-retry-matches type="button">Повторить</button></div>';
      } finally {
        busy = false;
        if (alive() && !active) schedule(refreshMatches);
      }
    }

    function closeChat() {
      const previous = active;
      clearTimeout(timer);
      previous.controller.abort();
      active = undefined;
      onMatchChange?.(null);
      section.classList.remove('has-chat');
      panel.innerHTML = '<div class="tm-chat-placeholder">Выберите собеседника, чтобы открыть переписку.</div>';
      drawMatches();
      matchList.querySelector(`[data-match-id="${previous.id}"]`)?.focus({ preventScroll: true });
      void refreshMatches();
    }

    function openChat(match, moveFocus = true) {
      if (active?.id === match.id) return;
      clearTimeout(timer);
      active?.controller.abort();
      const chat = {
        id: match.id,
        name: match.display_name || 'Собеседник',
        controller: new AbortController(),
        draftKey: JSON.stringify([accountId, match.id]),
        messages: new Map(),
        loaded: false,
        hasOlder: false,
        loading: false,
        markedThrough: undefined,
        syncedThrough: undefined,
      };
      active = chat;
      onMatchChange?.(chat.id);
      section.classList.add('has-chat');
      panel.innerHTML = `<header class="tm-chat-header">
        <button class="tm-text-button tm-chat-back" type="button" data-close-chat aria-label="К списку переписок">← <span>Назад</span></button>
        ${avatar(match)}
        <div class="tm-chat-person"><h3 tabindex="-1">${esc(chat.name)}</h3><span>${esc(roles[match.role] || 'Собеседник')}</span></div>
        <div data-chat-event-menu></div>
      </header>
      <div class="tm-chat-history" tabindex="0" role="region" aria-label="История сообщений">
        <div class="tm-chat-tools">
          <button type="button" class="tm-text-button" data-older hidden>Загрузить предыдущие</button>
          <button type="button" class="tm-text-button" data-retry-chat hidden>Повторить</button>
          <div data-chat-status role="status">Загружаем сообщения…</div>
        </div>
        <ol class="tm-chat-messages"></ol>
      </div>
      <form class="tm-chat-composer">
        <label for="tm-chat-input">Сообщение</label>
        <div class="tm-chat-fields"><textarea id="tm-chat-input" rows="2" placeholder="Напишите сообщение"></textarea>
        <button type="submit" class="ui-button ui-button-primary">Отправить</button></div>
        <div data-send-status role="status"></div>
      </form>`;

      const { signal } = chat.controller;
      mountEventMenu(panel.querySelector('[data-chat-event-menu]'), {
        request,
        esc,
        target: { kind: 'match', id: chat.id, name: chat.name, actorId: accountId, canCreate: validId(accountId) },
        signal,
      });

      chat.history = panel.querySelector('.tm-chat-history');
      chat.list = panel.querySelector('.tm-chat-messages');
      chat.status = panel.querySelector('[data-chat-status]');
      chat.older = panel.querySelector('[data-older]');
      chat.retry = panel.querySelector('[data-retry-chat]');
      chat.form = panel.querySelector('form');
      chat.input = chat.form.querySelector('textarea');
      chat.submit = chat.form.querySelector('[type=submit]');
      chat.sendStatus = chat.form.querySelector('[data-send-status]');
      chat.input.value = drafts.get(chat.draftKey) || '';
      chat.input.addEventListener('input', () => {
        if (chat.input.value) drafts.set(chat.draftKey, chat.input.value);
        else drafts.delete(chat.draftKey);
        chat.sendStatus.textContent = '';
        syncComposer(chat);
      }, { signal });
      chat.form.addEventListener('submit', (event) => {
        event.preventDefault();
        void send(chat);
      }, { signal });
      const pending = pendingSends.get(chat.draftKey);
      if (pending) {
        pending.then(() => {
          if (!chatIsActive(chat)) return;
          chat.input.value = drafts.get(chat.draftKey) || '';
          syncComposer(chat);
          void refreshChat(chat);
        }, () => {
          if (!chatIsActive(chat)) return;
          syncComposer(chat);
          chat.sendStatus.textContent = 'Не удалось отправить сообщение. Черновик сохранён.';
        });
      }
      syncComposer(chat);
      drawMatches();
      if (moveFocus) panel.querySelector('h3').focus({ preventScroll: true });
      void refreshChat(chat);
    }

    const pageOf = (chat, offset = 0) => request(`/api/chats/${chat.id}/messages?limit=${PAGE_SIZE}&offset=${offset}`, { signal: chat.controller.signal });

    function syncComposer(chat) {
      const sending = pendingSends.has(chat.draftKey);
      chat.submit.disabled = sending || !chat.input.value.trim() || Array.from(chat.input.value.trim()).length > 4000 || chat.input.value.includes('\0');
      chat.input.readOnly = sending;
      chat.submit.textContent = sending ? 'Отправляем…' : 'Отправить';
      chat.input.setCustomValidity(chat.input.value.includes('\0') ? 'Удалите нулевой символ из сообщения.' : '');
      if (Array.from(chat.input.value.trim()).length > 4000) chat.sendStatus.textContent = 'Сообщение должно содержать до 4000 символов.';
    }

    function renderHistory(chat, scroll) {
      let previousDay;
      chat.list.innerHTML = [...chat.messages.values()].sort(order).map((message) => {
        const date = new Date(message.created_at);
        const day = dayLabel.format(date);
        const divider = day === previousDay ? '' : `<div class="tm-chat-date">${day}</div>`;
        previousDay = day;
        const mine = message.sender_id === accountId;
        return `<li>${divider}<div class="tm-chat-bubble ${mine ? 'is-mine' : ''}">
          <div class="tm-chat-byline"><strong>${esc(mine ? 'Вы' : chat.name)}</strong>
          <time datetime="${esc(message.created_at)}" title="${timestamp.format(date)}">${shortTime.format(date)}</time></div>
          <p>${esc(message.text)}</p>
        </div></li>`;
      }).join('');
      if (scroll === 'end') chat.history.scrollTop = chat.history.scrollHeight;
      if (typeof scroll === 'number') chat.history.scrollTop = chat.history.scrollHeight - scroll;
    }

    async function refreshChat(chat, older = false) {
      if (!chatIsActive(chat) || chat.loading) return;
      clearTimeout(timer);
      chat.loading = true;
      chat.older.disabled = true;
      chat.retry.disabled = true;
      if (older) chat.status.textContent = 'Загружаем предыдущие сообщения…';

      try {
        let offset = 0;
        let batch = await pageOf(chat);
        const newest = batch.at(-1)?.id;
        const incoming = [...batch];
        // New arrivals can shift offset pages forward. Bridge the freshly
        // fetched page to the last observed head before merging it.
        const needsBridge = () => chat.syncedThrough && !batch.some(({ id }) => id === chat.syncedThrough);
        while (chatIsActive(chat) && offset < MAX_OFFSET && batch.length === PAGE_SIZE && needsBridge()) {
          offset += PAGE_SIZE;
          batch = await pageOf(chat, offset);
          incoming.push(...batch);
        }
        if (!chatIsActive(chat)) return;
        const scroll = chat.history.scrollHeight - chat.history.scrollTop;
        const atEnd = scroll - chat.history.clientHeight < 60;
        const resetRange = offset === MAX_OFFSET && needsBridge();
        const nextMessages = resetRange ? new Map() : new Map(chat.messages);
        for (const message of incoming) nextMessages.set(message.id, message);
        let hasOlder = !resetRange && batch.length === PAGE_SIZE && (!chat.loaded || chat.hasOlder);
        if (older && hasOlder) {
          const oldest = [...nextMessages.values()].sort(order)[0];
          const olderOffset = Math.min(nextMessages.size - 1, MAX_OFFSET);
          const previous = await pageOf(chat, olderOffset);
          if (!chatIsActive(chat)) return;
          const boundary = previous.findIndex(({ id }) => id === oldest.id);
          // Keep the loaded range contiguous if new arrivals shifted this page.
          if (boundary < 0) throw new Error('Граница истории изменилась');
          for (const message of previous.slice(0, boundary)) nextMessages.set(message.id, message);
          hasOlder = olderOffset < MAX_OFFSET && previous.length === PAGE_SIZE;
        }
        hasOlder = hasOlder && nextMessages.size < MAX_OFFSET + PAGE_SIZE;
        const changed = resetRange || nextMessages.size !== chat.messages.size;
        chat.messages = nextMessages;
        chat.hasOlder = hasOlder;
        chat.syncedThrough = newest;
        if (changed) renderHistory(chat, older && !resetRange ? scroll : !chat.loaded || atEnd || resetRange ? 'end' : undefined);
        chat.loaded = true;
        chat.older.hidden = !chat.hasOlder;
        chat.retry.hidden = true;
        chat.status.textContent = chat.messages.size ? '' : 'Здесь пока нет сообщений. Напишите первым.';
        const latestOther = [...incoming].sort(order).findLast((message) => message.sender_id !== accountId);
        if (latestOther && chat.markedThrough !== latestOther.id && document.visibilityState !== 'hidden') {
          await request(`/api/chats/${chat.id}/read`, { method: 'PATCH', signal: chat.controller.signal });
          if (chatIsActive(chat)) chat.markedThrough = latestOther.id;
        }
      } catch {
        if (!chatIsActive(chat)) return;
        chat.retryOlder = older;
        chat.status.textContent = older ? 'Не удалось загрузить предыдущие сообщения.' : 'Не удалось обновить переписку.';
        chat.retry.hidden = false;
      } finally {
        chat.loading = false;
        if (chatIsActive(chat)) {
          chat.older.disabled = false;
          chat.retry.disabled = false;
          if (chat.refreshAfterSend) {
            chat.refreshAfterSend = false;
            void refreshChat(chat);
          } else schedule(poll);
        }
      }

      function poll() {
        if (document.visibilityState === 'hidden') {
          schedule(poll);
          return;
        }
        void refreshChat(chat);
        void refreshMatches();
      }
    }

    async function send(chat) {
      syncComposer(chat);
      if (chat.submit.disabled) return;
      const rawDraft = chat.input.value;
      const write = request(`/api/chats/${chat.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ text: rawDraft.trim() }),
      }).then((message) => {
        if (drafts.get(chat.draftKey) === rawDraft) drafts.delete(chat.draftKey);
        return message;
      }).finally(() => pendingSends.delete(chat.draftKey));
      pendingSends.set(chat.draftKey, write);
      syncComposer(chat);
      chat.sendStatus.textContent = '';

      try {
        const message = await write;
        if (!chatIsActive(chat)) return;
        chat.input.value = drafts.get(chat.draftKey) || '';
        // Let the first read establish the history range before appending.
        if (chat.loading) chat.refreshAfterSend = true;
        else {
          if (chat.loaded) {
            chat.messages.set(message.id, message);
            renderHistory(chat, 'end');
          }
          void refreshChat(chat);
        }
        void refreshMatches();
      } catch {
        if (chatIsActive(chat)) chat.sendStatus.textContent = 'Не удалось отправить сообщение. Черновик сохранён.';
      } finally {
        if (chatIsActive(chat)) syncComposer(chat);
      }
    }

    function click(event) {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.hasAttribute('data-retry-matches')) void refreshMatches();
      if (button.hasAttribute('data-close-chat') && active) closeChat();
      if (button.hasAttribute('data-older') && active) void refreshChat(active, true);
      if (button.hasAttribute('data-retry-chat') && active) void refreshChat(active, active.retryOlder);
      if (button.dataset.matchId) {
        const match = matches?.find(({ id }) => id === Number(button.dataset.matchId));
        if (match) openChat(match);
      }
    }

    function visibility() {
      if (document.visibilityState !== 'visible') return;
      if (active) void refreshChat(active);
      void refreshMatches();
    }

    section.addEventListener('click', click, { signal: controller.signal });
    document.addEventListener('visibilitychange', visibility, { signal: controller.signal });
    section.addEventListener('error', (event) => {
      if (event.target instanceof HTMLImageElement) event.target.remove();
    }, { capture: true, signal: controller.signal });
    void refreshMatches();
    return () => {
      clearTimeout(timer);
      active?.controller.abort();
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
        const [icon, label] = notificationTypes[item.type] || ['•', 'Обновление'];
        const link = onOpenMatch && item.entity_type === 'match' && validId(item.entity_id);
        return `<li class="tm-notification ${item.is_read ? '' : 'is-unread'}" data-notification-id="${item.id}">
          <span class="tm-notification-icon" aria-hidden="true">${icon}</span>
          <div class="tm-notification-copy">
            <div class="tm-notification-meta">${label}<time datetime="${esc(item.created_at)}">${timestamp.format(new Date(item.created_at))}</time></div>
            <h3>${esc(item.title)}</h3>
            ${item.body ? `<p>${esc(item.body)}</p>` : ''}
            <div class="tm-notification-actions">
              ${item.is_read ? '<span>Прочитано</span>' : '<button type="button" class="tm-text-button" data-notification-action="read">Отметить прочитанным</button>'}
              ${link ? '<button type="button" class="tm-text-button" data-notification-action="open">Открыть переписку</button>' : ''}
            </div>
          </div>
          ${item.is_read ? '' : '<span class="tm-notification-dot" role="img" aria-label="Непрочитанное уведомление"></span>'}
        </li>`;
      }).join('');
      if (notificationMarkup === markup) return;
      notificationMarkup = markup;
      list.innerHTML = markup;
      if (validId(focusItem)) {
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
            after();
            return;
          }
        }
        const data = await read('/api/notifications');
        if (controller.signal.aborted) return;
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
      const after = action === 'open' ? () => onOpenMatch(item.entity_id) : undefined;
      if (item.is_read) after?.();
      else void refresh({ path: `/api/notifications/${item.id}/read`, method: 'PATCH', id: item.id }, after);
    }, { signal: controller.signal });
    void refresh();
    return () => clearTimeout(timer);
  }
}
