import illustration from './welcome-illustration.svg?raw';

const icons = {
  schedule: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M8 14h2m4 0h2m-8 3h2"/>',
  brand: '<path d="M3 5.5h5.5c2 0 3.5 1.5 3.5 3.5 0-2 1.5-3.5 3.5-3.5H21V18h-5.5a3.5 3.5 0 0 0-3.5 2 3.5 3.5 0 0 0-3.5-2H3zM12 9v11"/><path d="M6 10h3m6 0h3"/>',
  account: '<circle cx="12" cy="8" r="3.25"/><path d="M5 20v-1.5a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5V20"/>',
  feed: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 10h16m-10 0v10"/>',
  messages: '<path d="M20.5 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.3-3A7.5 7.5 0 1 1 20.5 11.5Z"/><path d="M9 11.5h7"/>',
  notifications: '<path d="M18 8.5a6 6 0 1 0-12 0c0 6-2 6-2 8h16c0-2-2-2-2-8ZM10 20h4"/>',
  theme: '<path class="theme-moon" d="M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9Z"/><g class="theme-sun"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></g>',
  logout: '<path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5m5-12 4 4-4 4m-6-4h10"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
};

export function icon(name) {
  return `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
}

export function brand() {
  return `<span class="ui-brand-mark">${icon('brand')}</span><span class="ui-brand-name">Tutor Match</span>`;
}

export const sections = [
  { id: 'feed', title: 'Лента анкет', label: 'Лента', icon: 'feed' },
  { id: 'messages', title: 'Чаты', label: 'Чаты', icon: 'messages' },
  { id: 'schedule', title: 'Расписание', label: 'Распис.', icon: 'schedule' },
  { id: 'notifications', title: 'Уведомления', label: 'Уведомл.', icon: 'notifications' },
  { id: 'profile', title: 'Аккаунт', label: 'Аккаунт', icon: 'account' },
];

export function shellMarkup() {
  return `<div class="shell">
    <aside class="sidebar">
      <div class="ui-brand cabinet-brand">${brand()}</div>
      <nav class="cabinet-nav" aria-label="Основная навигация">
        ${sections.map(({ id, title, label, icon: symbol }) =>
          `<button type="button" class="nav-item" data-page="${id}" aria-label="${title}" title="${title}">
            ${icon(symbol)}<span class="nav-label">${title}</span><span class="nav-short" aria-hidden="true">${label}</span>
          </button>`).join('')}
      </nav>
      <div class="sidebar-foot">
        <span class="cabinet-user-avatar" id="user-avatar" aria-hidden="true">?</span>
        <div class="cabinet-user"><b id="user-email"></b><small id="user-role"></small></div>
        <button class="ui-icon-button" id="logout" type="button" aria-label="Выйти" title="Выйти">${icon('logout')}</button>
      </div>
    </aside>
    <main class="main">
      <header class="topbar">
        <div class="cabinet-title">
          <span class="ui-brand-mark mobile-brand" role="img" aria-label="Tutor Match">${icon('brand')}</span>
          <h1 id="page-title" tabindex="-1"></h1>
        </div>
        <button class="ui-icon-button" id="theme-toggle" type="button" aria-label="Переключить тему" title="Переключить тему">${icon('theme')}</button>
      </header>
      <section id="content"></section>
    </main>
  </div>`;
}

const lessons = [
  {
    id: 'math', subject: 'Математика', title: 'Как найти гипотенузу?', note: 'Теорема Пифагора',
    steps: [
      ['a = 3,  b = 4', 'Найдём прямой угол', 'Две стороны, которые образуют этот угол, называются катетами. Их длины равны 3 и 4.'],
      ['3² + 4² = 25', 'Сложим квадраты катетов', 'По теореме Пифагора квадрат гипотенузы равен сумме квадратов катетов. Получаем 9 + 16 = 25.'],
      ['c = √25 = 5', 'Извлечём корень', 'Мы нашли квадрат длины. Чтобы получить длину самой гипотенузы, возьмём положительный корень из 25. Это 5.'],
    ],
  },
  {
    id: 'chemistry', subject: 'Химия', title: 'Почему шипит газировка?', note: 'Газ в воде',
    steps: [
      ['CO₂ в воде', 'Заглянем под крышку', 'В закрытой бутылке над напитком находится углекислый газ под давлением. Часть газа растворена в воде.'],
      ['Давление ↓', 'Откроем бутылку', 'Давление над водой падает. Теперь при той же температуре в ней может оставаться меньше растворённого газа.'],
      ['Пузырьки ↑', 'Прислушаемся', 'Избыток газа образует пузырьки. Они всплывают и лопаются на поверхности. Так получается знакомое шипение.'],
    ],
  },
  {
    id: 'english', subject: 'Английский', title: 'Как сказать «Я уже в пути»?', note: 'По дороге на урок',
    steps: [
      ['I am → I’m', 'Начнём с «я»', 'В английском предложении здесь нужен глагол am. В разговоре I am часто сокращают до I’m.'],
      ['on my way', 'Добавим «в пути»', 'Выражение on my way означает, что вы направляетесь куда-то. I’m on my way — «Я в пути».'],
      ['I’m already\non my way!', 'Уточним, что уже вышли', 'Поставим already после I’m. Теперь можно ответить тому, кто ждёт вас у школы.'],
    ],
  },
];

function lessonMarkup() {
  return `<div class="welcome-art">
    <div class="lesson-book">
      <div class="welcome-subjects" role="radiogroup" aria-label="Предмет пробного урока">
        ${lessons.map(({ id, subject }, index) => `<label>
          <input type="radio" name="example-subject" value="${id}" ${index === 0 ? 'checked' : ''}>
          ${subject}
        </label>`).join('')}
      </div>
      ${illustration}
      ${lessons.map(({ id, note, steps }) => `<div class="lesson-notes" data-lesson="${id}">
        <strong>${note}</strong>
        ${steps.map(([line, name], i) => `<button type="button" data-step="${i}" aria-label="${name}. ${line}">
          <span${id === 'english' ? ' lang="en"' : ''}>${line}</span>
        </button>`).join('')}
      </div>`).join('')}
    </div>
    <div class="lesson-caption">
      <span class="lesson-count">${[1, 2, 3].map(n =>
        `<button type="button" data-step="${n - 1}" aria-label="Шаг ${n}"><span>${n}</span></button>`).join('')}</span>
      ${lessons.map(({ id, steps }) => `<span data-lesson="${id}">${steps.map(([, title], i) =>
        `<span data-hint="${i}">${title}</span>`).join('')}</span>`).join('')}
    </div>
  </div>
  <div id="lesson" class="lesson-guide">
    <div class="lesson-kicker">Пробный урок</div>
    ${lessons.map(({ id, title, steps }) => `<section data-lesson="${id}">
      <h2>${title}</h2>
      ${steps.map(([, heading, body], i) => `<button class="lesson-step" type="button" data-step="${i}">
        <span aria-hidden="true">0${i + 1}</span><span><b>${heading}</b>${body}</span>
      </button>`).join('')}
    </section>`).join('')}
  </div>`;
}

// The public screen is replaced on login. Keep all observers scoped to its lifetime.
if (!customElements.get('tutor-lesson')) customElements.define('tutor-lesson', class extends HTMLElement {
  connectedCallback() {
    this.life = new AbortController();
    const { signal } = this.life;
    this.art = this.querySelector('.welcome-art');
    this.controls = this.querySelectorAll('button[data-step]');
    this.dataset.subject = this.querySelector('input:checked').value;
    for (const type of ['change', 'click', 'focusin', 'pointermove', 'pointerleave']) {
      this.addEventListener(type, this, { signal });
    }
    window.addEventListener('scroll', this, { signal, passive: true });
    window.addEventListener('resize', this, { signal });
    this.sync();
  }

  disconnectedCallback() {
    this.life.abort();
    cancelAnimationFrame(this.frame);
  }

  handleEvent(event) {
    if (event.type === 'change') {
      this.dataset.subject = event.target.value;
      this.preview = null;
    } else if (event.type === 'scroll' || event.type === 'resize') {
      this.preview = null;
    } else {
      if (event.type === 'pointermove' && event.pointerType !== 'mouse') return;
      const step = event.target.closest('[data-step]')?.dataset.step;
      if (event.type === 'click') this.chosen = step;
      if (event.type === 'pointermove' && this.preview === step) return;
      this.preview = step;
    }
    if (event.type === 'scroll' || event.type === 'change') this.chosen = null;
    if (!this.frame) this.frame = requestAnimationFrame(() => this.sync());
  }

  sync() {
    this.frame = 0;
    const guide = this.querySelector(`.lesson-guide [data-lesson="${this.dataset.subject}"]`);
    const first = guide.querySelector('.lesson-step').getBoundingClientRect();
    const last = guide.lastElementChild.getBoundingClientRect();
    const book = this.art.getBoundingClientRect();
    const stacked = book.left < first.right;
    const marker = stacked ? Math.max(innerHeight * .56, book.height + 70) : innerHeight * .52;
    const distance = Math.max(1, last.top + last.height / 2 - first.top - first.height / 2);
    const progress = Math.max(0, Math.min(1, (marker - first.top - first.height / 2) / distance));
    const step = this.preview ?? this.chosen ?? String(Math.round(progress * 2));
    const approach = Math.min(1, Math.max(0, 1 - (first.top - marker) / (innerHeight * .6)));
    this.art.style.setProperty('--reading', (approach * .6 + progress * .4).toFixed(3));
    this.art.style.setProperty('--pinned', Math.max(0, Math.min(1, 1 - book.top / 100)).toFixed(3));
    if (this.dataset.point === step) return;
    this.dataset.point = step;
    for (const button of this.controls) button.setAttribute('aria-pressed', String(button.dataset.step === step));
  }
});

export function landingMarkup() {
  return `<div class="welcome" id="top">
    <header class="welcome-header welcome-width">
      <a class="ui-brand" href="#top" aria-label="Tutor Match, к началу страницы">${brand()}</a>
      <div class="welcome-actions">
        <a class="welcome-nav" href="#how">Как это работает</a>
        <button class="ui-icon-button" id="theme-toggle" type="button" aria-label="Переключить тему" title="Переключить тему">${icon('theme')}</button>
        <button class="ui-button ui-button-outline" id="public-login" type="button">Войти</button>
      </div>
    </header>
    <main class="welcome-width">
      <tutor-lesson class="welcome-hero" data-subject="math">
        <div class="welcome-copy">
          <h1 id="welcome-title">С кем будем<br><em>заниматься?</em></h1>
          <p>Найдите преподавателя или ученика по предмету и уровню подготовки. После взаимного лайка откроется чат.</p>
          <div class="welcome-roles">
            <button type="button" class="ui-button" id="public-register" data-register-role="student">Ищу преподавателя ${icon('arrow')}</button>
            <button type="button" class="ui-button" data-register-role="tutor">Ищу учеников ${icon('arrow')}</button>
          </div>
          <a class="lesson-link" href="#lesson">${icon('arrow')} Разобрать пример урока</a>
        </div>
        ${lessonMarkup()}
      </tutor-lesson>
      <section class="welcome-faq" id="how" aria-labelledby="how-title">
        <h2 id="how-title">Как это работает</h2>
        <div id="faq">
          <details><summary>Что указать в анкете?</summary><p>Выберите предметы, уровень подготовки и количество часов в неделю. Ученику стоит рассказать о цели занятий, а преподавателю — о своём подходе и стоимости урока.</p></details>
          <details><summary>Какие анкеты я увижу?</summary><p>Ученик видит преподавателей, а преподаватель — учеников. В ленте можно выбрать предмет и посмотреть, какие ещё дисциплины у вас совпали.</p></details>
          <details><summary>Как договориться о первом уроке?</summary><p>Отметьте понравившуюся анкету сердцем. Когда интерес взаимный, откроется личный чат. Обсудите удобное время, и преподаватель сможет добавить урок в расписание.</p></details>
          <details><summary>Можно заниматься в группе?</summary><p>Да. Преподаватель создаёт группу в разделе «Чаты» и приглашает учеников, с которыми уже есть взаимный лайк.</p></details>
        </div>
      </section>
    </main>
    <footer class="welcome-footer welcome-width">
      <span>Tutor Match</span><a href="#top">Наверх ↑</a>
    </footer>
  </div>`;
}
