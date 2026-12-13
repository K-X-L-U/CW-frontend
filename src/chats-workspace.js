import { mountConversations } from './conversations.js';
import './chats-workspace.css';

const TABS = [
  { id: 'personal', label: 'Личные' },
  { id: 'groups', label: 'Группы' },
];
const CONTROL = 'button, a, input, textarea, select, label, summary, [contenteditable], [role="button"], [role="link"]';
const ROW = 'button[data-match-id], button[data-group-choice]';

export function mountChatsWorkspace(root, options) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  root.innerHTML = `
    <div class="chats-tabs" role="tablist" aria-label="Виды чатов">
      ${TABS.map(({ id, label }) => `<button class="chats-tab" type="button" role="tab"
        id="chats-tab-${id}" aria-controls="chats-panel-${id}" aria-selected="false" tabindex="-1">${label}</button>`).join('')}
    </div>
    ${TABS.map(({ id }) => `<div class="chats-panel" role="tabpanel"
      id="chats-panel-${id}" aria-labelledby="chats-tab-${id}" tabindex="0" hidden></div>`).join('')}`;

  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const panels = [...root.querySelectorAll('[role="tabpanel"]')];
  let activeTab = -1;
  let unmountPanel;
  let matchId = options.openMatchId;
  let groupId = options.openGroupId;
  let swipe;
  let suppressClick;

  function activate(index, focusTab = false) {
    if (activeTab !== index) {
      swipe = undefined;
      focusTab ||= panels[activeTab]?.contains(document.activeElement);
      unmountPanel?.();
      panels[activeTab]?.replaceChildren();
      activeTab = index;
      tabs.forEach((tab, tabIndex) => {
        const selected = index === tabIndex;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
        panels[tabIndex].hidden = !selected;
      });
      unmountPanel = mountConversations(panels[index], 'messages', {
        ...options,
        kind: index === 0 ? 'match' : 'group',
        openMatchId: matchId,
        openGroupId: groupId,
        onDialogChange(id) {
          if (index === 0) matchId = id;
          else groupId = id;
        },
      });
    }
    if (focusTab) tabs[index].focus({ preventScroll: true });
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activate(index), { signal });
    tab.addEventListener('keydown', (event) => {
      let next;
      switch (event.key) {
        case 'ArrowLeft':
          next = (index + tabs.length - 1) % tabs.length;
          break;
        case 'ArrowRight':
          next = (index + 1) % tabs.length;
          break;
        case 'Home':
          next = 0;
          break;
        case 'End':
          next = tabs.length - 1;
          break;
        default:
          return;
      }
      event.preventDefault();
      activate(next, true);
    }, { signal });
  });

  // Touch pointers may be implicitly captured by the hit element. Listening
  // on the document also tracks pens that leave the panel without capture.
  document.addEventListener('pointerdown', (event) => {
    suppressClick = undefined;
    if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
    if (swipe || !event.isPrimary) {
      swipe = undefined;
      return;
    }
    if (event.button !== 0 || !panels[activeTab].contains(event.target)) return;
    if (event.target.closest('.tm-chat-main')) return;
    const control = event.target.closest(CONTROL);
    if ((control && !control.matches(ROW)) || !window.getSelection()?.isCollapsed) return;
    swipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }, { capture: true, signal });

  document.addEventListener('pointermove', (event) => {
    if (swipe?.id !== event.pointerId) return;
    const horizontal = Math.abs(event.clientX - swipe.x);
    const vertical = Math.abs(event.clientY - swipe.y);
    if (vertical > 12 && vertical * 1.4 > horizontal) swipe = undefined;
  }, { signal });

  document.addEventListener('pointerup', (event) => {
    if (swipe?.id !== event.pointerId) return;
    const horizontal = event.clientX - swipe.x;
    const vertical = Math.abs(event.clientY - swipe.y);
    swipe = undefined;
    if (!window.getSelection()?.isCollapsed || Math.abs(horizontal) < Math.max(55, vertical * 1.5)) return;
    suppressClick = event.pointerId;
    if (horizontal > 0 && activeTab === 0) activate(1);
    else if (horizontal < 0 && activeTab === 1) activate(0);
  }, { signal });

  document.addEventListener('click', (event) => {
    if (suppressClick === undefined || !event.detail) return;
    if ('pointerId' in event && event.pointerId !== suppressClick) return;
    suppressClick = undefined;
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true, signal });

  function cancelSwipe(event) {
    if (swipe?.id === event.pointerId) swipe = undefined;
  }

  document.addEventListener('pointercancel', cancelSwipe, { signal });
  document.addEventListener('lostpointercapture', cancelSwipe, { signal });
  window.addEventListener('blur', () => { swipe = undefined; }, { signal });
  activate(groupId ? 1 : 0);

  return () => {
    swipe = undefined;
    lifetime.abort();
    unmountPanel?.();
  };
}
