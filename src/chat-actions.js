import { saveChatView, supports } from './chat-preferences.js';
import { viewFor } from './chat-visibility.js';
import './chat-actions.css';

const actions = {
  clear: ['Очистить историю', 'Предыдущие сообщения исчезнут у вас. Чат останется в списке.'],
  hide: ['Удалить чат у меня', 'Чат исчезнет из списка до нового сообщения. Прежняя история будет скрыта.'],
  restore: ['Восстановить переписку', 'Чат и предыдущие сообщения снова будут видны в списке и в переписке.'],
};

export function confirmChatAction(action, tail, options, onSaved) {
  const { target, signal, esc, user } = options;
  const [title, detail] = actions[action];
  const summary = { last_message_at: options.row?.last_message_at, unread_count: options.row?.unread_count };
  const sync = supports(user, 'chat_visibility');
  const membership = target.kind === 'group' ? 'Вы останетесь в группе.' : 'Взаимный мэтч сохранится.';
  const dialog = document.createElement('dialog');
  dialog.className = 'tm-action-dialog';
  dialog.setAttribute('aria-labelledby', 'tm-action-title');
  dialog.setAttribute('aria-describedby', 'tm-action-detail');
  dialog.innerHTML = `<h2 id="tm-action-title">${title}?</h2>
    <strong>${esc(target.name)}</strong>
    <div id="tm-action-detail"><p>${detail}${action === 'hide' ? ' ' + membership : ''}${action === 'restore' ? '' : ' У остальных участников ничего не изменится.'}</p>
    <p>${sync ? 'На всех устройствах вашего аккаунта.' : 'Только в этом браузере. На сервере переписка сохранится.'}
    ${action === 'hide' ? 'Вернуть историю можно в разделе «Скрытые чаты» или в меню открытого чата.' : action === 'clear' ? 'Восстановить историю можно в меню чата.' : ''}</p></div>
    <p role="alert"></p>
    <div><button type="button" class="ui-button ui-button-outline" autofocus data-cancel-action>Отмена</button>
    <button type="button" class="ui-button ui-button-primary" data-confirm-action>${title}</button></div>`;
  const confirm = dialog.querySelector('[data-confirm-action]');
  const cancel = dialog.querySelector('[data-cancel-action]');
  const error = dialog.querySelector('[role=alert]');
  const close = () => {
    signal.removeEventListener('abort', close);
    dialog.close();
    dialog.remove();
  };
  signal.addEventListener('abort', close, { once: true });
  dialog.oncancel = event => {
    event.preventDefault();
    if (!confirm.disabled) close();
  };
  cancel.onclick = close;
  confirm.onclick = async () => {
    if (confirm.disabled) return;
    confirm.disabled = cancel.disabled = true;
    error.textContent = '';
    try {
      const view = await saveChatView(options, viewFor(action, tail, summary));
      if (signal.aborted) return;
      close();
      onSaved(view);
    } catch (failure) {
      if (signal.aborted) return;
      error.textContent = tail === undefined && action !== 'restore'
        ? 'Закройте окно и повторите действие после загрузки истории.' : failure.message;
      confirm.disabled = cancel.disabled = false;
    }
  };
  document.body.append(dialog);
  dialog.showModal();
}
