import { icon } from './interface.js';

const copy = {
  login: ['Войти в Tutor Match', 'Продолжите общение и занятия.', 'Войти'],
  register: ['Создать аккаунт', 'Выберите, кого вы хотите найти.', 'Создать аккаунт'],
  recover: ['Восстановить пароль', 'Укажите почту аккаунта, чтобы запросить код восстановления.', 'Запросить код'],
  reset: ['Установить новый пароль', 'Введите код восстановления и придумайте новый пароль.', 'Сохранить пароль'],
  change: ['Изменить пароль', 'После смены пароля войдите снова с новым паролем.', 'Изменить пароль'],
  delete: ['Удалить аккаунт?', 'Анкета, мэтчи, сообщения и созданные группы будут удалены без возможности восстановления.', 'Удалить аккаунт'],
};

function roleFields() {
  return `<fieldset class="access-roles"><legend>Кого вы ищете?</legend>
    <label><input type="radio" name="role" value="student" checked><span><b>Ищу преподавателя</b><small>В роли ученика</small></span></label>
    <label><input type="radio" name="role" value="tutor"><span><b>Ищу учеников</b><small>В роли преподавателя</small></span></label>
  </fieldset>`;
}

function fields(mode) {
  const email = `<label for="access-email">Электронная почта</label>
    <input id="access-email" name="email" type="email" autocomplete="email" maxlength="254" spellcheck="false" required autofocus>`;
  const password = (isNew, id = 'access-password') => `<label for="${id}">${isNew ? 'Придумайте пароль' : 'Пароль'}</label>
    <input id="${id}" name="${mode === 'reset' || mode === 'change' ? 'new_password' : 'password'}" type="password"
      autocomplete="${isNew ? 'new-password' : 'current-password'}" ${isNew ? 'minlength="6" aria-describedby="access-password-hint"' : ''}
      maxlength="1024" required>
    ${isNew ? '<small id="access-password-hint">Минимум 6 символов.</small>' : ''}`;
  if (mode === 'recover') return email;
  if (mode === 'delete') return '';
  if (mode === 'change') return `<label for="access-current">Текущий пароль</label>
    <input id="access-current" name="current_password" type="password" autocomplete="current-password" maxlength="1024" required autofocus>
    ${password(true)}`;
  if (mode === 'reset') return `<label for="access-token">Код восстановления</label>
    <input id="access-token" name="token" autocomplete="one-time-code" maxlength="512" spellcheck="false" required autofocus>
    ${password(true)}`;
  return `${email}${password(mode === 'register')}${mode === 'register' ? roleFields() : ''}`;
}

function actions(mode, fromAccount) {
  if (mode === 'login') return `<button type="button" data-access-view="recover">Забыли пароль?</button>
    <button type="button" id="switch-auth" data-access-view="register">Создать аккаунт</button>`;
  if (fromAccount || mode === 'change' || mode === 'delete') return '<button type="button" data-access-cancel>Отмена</button>';
  return '<button type="button" id="switch-auth" data-access-view="login">Вернуться ко входу</button>';
}

