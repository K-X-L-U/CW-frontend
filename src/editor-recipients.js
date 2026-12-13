import { asDirectory, eventSources, initialSelection, membersById, summarizeTargets } from './editor-targets.js';

function directoryMarkup({ groups, matches }, { esc, modern, groupOnly }) {
  const checkbox = (key, name, disabled = false) => `<label class="ee-check"><input type="checkbox" ${key}
    ${disabled ? 'disabled' : ''}><span>${esc(name)}</span></label>`;
  const groupRows = [...groups.values()].map(({ id, name, members }) => {
    const empty = members?.size === 0;
    const label = empty ? `${name} · Нет учеников` : name;
    return `<div data-entry>
      ${checkbox(`data-group="${id}"`, groupOnly ? 'Выбрать всех' : label, empty)}
      ${empty && groupOnly ? '<small>В группе пока нет учеников.</small>' : ''}
      ${modern && members.size ? `<details class="ee-members" ${groupOnly ? 'open' : ''}>
        <summary>Ученики · ${members.size}</summary>
        ${[...members].map(([uid, person]) => checkbox(`data-parent="${id}" data-member="${uid}"`, person)).join('')}
      </details>` : ''}
    </div>`;
  }).join('');
  const people = [...matches.values()].map(({ id, name }) =>
    `<div data-entry>${checkbox(`data-match="${id}"`, name)}</div>`).join('');
  if (!groupRows && !people) return '<small>Сначала добавьте группу или найдите ученика в ленте.</small>';
  return `<label>Поиск<input type="search" data-search placeholder="Имя или группа"></label>
    ${modern ? '<small data-search-note hidden>Выбор всех включает участников, скрытых поиском.</small>' : ''}
    ${modern && !groupOnly ? checkbox('data-select="all"', 'Выбрать всех') : ''}
    <div class="ee-roster">
      ${groupRows && !groupOnly ? `<div class="ee-source-heading"><b>Группы</b>
        ${modern ? checkbox('data-select="groups"', 'Выбрать все') : ''}</div>` : ''}
      ${groupRows}
      ${people ? `<div class="ee-source-heading"><b>Ученики</b>
        ${modern ? checkbox('data-select="matches"', 'Выбрать всех') : ''}</div>` : ''}
      ${people}
      <small data-no-results hidden>Совпадений нет.</small>
    </div>
    ${modern ? '' : '<small>Пока можно выбрать одну группу целиком или одного ученика.</small>'}`;
}

function syncChecks(root, { groups, matches }, selected) {
  let total = matches.size;
  let active = selected.matches.size;
  const reflect = (control, count, size) => {
    if (!control) return;
    control.checked = count > 0 && count === size;
    control.indeterminate = count > 0 && count < size;
    control.disabled = size === 0;
  };
  for (const box of root.querySelectorAll('[data-group]')) {
    const group = groups.get(Number(box.dataset.group));
    const size = group.members?.size ?? 1;
    const count = selected.groups.get(group.id)?.size || 0;
    reflect(box, count, size);
    total += size;
    active += count;
  }
  for (const box of root.querySelectorAll('[data-match]')) box.checked = selected.matches.has(Number(box.dataset.match));
  for (const box of root.querySelectorAll('[data-member]')) {
    box.checked = selected.groups.get(Number(box.dataset.parent))?.has(Number(box.dataset.member)) ?? false;
  }
  reflect(root.querySelector('[data-select="all"]'), active, total);
  reflect(root.querySelector('[data-select="groups"]'), active - selected.matches.size, total - matches.size);
  reflect(root.querySelector('[data-select="matches"]'), selected.matches.size, matches.size);
}

function changeSelection(selected, directory, box) {
  const { group, parent, match, member, select } = box.dataset;
  if (member) {
    const id = Number(parent);
    const set = selected.groups.get(id) || new Set();
    if (box.checked) set.add(Number(member));
    else set.delete(Number(member));
    selected.groups.set(id, set);
  }
  if (group || select === 'all' || select === 'groups') {
    for (const { id, members } of directory.groups.values()) {
      if (group && Number(group) !== id) continue;
      if (box.checked) selected.groups.set(id, new Set(members.keys()));
      else selected.groups.delete(id);
    }
  }
  if (match || select === 'all' || select === 'matches') {
    for (const id of directory.matches.keys()) {
      if (match && Number(match) !== id) continue;
      if (box.checked) selected.matches.add(id);
      else selected.matches.delete(id);
    }
  }
}

function searchRoster(root, search) {
  const query = search.trim().toLocaleLowerCase('ru');
  let visible = 0;
  for (const row of root.querySelectorAll('[data-entry]')) {
    const nameMatches = row.firstElementChild.textContent.toLocaleLowerCase('ru').includes(query);
    let show = nameMatches;
    for (const member of row.querySelectorAll('.ee-members label')) {
      member.hidden = !nameMatches && !member.textContent.toLocaleLowerCase('ru').includes(query);
      if (!member.hidden) show = true;
    }
    const group = row.querySelector('details');
    if (group && !nameMatches && show) group.open = true;
    row.hidden = !show;
    if (show) visible++;
  }
  const empty = root.querySelector('[data-no-results]');
  if (empty) empty.hidden = visible !== 0;
  const note = root.querySelector('[data-search-note]');
  if (note) note.hidden = !query;
}

