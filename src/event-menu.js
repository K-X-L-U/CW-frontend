import './event-menu.css';

let menuCount = 0;

export function mountEventMenu(host, { target, signal, onInfo, onEvents, onCreateEvent, onChatAction, canRestore, hasHistory }) {
  const controller = new AbortController();
  const lifetime = controller.signal;
  const ownerDocument = host.ownerDocument;
  if (signal?.aborted) return () => {};

  const menuId = `tm-event-menu-${++menuCount}`;
  host.classList.add('tm-event-menu');
  host.innerHTML = `<button class="tm-event-menu-trigger" type="button" aria-label="Действия в диалоге" aria-haspopup="menu" aria-expanded="false" aria-controls="${menuId}">
    <span aria-hidden="true">⋯</span>
  </button>
  <div class="tm-event-menu-options" id="${menuId}" role="menu" aria-label="Действия в диалоге" hidden>
    <button type="button" role="menuitem" tabindex="-1" data-event-view="info">${target.kind === 'match' ? 'Профиль собеседника' : 'Информация о группе'}</button>
    ${target.canCreate ? '<button type="button" role="menuitem" tabindex="-1" data-event-view="create">Новое событие</button>' : ''}
    <button type="button" role="menuitem" tabindex="-1" data-event-view="schedule">События</button>
    ${hasHistory ? '<button type="button" role="menuitem" tabindex="-1" data-event-view="clear">Очистить историю</button>' : ''}
    ${onChatAction ? `<button type="button" role="menuitem" tabindex="-1" data-event-view="restore" hidden>Восстановить переписку</button>
      <button type="button" role="menuitem" tabindex="-1" data-event-view="hide">Удалить чат у меня</button>` : ''}
  </div>`;

  const trigger = host.querySelector('.tm-event-menu-trigger');
  const menu = host.querySelector('.tm-event-menu-options');
  let options;

  function show(index) {
    if (onChatAction) menu.querySelector('[data-event-view=restore]').hidden = !canRestore();
    options = [...menu.querySelectorAll('button:not([hidden])')];
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    options.at(index).focus({ preventScroll: true });
  }

  function hide(restoreFocus = false) {
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }

  trigger.addEventListener('click', () => {
    if (menu.hidden) show(0);
    else hide(true);
  }, { signal: lifetime });

  host.addEventListener('keydown', (event) => {
    const { key } = event;
    if (menu.hidden) {
      if (event.target === trigger && (key === 'ArrowDown' || key === 'ArrowUp')) {
        event.preventDefault();
        show(key === 'ArrowUp' ? -1 : 0);
      }
      return;
    }

    if (key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      hide(true);
      return;
    }

    if (key === 'Tab') {
      hide(true);
      return;
    }

    const current = options.indexOf(event.target);
    let next;
    if (key === 'Home') next = 0;
    if (key === 'End') next = options.length - 1;
    if (key === 'ArrowDown') next = (current + 1) % options.length;
    if (key === 'ArrowUp') next = current <= 0 ? options.length - 1 : current - 1;
    if (next === undefined) return;
    event.preventDefault();
    options[next].focus({ preventScroll: true });
  }, { signal: lifetime });

  menu.addEventListener('click', (event) => {
    const option = event.target.closest('[data-event-view]');
    if (!option) return;
    hide(true);
    if (option.dataset.eventView === 'info') onInfo(trigger);
    if (option.dataset.eventView === 'create' && target.canCreate) onCreateEvent(target, trigger);
    if (option.dataset.eventView === 'schedule') onEvents();
    if (['clear', 'hide', 'restore'].includes(option.dataset.eventView)) onChatAction?.(option.dataset.eventView);
  }, { signal: lifetime });

  host.addEventListener('focusout', (event) => {
    if (!host.contains(event.relatedTarget)) hide();
  }, { signal: lifetime });

  ownerDocument.addEventListener('click', (event) => {
    if (!menu.hidden && !host.contains(event.target)) hide();
  }, { capture: true, signal: lifetime });

  function cleanup() {
    if (lifetime.aborted) return;
    controller.abort();
    host.replaceChildren();
    host.classList.remove('tm-event-menu');
  }

  signal?.addEventListener('abort', cleanup, { signal: lifetime });
  return cleanup;
}
