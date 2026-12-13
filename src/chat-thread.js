import { mountEventMenu } from './event-menu.js';
import { chatHistory, messagePath, messageRecord } from './chat-history.js';
import { messageRows, threadHeading } from './chat-view.js';
import { openChatInfo } from './study-pages.js';
import { confirmChatAction } from './chat-actions.js';
import { visibleMessages } from './chat-visibility.js';

const drafts = new WeakMap();
const pollDelay = 4_000;
const revoked = (error) => [401, 403, 404].includes(error.status);

function threadMarkup(available) {
  return `<header class="tm-chat-header">
    <button class="tm-text-button tm-chat-back" type="button" data-close-chat aria-label="К списку переписок">←</button>
    <button class="tm-chat-info" type="button" data-open-info></button>
    <div data-chat-event-menu></div>
  </header>
  <div class="tm-chat-switch" role="tablist" aria-label="Разделы диалога">
    <button type="button" role="tab" id="tm-thread-tab" aria-controls="tm-thread" aria-selected="true">Чат</button>
    <button type="button" role="tab" id="tm-timeline-tab" aria-controls="tm-timeline" aria-selected="false" tabindex="-1">События</button>
  </div>
  <div id="tm-thread" role="tabpanel" aria-labelledby="tm-thread-tab">
    ${available ? `<div class="tm-chat-history" tabindex="0" role="region" aria-label="История сообщений">
      <div class="tm-chat-tools">
        <button type="button" class="tm-text-button" data-older hidden>Загрузить предыдущие</button>
        <button type="button" class="tm-text-button" data-retry-chat hidden>Повторить</button>
        <div data-chat-status role="status">Загружаем сообщения…</div>
      </div>
      <ol class="tm-chat-messages"></ol>
    </div>
    <form class="tm-chat-composer">
      <button type="button" class="tm-jump" aria-live="polite" hidden>К последним сообщениям ↓</button>
      <label for="tm-chat-input">Сообщение</label>
      <div class="tm-chat-fields"><textarea id="tm-chat-input" rows="1" placeholder="Напишите сообщение"></textarea>
      <button type="submit" class="ui-button ui-button-primary" aria-keyshortcuts="Control+Enter" title="Отправить (Ctrl + Enter)">Отправить</button></div>
      <div data-send-status role="status"></div>
    </form>` : `<p class="tm-chat-placeholder" role="status">Групповая переписка появится после обновления сервера. Уже сейчас можно открыть события и информацию о группе.</p>`}
  </div>
  <div id="tm-timeline" role="tabpanel" aria-labelledby="tm-timeline-tab" hidden></div>`;
}

export function mountThread(panel, options) {
  const { row, target, signal, user, onCreateEvent, onOpenEvent, onListChange, onRevoked } = options;
  const available = target.kind === 'match' || (Array.isArray(user.capabilities) && user.capabilities.includes('group_chat'));
  panel.innerHTML = threadMarkup(available);
  const info = panel.querySelector('[data-open-info]');
  const thread = panel.querySelector('#tm-thread');
  const timeline = panel.querySelector('#tm-timeline');
  const tabs = [...panel.querySelectorAll('[role=tab]')];
  let timelineSession;
  let heading;
  let reading = false;
  const active = { target, reading: () => reading && !thread.hidden, update };
  const chat = available ? connectThread(panel, options, () => { reading = true; }) : null;

  function update(data) {
    const previous = row.chat_view?.through_id;
    Object.assign(row, data);
    if (previous !== row.chat_view?.through_id) chat?.repaint();
    target.name = (target.kind === 'group' ? row.name : row.display_name) || target.name;
    const markup = threadHeading(row, options);
    if (heading !== markup) {
      heading = markup;
      info.innerHTML = markup;
    }
  }

  function showInfo(trigger) {
    openChatInfo({ ...options, trigger, onRevoked, onUpdate(data) {
      update(data);
      onListChange(data);
    } });
  }

  function select(index) {
    tabs[index].focus({ preventScroll: true });
    if (thread.hidden === Boolean(index)) return;
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
    });
    thread.hidden = index === 1;
    timeline.hidden = !thread.hidden;
    if (thread.hidden) {
      chat?.pause();
      timelineSession = new AbortController();
      options.mountTimeline(timeline, { target, signal: timelineSession.signal });
    } else {
      timelineSession.abort();
      timeline.replaceChildren();
      chat?.refresh();
    }
  }

  update(row);
  const viewport = window.visualViewport;
  if (viewport) {
    const adapt = () => panel.style.setProperty('--tm-keyboard-height', `${viewport.height}px`);
    adapt();
    viewport.addEventListener('resize', adapt, { signal });
  }
  info.addEventListener('click', () => showInfo(info), { signal });
  mountEventMenu(panel.querySelector('[data-chat-event-menu]'), {
    target, signal, onInfo: showInfo, onEvents: () => select(1),
    canRestore: () => Boolean(row.chat_view),
    hasHistory: Boolean(chat),
    onChatAction(action) {
      const tail = chat ? chat.tail() : row.last_message_id ? { id: row.last_message_id, created_at: row.last_message_at } : null;
      confirmChatAction(action, tail, options, view => {
        update({ chat_view: view });
        onListChange({ chat_view: view });
      });
    },
    onCreateEvent: (context, trigger) => onCreateEvent(context, trigger, signal),
  });
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(index), { signal });
    tab.addEventListener('keydown', (event) => {
      const next = { ArrowLeft: 1 - index, ArrowRight: 1 - index, Home: 0, End: 1 }[event.key];
      if (!Number.isInteger(next)) return;
      event.preventDefault();
      select(next);
    }, { signal });
  });
  panel.addEventListener('click', (event) => {
    const button = event.target.closest('[data-chat-event]');
    if (button) onOpenEvent(Number(button.dataset.chatEvent), button, target, signal);
  }, { signal });
  signal.addEventListener('abort', () => timelineSession?.abort(), { once: true });
  return active;
}

