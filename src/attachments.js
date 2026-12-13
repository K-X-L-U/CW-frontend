const maxFiles = 5;
const maxBytes = 10 * 1024 * 1024;
const types = new Map([
  ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp'],
  ['pdf', 'application/pdf'], ['txt', 'text/plain'],
  ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
]);
const fileTypes = [...types.keys()].map((extension) => '.' + extension).join(',');
const number = new Intl.NumberFormat('ru', { maximumFractionDigits: 2 });
const formats = 'JPG, PNG, WebP, PDF, DOCX, XLSX, PPTX, TXT';
const supportsFiles = (user) => Array.isArray(user.capabilities) && user.capabilities.includes('attachments');

function fileSize(bytes) {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 ** 2) return `${number.format(bytes / 1024)} КБ`;
  return `${number.format(bytes / 1024 ** 2)} МБ`;
}

// Browser MIME and filename are only hints. The upload endpoint must validate the bytes.
export function checkAttachments(files) {
  let total = 0;
  for (const file of files) {
    if (!Number.isSafeInteger(file?.size) || file.size < 1) {
      throw new Error('Пустой или недоступный файл. Выберите другой.');
    }
    const name = file.name;
    const type = typeof name === 'string' && !/[\\/\p{Cc}\p{Cf}]/u.test(name)
      && types.get(/\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase());
    if (!type || (file.type && file.type !== type && file.type !== 'application/octet-stream')) {
      throw new Error(`Неподдерживаемый файл. Допустимые форматы — ${formats}.`);
    }
    total += file.size;
  }
  if (files.length > maxFiles || total > maxBytes) {
    const size = total > maxBytes ? `${fileSize(total)} (${number.format(total)} Б)` : fileSize(total);
    throw new Error(`Выбрано файлов — ${files.length}, объём — ${size}. Можно до 5 файлов на 10 МБ суммарно. Уберите лишние файлы или отправьте внешнюю ссылку.`);
  }
  return total;
}

export async function downloadAttachment(file, { request, user, signal }) {
  if (!supportsFiles(user) || !Number.isSafeInteger(file?.id) || file.id < 1) {
    throw new Error('Вложение недоступно.');
  }
  checkAttachments([file]);
  signal.throwIfAborted();
  const data = await request(`/api/v2/attachments/${file.id}`, { signal, responseType: 'blob', cache: 'no-store' });
  signal.throwIfAborted();
  if (!(data instanceof Blob) || data.size !== file.size) {
    throw new Error('Файл загрузился не полностью. Попробуйте снова.');
  }
  return data;
}

export function mountAttachments(root, { user, esc, signal, existing = [] }) {
  root.classList.add('file-picker');
  if (!supportsFiles(user)) {
    root.textContent = 'Для загрузки файлов требуется обновление сервера.';
    return { getFiles: () => [] };
  }
  const files = [];
  root.innerHTML = `<p>После завершения задания ответы и вложения будут удалены. Сохраните нужные копии заранее.</p>
    <div class="file-picker-tools">
      <input type="file" aria-label="Выберите файлы" multiple accept="${fileTypes}" hidden>
      <button type="button" class="ui-button ui-button-outline" data-attach>Прикрепить файл</button>
      <span role="status"></span>
    </div>
    <small>До 5 файлов на 10 МБ суммарно · ${formats}</small>
    <ul class="attachment-list"></ul><div role="alert"></div>`;
  const input = root.querySelector('input');
  const pick = root.querySelector('[data-attach]');
  const list = root.querySelector('ul');
  const usage = root.querySelector('[role=status]');
  const error = root.querySelector('[role=alert]');

  function update(previous = files.length) {
    const total = checkAttachments([...existing, ...files]);
    const change = previous > files.length ? 'Файл убран. ' : previous < files.length ? 'Прикреплено · ' : '';
    usage.textContent = `${change}${existing.length + files.length} из ${maxFiles} · ${fileSize(total)} из 10 МБ`;
    list.innerHTML = files.map((file, index) => `<li${index >= previous ? ' class="file-added"' : ''}>
      <span>${esc(file.name)} <small>· ${fileSize(file.size)}</small></span>
      <button type="button" data-remove-file="${index}" aria-label="Убрать ${esc(file.name)}">Убрать</button>
    </li>`).join('');
    error.textContent = '';
  }

  pick.addEventListener('click', () => input.click(), { signal });
  input.addEventListener('change', () => {
    try {
      checkAttachments([...existing, ...files, ...input.files]);
      const previous = files.length;
      files.push(...input.files);
      update(previous);
    } catch (reason) {
      error.textContent = reason.message;
    } finally {
      input.value = '';
    }
  }, { signal });
  list.addEventListener('click', (event) => {
    const index = Number(event.target.closest('[data-remove-file]')?.dataset.removeFile);
    if (!Number.isInteger(index) || index < 0 || index >= files.length) return;
    files.splice(index, 1);
    update(files.length + 1);
    (list.querySelectorAll('button')[index] || pick).focus({ preventScroll: true });
  }, { signal });
  signal.addEventListener('abort', () => { files.length = 0; }, { once: true });
  try {
    update();
  } catch (reason) {
    pick.disabled = true;
    error.textContent = reason.message;
  }
  return { getFiles: () => files.slice() };
}

export function renderAttachments(root, files, options) {
  const { user, esc, signal } = options;
  root.replaceChildren();
  if (!files?.length) return;
  if (!supportsFiles(user)) {
    root.textContent = 'Для скачивания файлов требуется обновление сервера.';
    return;
  }
  try {
    checkAttachments(files);
  } catch (reason) {
    root.textContent = reason.message;
    return;
  }
  root.innerHTML = `<ul class="attachment-list">${files.map((file, index) => `<li>
    <span>${esc(file.name)} <small>· ${fileSize(file.size)}</small></span>
    <button type="button" data-download-file="${index}" aria-label="Скачать ${esc(file.name)}">Скачать</button>
    <div role="alert"></div>
  </li>`).join('')}</ul>`;
  root.querySelector('ul').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-download-file]');
    if (!button || button.disabled) return;
    const file = files[Number(button.dataset.downloadFile)];
    const error = button.nextElementSibling;
    error.textContent = '';
    button.disabled = true;
    button.textContent = 'Скачиваем…';
    try {
      const data = await downloadAttachment(file, options);
      if (signal.aborted || !button.isConnected) return;
      const link = document.createElement('a');
      link.download = file.name;
      link.href = URL.createObjectURL(data);
      try {
        link.click();
      } finally {
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }
    } catch (reason) {
      if (signal.aborted) return;
      if ([401, 403, 404, 410].includes(reason.status)) {
        button.replaceWith('Доступ закрыт');
        return;
      }
      error.textContent = 'Не удалось скачать файл. Попробуйте ещё раз.';
    } finally {
      button.disabled = false;
      button.textContent = 'Скачать';
    }
  }, { signal });
}