export function makeAccessDialog({ request, onAuthenticated, onSessionEnd }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'access-dialog';
  dialog.setAttribute('aria-labelledby', 'access-title');
  document.body.append(dialog);
  let opener;
  let pending;
  let email = '';
  let fromAccount = false;

  function close(restoreFocus = true) {
    pending?.abort();
    pending = undefined;
    if (dialog.open) dialog.close();
    if (restoreFocus && opener?.isConnected) opener.focus();
    opener = undefined;
    email = '';
    fromAccount = false;
  }

  function view(mode, { note = '', token = '' } = {}) {
    const [heading, description, submitLabel] = copy[mode];
    dialog.innerHTML = `<div class="access-content">
      <button class="ui-icon-button access-close" type="button" aria-label="Закрыть" data-access-close>${icon('close')}</button>
      <h2 id="access-title">${heading}</h2><p>${description}</p>
      <p class="access-note" role="status"></p>
      <form id="${['change', 'delete'].includes(mode) ? 'account-action-form' : 'auth-form'}">
        ${fields(mode)}
        <p class="access-error" role="alert"></p>
        <button class="ui-button ui-button-primary" type="submit">${submitLabel} ${icon('arrow')}</button>
      </form>
      <div class="access-actions">${actions(mode, fromAccount)}</div>
    </div>`;
    const form = dialog.querySelector('form');
    const submit = form.querySelector('[type="submit"]');
    const error = form.querySelector('.access-error');
    dialog.querySelector('.access-note').textContent = note;
    if (form.elements.email) form.elements.email.value = email;
    if (form.elements.token) form.elements.token.value = token;
    const initialFocus = form.querySelector('[autofocus]') || dialog.querySelector('[data-access-cancel]');
    initialFocus.focus();
    dialog.querySelector('[data-access-close]').onclick = () => close();
    const cancel = dialog.querySelector('[data-access-cancel]');
    if (cancel) cancel.onclick = () => close();
    dialog.querySelectorAll('[data-access-view]').forEach((button) => {
      button.onclick = () => {
        if (pending) return;
        email = form.elements.email?.value || email;
        view(button.dataset.accessView);
      };
    });
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (pending) return;
      const data = Object.fromEntries(new FormData(form));
      const password = data.password ?? data.new_password;
      if (password && new TextEncoder().encode(password).length > 1024) {
        error.textContent = 'Пароль слишком длинный.';
        return;
      }
      const controller = new AbortController();
      pending = controller;
      const controls = [...form.elements, ...dialog.querySelectorAll('[data-access-view]')];
      controls.forEach((control) => { control.disabled = true; });
      form.setAttribute('aria-busy', 'true');
      error.textContent = '';
      submit.textContent = 'Подождите…';
      try {
        const path = {
          login: '/api/auth/login', register: '/api/auth/register', recover: '/api/auth/forgot-password',
          reset: '/api/auth/reset-password', change: '/api/me/password', delete: '/api/me',
        }[mode];
        const result = await request(path, {
          method: mode === 'delete' ? 'DELETE' : 'POST',
          ...(mode === 'delete' ? {} : { body: JSON.stringify(data) }),
          signal: controller.signal,
        });
        if (pending !== controller) return;
        pending = undefined;
        if (mode === 'recover') {
          email = data.email;
          view('reset', { note: result.message, token: result.reset_token });
        } else if (mode === 'reset') {
          if (onSessionEnd()) opener = document.querySelector('#public-login');
          fromAccount = false;
          view('login', { note: 'Пароль обновлён. Войдите с новым паролем.' });
        } else if (mode === 'change' || mode === 'delete') {
          close(false);
          onSessionEnd();
          opener = document.querySelector('#public-login');
          dialog.showModal();
          view('login', { note: mode === 'change' ? 'Пароль изменён. Войдите с новым паролем.' : 'Аккаунт удалён.' });
        } else {
          close(false);
          onAuthenticated({ ...result, email: data.email });
        }
      } catch (failure) {
        if (pending !== controller) return;
        pending = undefined;
        error.textContent = failure.message;
        submit.innerHTML = `${submitLabel} ${icon('arrow')}`;
        controls.forEach((control) => { control.disabled = false; });
        form.removeAttribute('aria-busy');
        submit.focus();
      }
    };
  }

  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const focusable = [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled)')]
      .filter((element) => element.type !== 'radio' || element.checked);
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
  return (mode, trigger = document.activeElement, { accountEmail, role } = {}) => {
    opener = trigger;
    fromAccount = accountEmail !== undefined;
    email = mode === 'recover' ? accountEmail || '' : '';
    if (!dialog.open) dialog.showModal();
    view(mode);
    if (mode === 'register' && role === 'tutor') dialog.querySelector('input[value=tutor]').checked = true;
  };
}