function connectThread(panel, options, onRead) {
  const { signal, request, user, target, onListChange, onRevoked } = options;
  const path = messagePath(target);
  const thread = panel.querySelector('#tm-thread');
  const history = panel.querySelector('.tm-chat-history');
  const list = panel.querySelector('.tm-chat-messages');
  const status = panel.querySelector('[data-chat-status]');
  const older = panel.querySelector('[data-older]');
  const retry = panel.querySelector('[data-retry-chat]');
  const jump = panel.querySelector('.tm-jump');
  let newCount = 0;
  if (!drafts.has(user)) drafts.set(user, new Map());
  const accountDrafts = drafts.get(user);
  let page;
  let timer;
  let loading = false;
  let retryOlder = false;
  let queued = false;
  let markedThrough;
  const visible = () => !signal.aborted && !thread.hidden && document.visibilityState !== 'hidden';
  const pause = () => clearTimeout(timer);
  const revoke = () => {
    accountDrafts.delete(path);
    onRevoked();
  };

  function updateJump() {
    if (thread.hidden) return;
    const nearEnd = history.scrollHeight - history.scrollTop - history.clientHeight < 60;
    if (nearEnd) newCount = 0;
    jump.hidden = nearEnd;
    const label = newCount ? `Новые сообщения · ${newCount} ↓` : 'К последним сообщениям ↓';
    if (jump.textContent !== label) jump.textContent = label;
  }

  history.addEventListener('scroll', updateJump, { passive: true, signal });
  jump.addEventListener('click', () => {
    history.focus({ preventScroll: true });
    history.scrollTo({ top: history.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, { signal });
  const observer = new ResizeObserver(updateJump);
  observer.observe(history);
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });

  function draw(rows, mode, scroll = history.scrollHeight - history.scrollTop) {
    const follow = mode === 'end' || scroll - history.clientHeight < 60;
    const last = mode === 'reset' ? null : page?.rows.at(-1);
    const boundary = last ? rows.findLastIndex(row => row.id === last.id) : -1;
    // Older pages and initial loads are history. Only count visible messages after the previous tail.
    const additions = page && mode !== 'older' && mode !== 'reset' && (!last || boundary >= 0)
      ? rows.slice(boundary + 1).filter(row => !row.system || row.event) : [];
    if (!follow) newCount += additions.filter(row => row.sender_id !== target.actorId).length;
    const eventId = list.contains(document.activeElement) && document.activeElement?.dataset.chatEvent;
    const fresh = new Set(follow ? additions.slice(-6).map(row => row.id) : []);
    list.innerHTML = messageRows(rows, { ...options, fresh });
    if (fresh.size && matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      for (const item of list.querySelectorAll('.tm-new-message')) {
        item.lastElementChild.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
          { duration: 180, easing: 'ease-out' });
      }
    }
    if (mode === 'older') history.scrollTop = history.scrollHeight - scroll;
    else if (follow) history.scrollTop = history.scrollHeight;
    if (eventId) list.querySelector(`[data-chat-event="${eventId}"]`)?.focus({ preventScroll: true });
    updateJump();
  }

  function paint(current, mode, distance) {
    const view = options.row.chat_view;
    const rows = visibleMessages(current.rows, view);
    older.hidden = !current.hasOlder || rows.length < current.rows.length;
    if (current.rows !== page?.rows || mode === 'reset') {
      status.textContent = '';
      draw(rows, mode, distance);
    }
    const note = list.childElementCount ? '' : view ? 'История скрыта у вас. Новые сообщения появятся здесь.'
      : 'Здесь пока нет сообщений. Напишите первым.';
    if (status.textContent !== note) status.textContent = note;
    return rows;
  }

  async function refresh(loadOlder = false) {
    if (!visible()) return;
    if (loading) {
      queued = true;
      return;
    }
    pause();
    loading = true;
    older.disabled = true;
    retry.disabled = true;
    if (loadOlder) older.textContent = 'Загружаем…';
    try {
      const current = await chatHistory(request, target, page, loadOlder, signal);
      if (!visible()) return;
      // The final older page removes its own button. Include its height in the saved distance.
      const distance = loadOlder ? history.scrollHeight - history.scrollTop : undefined;
      retry.hidden = true;
      const rows = paint(current, loadOlder ? 'older' : !page ? 'end' : null, distance);
      page = current;
      const latest = rows.findLast((row) => row.sender_id !== target.actorId && (!row.system || row.event));
      if (document.querySelector('dialog[open]')) return;
      if (latest && markedThrough !== latest.id) {
        const body = target.kind === 'group' ? JSON.stringify({ through_id: latest.id }) : undefined;
        await request(`${path}/read`, { method: 'PATCH', body, signal });
        if (!visible()) return;
        markedThrough = latest.id;
      }
      onRead();
    } catch (error) {
      if (signal.aborted) return;
      if (revoked(error)) {
        revoke();
        return;
      }
      retryOlder = loadOlder;
      status.textContent = loadOlder ? 'Не удалось загрузить предыдущие сообщения.' : 'Не удалось обновить переписку.';
      retry.hidden = false;
    } finally {
      loading = false;
      if (loadOlder) older.textContent = 'Загрузить предыдущие';
      if (visible()) {
        older.disabled = false;
        retry.disabled = false;
        if (queued) {
          queued = false;
          void refresh();
        } else timer = setTimeout(() => refresh(), pollDelay);
      }
    }
  }

  bindComposer(panel, { ...options, accountDrafts, path, revoke, onSent(message) {
    if (page && !loading && visible() && !page.rows.some(({ id }) => id === message.id)) {
      const rows = [...page.rows, message];
      paint({ ...page, rows }, 'end');
      page = { ...page, rows };
    }
    void refresh();
    onListChange();
  } });

  retry.addEventListener('click', () => refresh(retryOlder), { signal });
  older.addEventListener('click', () => refresh(true), { signal });
  signal.addEventListener('abort', pause, { once: true });
  document.addEventListener('visibilitychange', () => visible() ? refresh() : pause(), { signal });
  window.addEventListener('online', () => refresh(), { signal });
  void refresh();
  return {
    pause, refresh,
    tail: () => page && (page.rows.at(-1) ?? null),
    repaint: () => {
      newCount = 0;
      if (page) paint(page, 'reset');
    },
  };
}

