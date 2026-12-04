import './avatar-crop.css';
import { cropLimits, positionCrop, resizeCrop } from './avatar-crop-geometry.js';

const outputSize = 800;

function makeCroppedFile(image, { x, y, size }, sourceName) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = outputSize;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Не удалось подготовить фото.');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, outputSize, outputSize);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, x, y, size, size, 0, 0, outputSize, outputSize);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Не удалось сохранить фото.'));
        return;
      }
      const filename = sourceName.replace(/\.[^.]+$/, '') || 'avatar';
      resolve(new File([blob], `${filename}.jpg`, { type: blob.type }));
    }, 'image/jpeg', 0.9);
  });
}

export async function cropAvatar(file, { signal } = {}) {
  if (signal?.aborted) return null;
  const opener = document.activeElement;
  const dialog = document.createElement('dialog');
  dialog.className = 'avatar-crop-dialog';
  dialog.setAttribute('aria-labelledby', 'avatar-crop-title');
  dialog.innerHTML = `
    <h2 id="avatar-crop-title">Кадрирование фото</h2>
    <p id="avatar-crop-hint">Перетащите рамку или нажмите на фото. Для перемещения с клавиатуры используйте стрелки, с Shift — быстрее.</p>
    <div class="avatar-crop-stage" tabindex="0" role="group" aria-label="Область кадрирования"
      aria-describedby="avatar-crop-hint" autofocus>
      <div class="avatar-crop-viewport">
        <div class="avatar-crop-photo">
          <img alt="Исходное фото" draggable="false">
          <div class="avatar-crop-frame" aria-hidden="true">
            <span data-avatar-crop-handle="nw"></span>
            <span data-avatar-crop-handle="ne"></span>
            <span data-avatar-crop-handle="sw"></span>
            <span data-avatar-crop-handle="se"></span>
          </div>
        </div>
      </div>
    </div>
    <label class="avatar-crop-size" for="avatar-crop-size">
      Размер рамки
      <input id="avatar-crop-size" data-avatar-crop-size type="range" min="0" max="100">
    </label>
    <p class="avatar-crop-error" role="alert"></p>
    <div class="avatar-crop-actions">
      <button type="button" class="ui-button ui-button-outline" data-avatar-crop-cancel>Отмена</button>
      <button type="button" class="ui-button ui-button-primary" data-avatar-crop-apply>Применить</button>
    </div>`;
  const stage = dialog.querySelector('.avatar-crop-stage');
  const viewport = dialog.querySelector('.avatar-crop-viewport');
  const photo = dialog.querySelector('.avatar-crop-photo');
  const image = photo.querySelector('img');
  const frame = photo.querySelector('.avatar-crop-frame');
  const range = dialog.querySelector('[data-avatar-crop-size]');
  const apply = dialog.querySelector('[data-avatar-crop-apply]');
  const error = dialog.querySelector('.avatar-crop-error');
  const objectUrl = URL.createObjectURL(file);

  return new Promise((resolve, reject) => {
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    let observer;
    let drag;
    let crop;
    let scale;
    let encoding = false;
    const finish = (result, failure, restoreFocus = true) => {
      if (listeners.signal.aborted) return;
      const wasOpen = dialog.open;
      listeners.abort();
      observer?.disconnect();
      if (wasOpen) dialog.close();
      dialog.remove();
      image.removeAttribute('src');
      URL.revokeObjectURL(objectUrl);
      if (wasOpen && restoreFocus && opener?.isConnected && document.activeElement === document.body) {
        opener.focus({ preventScroll: true });
      }
      if (failure) reject(failure);
      else resolve(result);
    };
    signal?.addEventListener('abort', () => finish(null, null, false), options);
    window.addEventListener('pagehide', () => finish(null, null, false), options);
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      finish(null);
    }, options);
    dialog.addEventListener('close', () => finish(null), options);
    dialog.querySelector('[data-avatar-crop-cancel]').addEventListener('click', () => finish(null), options);
    image.addEventListener('error', () => finish(null, new Error('Не удалось прочитать фото. Выберите другой файл.')), options);

    image.addEventListener('load', () => {
      const width = image.naturalWidth;
      const height = image.naturalHeight;
      if (!width || !height) {
        finish(null, new Error('Не удалось прочитать фото. Выберите другой файл.'));
        return;
      }
      const { min, max } = cropLimits(width, height);
      crop = positionCrop(width, height, Math.max(min, max * 0.6), width / 2, height / 2);
      range.disabled = min === max;

      function draw() {
        frame.style.left = `${crop.x * scale}px`;
        frame.style.top = `${crop.y * scale}px`;
        frame.style.width = frame.style.height = `${crop.size * scale}px`;
        const percent = Math.round(crop.size / max * 100);
        range.value = max === min ? 100 : Math.round((crop.size - min) / (max - min) * 100);
        range.setAttribute('aria-valuetext', `${percent}% от максимального размера`);
      }

      function layout() {
        const bounds = viewport.getBoundingClientRect();
        const nextScale = Math.min(bounds.width / width, bounds.height / height);
        if (!nextScale || nextScale === scale) return;
        if (drag && stage.hasPointerCapture(drag.id)) stage.releasePointerCapture(drag.id);
        drag = undefined;
        scale = nextScale;
        photo.style.width = `${width * scale}px`;
        photo.style.height = `${height * scale}px`;
        draw();
      }

      range.addEventListener('input', () => {
        crop = positionCrop(
          width, height, min + (max - min) * Number(range.value) / 100,
          crop.x + crop.size / 2, crop.y + crop.size / 2,
        );
        draw();
      }, options);
      stage.addEventListener('keydown', (event) => {
        const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!direction || encoding) return;
        event.preventDefault();
        const [dx, dy] = direction;
        const axis = dx ? width : height;
        const step = Math.max(1, event.shiftKey ? axis * 0.1 : max * 0.02);
        crop = positionCrop(width, height, crop.size, crop.x + crop.size / 2 + dx * step, crop.y + crop.size / 2 + dy * step);
        draw();
      }, options);
      stage.addEventListener('pointerdown', (event) => {
        if (encoding || drag || event.button !== 0 || !event.target.closest('.avatar-crop-photo') || !scale) return;
        const corner = event.target.dataset.avatarCropHandle;
        if (!event.target.closest('.avatar-crop-frame')) {
          const bounds = photo.getBoundingClientRect();
          crop = positionCrop(width, height, crop.size, (event.clientX - bounds.left) / scale, (event.clientY - bounds.top) / scale);
          draw();
        }
        stage.setPointerCapture(event.pointerId);
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, crop, corner };
      }, options);
      stage.addEventListener('pointermove', (event) => {
        if (event.pointerId !== drag?.id || encoding) return;
        const dx = (event.clientX - drag.x) / scale;
        const dy = (event.clientY - drag.y) / scale;
        const { x, y, size } = drag.crop;
        crop = drag.corner
          ? resizeCrop(width, height, drag.crop, drag.corner, dx, dy)
          : positionCrop(width, height, size, x + size / 2 + dx, y + size / 2 + dy);
        draw();
      }, options);
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        stage.addEventListener(type, (event) => {
          if (event.pointerId === drag?.id) drag = undefined;
        }, options);
      }
      apply.addEventListener('click', async () => {
        if (encoding) return;
        encoding = true;
        apply.disabled = range.disabled = true;
        error.textContent = '';
        try {
          finish(await makeCroppedFile(image, crop, file.name));
        } catch {
          if (listeners.signal.aborted) return;
          encoding = false;
          apply.disabled = false;
          range.disabled = min === max;
          error.textContent = 'Не удалось сохранить фото. Попробуйте ещё раз.';
          apply.focus();
        }
      }, options);

      try {
        document.body.append(dialog);
        dialog.showModal();
        layout();
        observer = new ResizeObserver(layout);
        observer.observe(viewport);
      } catch (failure) {
        finish(null, failure);
      }
    }, { ...options, once: true });
    image.src = objectUrl;
  });
}
