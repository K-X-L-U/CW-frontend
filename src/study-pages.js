import { mountEventMenu } from './event-menu.js';
import { matchName } from './study-data.js';
import './study.css';
import './study-workspace.css';

const loading = '<p class="study-state study-loading" role="status">Загружаем…</p>';

function empty(message) {
  return `<p class="study-state study-empty">${message}</p>`;
}

export function mountGroupsPage(root, { request, user, esc }) {
  const lifetime = new AbortController();
  const active = () => !lifetime.signal.aborted;
  const call = (path, options = {}) => request(path, { signal: lifetime.signal, ...options });
  const find = (selector) => root.querySelector(selector);
  const cleanup = mountGroups({ root, find, active, call, request, user, esc, signal: lifetime.signal });
  return () => {
    lifetime.abort();
    cleanup?.();
  };
}

function feedback(node, message, error = false) {
  node.textContent = message;
  node.dataset.kind = error ? 'error' : 'info';
}

function retryMarkup(esc, error, action) {
  return `<div class="study-error"><p role="alert">${esc(error.message)}</p>
    <button class="ui-button ui-button-outline" type="button" data-retry="${action}">Повторить</button></div>`;
}

function option(esc, value, label) {
  return `<option value="${esc(value)}">${esc(label)}</option>`;
}