function bindComposer(panel, { accountDrafts, path, request, target, signal, revoke, onSent }) {
  const form = panel.querySelector('.tm-chat-composer');
  const input = form.querySelector('textarea');
  const history = panel.querySelector('.tm-chat-history');
  const submit = form.querySelector('[type=submit]');
  const status = form.querySelector('[data-send-status]');
  const group = target.kind === 'group';
  let pending = false;
  input.value = accountDrafts.get(path)?.text || '';

  function sync() {
    const text = input.value.trim();
    const invalid = Array.from(text).length > 4000 ? 'Сообщение должно содержать до 4000 символов.'
      : text.includes('\0') ? 'Удалите нулевой символ из сообщения.' : '';
    input.setCustomValidity(invalid);
    if (invalid) status.textContent = invalid;
    input.readOnly = pending;
    submit.setAttribute('aria-busy', String(pending));
    submit.disabled = pending || !text || Boolean(invalid);
    submit.textContent = pending ? 'Отправляем…' : 'Отправить';
    const pinned = history.scrollHeight - history.scrollTop - history.clientHeight < 60;
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight + input.offsetHeight - input.clientHeight}px`;
    if (pinned) history.scrollTop = history.scrollHeight;
  }

  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || !event.ctrlKey || event.isComposing || event.shiftKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    if (!pending && !event.repeat && !submit.disabled) form.requestSubmit(submit);
  }, { signal });
  input.addEventListener('input', () => {
    if (input.value) accountDrafts.set(path, { text: input.value });
    else accountDrafts.delete(path);
    status.textContent = '';
    sync();
  }, { signal });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    sync();
    if (submit.disabled) return;
    pending = true;
    status.textContent = '';
    sync();
    try {
      const draft = accountDrafts.get(path) || { text: input.value };
      const payload = { text: draft.text.trim() };
      if (group) {
        draft.id ??= crypto.randomUUID();
        accountDrafts.set(path, draft);
        payload.request_id = draft.id;
      }
      const result = await request(`${path}/messages`, { method: 'POST', body: JSON.stringify(payload), signal });
      if (signal.aborted) return;
      const message = messageRecord(result, target.kind);
      accountDrafts.delete(path);
      input.value = '';
      onSent(message);
    } catch (error) {
      if (signal.aborted) return;
      if (revoked(error)) revoke();
      else status.textContent = 'Не удалось подтвердить отправку. Черновик сохранён.';
    } finally {
      pending = false;
      if (!signal.aborted) sync();
    }
  }, { signal });
  sync();
}
