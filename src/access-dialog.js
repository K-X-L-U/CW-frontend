import { icon } from './interface.js';

const copy = {
  login: ['Войти в Tutor Match', 'Продолжите общение и занятия.', 'Войти'],
  register: ['Создать аккаунт', 'Выберите, кого вы хотите найти.', 'Создать аккаунт'],
  recover: ['Восстановить пароль', 'Укажите почту аккаунта, чтобы запросить код восстановления.', 'Запросить код'],
  reset: ['Установить новый пароль', 'Введите код восстановления и придумайте новый пароль.', 'Сохранить пароль'],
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
    <input id="${id}" name="${mode === 'reset' ? 'new_password' : 'password'}" type="password"
      autocomplete="${isNew ? 'new-password' : 'current-password'}" ${isNew ? 'minlength="6" aria-describedby="access-password-hint"' : ''}
      maxlength="1024" required>
    ${isNew ? '<small id="access-password-hint">Минимум 6 символов.</small>' : ''}`;
  if (mode === 'recover') return email;
  if (mode === 'reset') return `<label for="access-token">Код восстановления</label>
    <input id="access-token" name="token" autocomplete="one-time-code" maxlength="512" spellcheck="false" required autofocus>
    ${password(true)}`;
  return `${email}${password(mode === 'register')}${mode === 'register' ? roleFields() : ''}`;
}

function actions(mode) {
  if (mode === 'login') return `<button type="button" data-access-view="recover">Забыли пароль?</button>
    <button type="button" id="switch-auth" data-access-view="register">Создать аккаунт</button>`;
  return '<button type="button" id="switch-auth" data-access-view="login">Вернуться ко входу</button>';
}

export function makeAccessDialog({ request, onAuthenticated }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'access-dialog';
  dialog.setAttribute('aria-labelledby', 'access-title');
  document.body.append(dialog);
  let opener;
  let pending;
  let email = '';

  function close(restoreFocus = true) {
    pending?.abort();
    pending = undefined;
    if (dialog.open) dialog.close();
    if (restoreFocus && opener?.isConnected) opener.focus();
    opener = undefined;
    email = '';
  }

  function view(mode, { note = '', token = '' } = {}) {
    const [heading, description, submitLabel] = copy[mode];
    dialog.innerHTML = `<div class="access-content">
      <button class="ui-icon-button access-close" type="button" aria-label="Закрыть" data-access-close>${icon('close')}</button>
      <h2 id="access-title">${heading}</h2><p>${description}</p>
      <p class="access-note" role="status"></p>
      <form id="auth-form">
        ${fields(mode)}
        <p class="access-error" role="alert"></p>
        <button class="ui-button ui-button-primary" type="submit">${submitLabel} ${icon('arrow')}</button>
      </form>
      <div class="access-actions">${actions(mode)}</div>
    </div>`;
    const form = dialog.querySelector('form');
    const submit = form.querySelector('[type="submit"]');
    const error = form.querySelector('.access-error');
    dialog.querySelector('.access-note').textContent = note;
    if (form.elements.email) form.elements.email.value = email;
    if (form.elements.token) form.elements.token.value = token;
    const initialFocus = form.querySelector('[autofocus]');
    initialFocus.focus();
    dialog.querySelector('[data-access-close]').onclick = () => close();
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
        const path = mode === 'recover' ? 'forgot-password' : mode === 'reset' ? 'reset-password' : mode;
        const result = await request(`/api/auth/${path}`, {
          method: 'POST', body: JSON.stringify(data), signal: controller.signal,
        });
        if (pending !== controller) return;
        pending = undefined;
        if (mode === 'recover') {
          email = data.email;
          view('reset', { note: result.message, token: result.reset_token });
        } else if (mode === 'reset') {
          view('login', { note: 'Пароль обновлён. Войдите с новым паролем.' });
        } else {
          close(false);
          onAuthenticated(result);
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
  return (mode, trigger = document.activeElement) => {
    opener = trigger;
    if (!dialog.open) dialog.showModal();
    view(mode);
  };
}
