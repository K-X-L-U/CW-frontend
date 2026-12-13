import './sheet.css';

let nextId = 0;
const mobile = window.matchMedia('(max-width: 700px)');

export function openSheet({ title, trigger, signal: parent, onBack }) {
  const life = new AbortController();
  const { signal } = life;
  const dialog = document.createElement('dialog');
  const id = 'tm-panel-' + ++nextId;
  const previous = document.querySelectorAll('dialog[open]').length;
  const origin = { x: window.scrollX, y: window.scrollY };
  dialog.className = 'tm-sheet';
  dialog.setAttribute('aria-labelledby', id);
  dialog.innerHTML = `<header class="tm-sheet-head">
    <h2 tabindex="-1" id="${id}"></h2>
    <button type="button" class="ui-icon-button tm-sheet-expand" aria-label="Развернуть" aria-pressed="false">↕</button>
    <button type="button" class="ui-icon-button" data-dismiss aria-label="Закрыть">×</button>
  </header><div class="tm-sheet-body"></div>`;
  const header = dialog.firstElementChild;
  const expand = header.querySelector('.tm-sheet-expand');
  const body = dialog.lastElementChild;
  const setTitle = value => { header.firstElementChild.textContent = value; };
  setTitle(title);
  const tracksBack = mobile.matches;
  const push = () => history.pushState({ ...history.state, tmSheet: id }, '');
  function close() {
    if (signal.aborted) return;
    life.abort();
    dialog.close();
    dialog.remove();
    if (tracksBack && history.state?.tmSheet === id) history.back();
    if (!parent?.aborted && trigger?.isConnected) trigger.focus({ preventScroll: true });
    if (!parent?.aborted && !previous) window.scrollTo(origin.x, origin.y);
  }
  function back() {
    if (!onBack?.()) close();
  }
  function toggle() {
    const active = dialog.classList.toggle('is-expanded');
    expand.setAttribute('aria-label', active ? 'Свернуть' : 'Развернуть');
    expand.setAttribute('aria-pressed', String(active));
  }
  if (parent?.aborted) throw new DOMException('Панель закрыта', 'AbortError');
  parent?.addEventListener('abort', close, { signal });
  header.querySelector('[data-dismiss]').addEventListener('click', close, { signal });
  expand.addEventListener('click', toggle, { signal });
  dialog.addEventListener('cancel', event => { event.preventDefault(); back(); }, { signal });
  dialog.addEventListener('close', close, { signal });
  let outside = false;
  dialog.addEventListener('pointerdown', event => { outside = event.target === dialog; }, { signal });
  dialog.addEventListener('click', event => {
    if (outside && event.target === dialog) back();
    outside = false;
  }, { signal });
  let start;
  header.addEventListener('pointerdown', event => {
    if (!mobile.matches || !event.isPrimary || event.target.closest('button')) return;
    start = { id: event.pointerId, y: event.clientY };
    header.setPointerCapture(event.pointerId);
  }, { signal });
  header.addEventListener('pointerup', event => {
    if (start?.id !== event.pointerId) return;
    const dy = event.clientY - start.y;
    start = null;
    if (dy > 54) back();
    if (dy < -54 && !dialog.classList.contains('is-expanded')) toggle();
  }, { signal });
  document.body.append(dialog);
  dialog.showModal();
  header.firstElementChild.focus({ preventScroll: true });
  if (tracksBack) {
    push();
    window.addEventListener('popstate', event => {
      if (event.state?.tmSheet === id || dialog !== [...document.querySelectorAll('dialog[open]')].at(-1)) return;
      if (onBack?.()) push();
      else close();
    }, { signal });
  }
  return { dialog, body, signal, close, setTitle };
}