async function directoryData({ request, signal, modern, user, target }, groupOnly) {
  let directory;
  if (modern) {
    directory = asDirectory(await request('/api/v2/recipients', { signal }), user.user_id, true);
  } else if (groupOnly) {
    directory = asDirectory({ groups: [{ id: target.id, name: target.name, tutor_id: user.user_id }], matches: [] },
      user.user_id, false);
  } else {
    const [groups, matches] = await Promise.all([
      request('/api/groups', { signal }), request('/api/matches', { signal }),
    ]);
    directory = asDirectory({ groups, matches }, user.user_id, false);
  }
  if (groupOnly) {
    const group = directory.groups.get(target.id);
    if (!group) throw new Error('Группа больше недоступна.');
    return { groups: new Map([[group.id, group]]), matches: new Map() };
  }
  return directory;
}

export function mountRecipients(root, options, onChange) {
  const { item, lesson, target, request, signal, modern, user, esc } = options;
  const source = item || lesson;
  const preselected = eventSources(source, target);
  if (user.role !== 'tutor' || item?.event_type === 'personal') return () => [];
  const single = preselected.length === 1;
  const groupOnly = target?.kind === 'group' && single && target.id === preselected[0].group_id;
  if ((single && target?.kind === 'match' && target.id === preselected[0].match_id) || (!modern && item)) {
    const name = source?.source_name || target?.name || 'Исходный получатель';
    root.innerHTML = `<div class="ee-block ee-fixed"><span>Кому</span><strong>${esc(name)}${preselected[0]?.match_id ? ' · 1 ученик' : ''}</strong></div>`;
    onChange(preselected);
    return () => preselected;
  }
  root.innerHTML = `<details class="ee-block">
    <summary><span>${groupOnly ? esc(target.name) : 'Получатели'}</span><strong></strong></summary>
    <div class="ee-stack" data-directory></div>
  </details><small data-recipients role="status"></small>`;
  const content = root.querySelector('[data-directory]');
  const names = root.querySelector('[data-recipients]');
  const count = root.querySelector('strong');
  let directory;
  let selected;
  let current = [];
  let loading = false;
  function refresh() {
    const summary = summarizeTargets(directory, selected);
    current = summary.targets;
    count.textContent = summary.count ? `Учеников · ${summary.count}` : 'Выбрать';
    names.textContent = groupOnly && summary.names[0] === target.name ? '' : summary.names.join(' · ');
    syncChecks(content, directory, selected);
    onChange(current);
  }
  async function load(sources) {
    if (loading) return;
    loading = true;
    current = [];
    count.textContent = 'Загрузка…';
    names.textContent = '';
    content.setAttribute('inert', '');
    onChange(current);
    try {
      directory ??= await directoryData(options, groupOnly);
      if (signal.aborted) return;
      if (!modern && sources[0]?.group_id) {
        const group = directory.groups.get(sources[0].group_id);
        if (!group) throw new Error('Группа недоступна.');
        group.members = membersById(await request(`/api/groups/${group.id}/members`, { signal }));
        if (signal.aborted) return;
      }
      selected = initialSelection(directory, sources);
      if (!content.querySelector('[data-search]')) {
        content.innerHTML = directoryMarkup(directory, { esc, modern, groupOnly });
      }
      refresh();
    } catch (error) {
      if (signal.aborted) return;
      directory = null;
      count.textContent = 'Проверить';
      names.textContent = error.message;
      content.innerHTML = '<button type="button" class="ui-button ui-button-outline" data-retry>Повторить загрузку</button>';
      content.querySelector('[data-retry]').addEventListener('click', () => load(preselected), { once: true, signal });
    } finally {
      loading = false;
      content.removeAttribute('inert');
    }
  }
  content.addEventListener('input', ({ target: field }) => {
    if (field.matches('[data-search]')) searchRoster(content, field.value);
  }, { signal });
  content.addEventListener('change', ({ target: box }) => {
    if (!box.matches('[type="checkbox"]') || loading) return;
    if (modern) {
      changeSelection(selected, directory, box);
      refresh();
    } else {
      const row = box.dataset.group ? { group_id: Number(box.dataset.group) } : { match_id: Number(box.dataset.match) };
      void load(box.checked ? [row] : []);
    }
  }, { signal });
  void load(preselected);
  return () => {
    if (loading) throw new Error('Дождитесь загрузки получателей.');
    if (!current.length) {
      root.querySelector('details').open = true;
      throw new Error('Выберите получателей.');
    }
    return current;
  };
}
