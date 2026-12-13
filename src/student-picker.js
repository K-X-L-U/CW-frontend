import { avatar } from './chat-view.js';

const normalize = text => text.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');

export function mountStudentPicker(root, candidates, options) {
  const { esc } = options;
  if (!candidates.length) {
    root.innerHTML = '<p class="study-muted">Нет подходящих учеников из взаимных мэтчей. Уже добавленные участники скрыты.</p>';
    return;
  }
  const names = candidates.map(item => item.display_name || 'Ученик #' + item.user_id);
  const keys = names.map(name => normalize(String(name)));
  root.innerHTML = `<form data-add-member>
    <label for="study-candidate">Ученики из взаимных мэтчей</label>
    <input type="search" id="study-candidate" autocomplete="off" placeholder="Поиск по имени">
    <div class="study-choices" role="radiogroup" aria-label="Выберите ученика">
      ${candidates.map((item, index) => `<label class="study-choice">
        ${avatar(item, options)}
        <span>${esc(names[index])}</span>
        <input type="radio" name="student" value="${item.user_id}" required>
      </label>`).join('')}
    </div>
    <p class="study-muted" role="status" hidden>Никого не нашли. Попробуйте другое имя.</p>
    <button type="submit" class="ui-button ui-button-primary" disabled>Добавить</button>
  </form>`;
  const form = root.querySelector('form');
  const search = form.querySelector('[type=search]');
  const choices = [...form.querySelectorAll('.study-choice')];
  const submit = form.querySelector('button');
  const empty = form.querySelector('[role=status]');
  form.oninput = () => {
    const query = normalize(search.value);
    let count = 0;
    for (const [i, choice] of choices.entries()) {
      choice.hidden = !keys[i].includes(query);
      if (choice.hidden) choice.querySelector('input').checked = false;
      else count++;
    }
    empty.hidden = count > 0;
    submit.disabled = !form.querySelector(':checked');
  };
  search.focus();
}