function mountGroups({ root, find, active, call, request, user, esc, signal }) {
  const tutor = user.role === 'tutor';
  root.innerHTML = `<div class="study-page study-groups">
    <section class="study-panel" aria-label="Ваши учебные группы">
      <h2>Мои группы</h2>
      <div data-group-list>${loading}</div>
      ${tutor ? `<details class="study-disclosure" data-group-creator>
        <summary>Создать группу</summary>
        <form data-create-group>
          <label for="group-name">Название группы</label>
          <input id="group-name" name="name" maxlength="120" required>
          <button class="ui-button ui-button-primary" type="submit">Создать</button>
        </form>
        <p class="study-feedback" data-create-feedback role="status"></p>
      </details>` : ''}
    </section>
    <section id="study-group-details" class="study-panel" aria-labelledby="study-group-title" hidden>
      <header class="study-panel-header study-group-header">
        <h2 id="study-group-title" data-group-title tabindex="-1"></h2>
        <div data-group-event-menu></div>
      </header>
      ${tutor ? `<h3>Участники</h3>
        <div data-roster>${loading}</div>
        <div data-candidates></div>
        <p class="study-feedback" data-feedback role="status"></p>` : ''}
    </section>
  </div>`;

  const groupList = find('[data-group-list]');
  const notice = find('[data-feedback]');
  const rosterRegion = find('[data-roster]');
  const details = find('#study-group-details');
  const groupTitle = find('[data-group-title]');
  const eventMenu = find('[data-group-event-menu]');
  const candidateRegion = find('[data-candidates]');
  const create = find('[data-create-group]');
  const createNotice = find('[data-create-feedback]');
  const stackedGroups = window.matchMedia('(max-width: 960px)');
  let groups = [];
  let eventContext;
  let roster;
  let rosterRequest;
  let candidateError;
  let matches;
  let selected = '';
  let groupRequest = 0;
  let busy = false;

  async function showGroup(group) {
    eventContext?.abort();
    rosterRequest?.abort();
    details.hidden = !group;
    groupTitle.textContent = group?.name ?? '';
    if (!group) return;
    eventContext = new AbortController();
    const ownsGroup = tutor && Number.isSafeInteger(user.user_id) && user.user_id > 0
      && Number.isSafeInteger(group.id) && group.id > 0 && group.tutor_id === user.user_id;
    mountEventMenu(eventMenu, {
      request, esc,
      target: {
        kind: 'group', id: group.id, name: group.name,
        actorId: user.user_id, ownerId: group.tutor_id, canCreate: ownsGroup,
      },
      signal: eventContext.signal,
    });
    if (tutor) await loadRoster();
  }

  function drawCandidates() {
    if (!selected || !roster) {
      candidateRegion.innerHTML = '';
      return;
    }
    if (candidateError) {
      candidateRegion.innerHTML = retryMarkup(esc, candidateError, 'matches');
      return;
    }
    if (!matches) {
      candidateRegion.innerHTML = loading;
      return;
    }
    const memberIds = new Set(roster.map(({ user_id }) => user_id));
    const candidates = [...new Map(matches
      .filter(({ role, user_id }) => role === 'student' && !memberIds.has(user_id))
      .map((match) => [match.user_id, match])).values()];
    if (!candidates.length) {
      candidateRegion.innerHTML = '<p class="study-muted">Добавить можно ученика, с которым у вас взаимный мэтч. Сейчас таких учеников нет.</p>';
      return;
    }
    candidateRegion.innerHTML = `<form data-add-member>
      <label for="study-candidate">Добавить из взаимных мэтчей</label>
      <select id="study-candidate" name="student" required ${busy ? 'disabled' : ''}>
        <option value="">Выберите ученика</option>
        ${candidates.map((match) => option(esc, match.user_id, matchName(match))).join('')}
      </select>
      <button class="ui-button ui-button-outline" type="submit" ${busy ? 'disabled' : ''}>Добавить ученика</button>
    </form>`;
  }

  async function loadMatches() {
    matches = undefined;
    candidateError = undefined;
    drawCandidates();
    try {
      const result = await call('/api/matches');
      if (!active()) return;
      matches = result;
    } catch (error) {
      if (!active()) return;
      candidateError = error;
    }
    drawCandidates();
  }

  async function loadRoster() {
    rosterRequest?.abort();
    roster = undefined;
    drawCandidates();
    const controller = new AbortController();
    rosterRequest = controller;
    rosterRegion.innerHTML = loading;
    try {
      const result = await call(`/api/groups/${selected}/members`, { signal: controller.signal });
      if (!active() || controller.signal.aborted) return;
      roster = result;
      rosterRegion.innerHTML = roster.length ? `<ul class="study-list study-members">
        ${roster.map((member) => `<li><span>${esc(member.display_name)}</span>
          <button class="ui-button ui-button-outline" type="button" data-remove-member="${esc(member.user_id)}"
            aria-label="Удалить участника ${esc(member.display_name)}" ${busy ? 'disabled' : ''}>Удалить</button></li>`).join('')}
      </ul>` : empty('В группе пока нет учеников.');
      drawCandidates();
    } catch (error) {
      if (active() && !controller.signal.aborted) rosterRegion.innerHTML = retryMarkup(esc, error, 'roster');
    }
  }

  async function loadGroups(preferred = selected) {
    const current = ++groupRequest;
    groupList.innerHTML = loading;
    try {
      const result = await call('/api/groups');
      if (!active() || current !== groupRequest) return;
      groups = tutor ? result.filter((group) => group.tutor_id === user.user_id) : result;
      const currentGroup = groups.find(({ id }) => String(id) === String(preferred)) ?? groups[0];
      selected = String(currentGroup?.id ?? '');
      const activeGroup = (id) => String(id) === selected;
      if (!groups.length) {
        groupList.innerHTML = empty(tutor ? 'У вас пока нет групп.' : 'Вы пока не состоите ни в одной группе.');
      } else {
        groupList.innerHTML = `<ul class="study-list study-group-list">
          ${groups.map(({ id, name }) => `<li><button type="button" class="study-group-choice"
            data-group-choice="${esc(id)}" aria-pressed="${activeGroup(id)}" aria-controls="study-group-details"
            ${busy ? 'disabled' : ''}>${esc(name)}</button></li>`).join('')}
          </ul>`;
      }
      await showGroup(currentGroup);
    } catch (error) {
      if (active() && current === groupRequest) {
        groupList.innerHTML = retryMarkup(esc, error, 'groups');
      }
    }
  }

  function lockControls(locked) {
    root.querySelectorAll('[data-group-choice], [data-create-group] button, [data-add-member] select, [data-add-member] button, [data-remove-member]')
      .forEach((control) => { control.disabled = locked; });
  }

  async function mutate(run, message, status = notice) {
    if (busy) return;
    busy = true;
    lockControls(true);
    feedback(status, 'Сохраняем…');
    try {
      await run();
      if (active()) feedback(status, message);
    } catch (error) {
      if (active()) feedback(status, error.message, true);
    } finally {
      busy = false;
      if (active()) lockControls(false);
    }
  }

  root.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || busy) return;
    if (button.dataset.retry === 'groups') loadGroups();
    if (button.dataset.retry === 'roster') loadRoster();
    if (button.dataset.retry === 'matches') loadMatches();
    const choice = button.dataset.groupChoice;
    const group = choice && groups.find(({ id }) => String(id) === choice);
    if (group) {
      if (choice !== selected) {
        selected = choice;
        groupList.querySelectorAll('[data-group-choice]').forEach((item) => {
          item.setAttribute('aria-pressed', String(item === button));
        });
        if (notice) feedback(notice, '');
        showGroup(group);
      }
      if (stackedGroups.matches) {
        groupTitle.focus({ preventScroll: true });
        details.scrollIntoView({ block: 'start' });
      }
    }
    const student = Number(button.dataset.removeMember);
    if (tutor && selected && roster?.some((member) => member.user_id === student)) {
      const group = selected;
      mutate(async () => {
        await call(`/api/groups/${group}/members/${student}`, { method: 'DELETE' });
        if (active()) await loadRoster();
      }, 'Ученик удалён из группы.');
    }
  }, { signal });
  create?.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = create.elements.name.value.trim();
    if (!name || Array.from(name).length > 120) {
      feedback(createNotice, 'Введите название группы длиной до 120 символов.', true);
      return;
    }
    mutate(async () => {
      const group = await call('/api/groups', { method: 'POST', body: JSON.stringify({ name }) });
      if (!active()) return;
      create.reset();
      feedback(notice, '');
      await loadGroups(group.id);
    }, 'Группа создана.', createNotice);
  }, { signal });
  candidateRegion?.addEventListener('submit', (event) => {
    event.preventDefault();
    const student = Number(event.target.elements.student.value);
    if (!selected || !roster || roster.some(({ user_id }) => user_id === student)
      || !matches?.some((match) => match.role === 'student' && match.user_id === student)) return;
    const group = selected;
    mutate(async () => {
      await call(`/api/groups/${group}/members`, { method: 'POST', body: JSON.stringify({ student_id: student }) });
      if (active()) await loadRoster();
    }, 'Ученик добавлен в группу.');
  }, { signal });
  loadGroups();
  if (tutor) loadMatches();
  return () => {
    eventContext?.abort();
    rosterRequest?.abort();
  };
}
