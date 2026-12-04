const icons = {
  brand: '<path d="M3 5.5h5.5c2 0 3.5 1.5 3.5 3.5 0-2 1.5-3.5 3.5-3.5H21V18h-5.5a3.5 3.5 0 0 0-3.5 2 3.5 3.5 0 0 0-3.5-2H3zM12 9v11"/><path d="M6 10h3m6 0h3"/>',
  account: '<circle cx="12" cy="8" r="3.25"/><path d="M5 20v-1.5a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5V20"/>',
  feed: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 10h16m-10 0v10"/>',
  messages: '<path d="M20.5 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.3-3A7.5 7.5 0 1 1 20.5 11.5Z"/><path d="M9 11.5h7"/>',
  notifications: '<path d="M18 8.5a6 6 0 1 0-12 0c0 6-2 6-2 8h16c0-2-2-2-2-8ZM10 20h4"/>',
  groups: '<circle cx="9" cy="8" r="3"/><path d="M3 19v-1.5a3.5 3.5 0 0 1 3.5-3.5h5a3.5 3.5 0 0 1 3.5 3.5V19m1-13a3 3 0 0 1 0 5.5m1 2.5a4 4 0 0 1 4 4v1"/>',
  calendar: '<rect x="4" y="6" width="16" height="15" rx="2"/><path d="M8 3v6m8-6v6M4 11h16m-11 5h2m2 0h2"/>',
  theme: '<path d="M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9Z"/>',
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
  { id: 'messages', title: 'Сообщения', label: 'Чаты', icon: 'messages' },
  { id: 'groups', title: 'Группы', label: 'Группы', icon: 'groups' },
  { id: 'calendar', title: 'Календарь', label: 'Календарь', icon: 'calendar' },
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
      <div id="notice" class="notice" role="status"></div><section id="content"></section>
    </main>
  </div>
  <div class="modal-backdrop hidden" id="modal"><div class="modal" id="modal-content"></div></div>`;
}

export function landingMarkup() {
  return `<div class="welcome" id="top">
    <header class="welcome-header welcome-width">
      <a class="ui-brand" href="#top" aria-label="Tutor Match, к началу страницы">${brand()}</a>
      <nav class="welcome-nav" aria-label="О сервисе"><a href="#how">Как работает</a><a href="#faq">Вопросы</a></nav>
      <div class="welcome-actions">
        <button class="ui-icon-button" id="theme-toggle" type="button" aria-label="Переключить тему" title="Переключить тему">${icon('theme')}</button>
        <button class="ui-button ui-button-outline" id="public-login" type="button">Войти</button>
      </div>
    </header>
    <main>
      <section class="welcome-hero welcome-width">
        <div class="welcome-copy">
          <h1>Найдите того,<br><em>с кем легче учиться.</em></h1>
          <p>Подбирайте преподавателей и учеников по предметам и уровню. Познакомьтесь после взаимного лайка и договоритесь о занятии.</p>
          <button class="ui-button ui-button-primary" id="public-register" type="button">Начать подбор ${icon('arrow')}</button>
        </div>
        <figure class="welcome-photo">
          <img src="${import.meta.env.BASE_URL}study-together.webp"
            srcset="${import.meta.env.BASE_URL}study-together-small.webp 700w, ${import.meta.env.BASE_URL}study-together.webp 1402w"
            sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1280px) 49vw, 620px"
            width="1402" height="1122" alt="Два человека разбирают задание в тетради за одним столом" fetchpriority="high">
        </figure>
      </section>
      <section class="welcome-how" id="how">
        <div class="welcome-width">
          <h2>Как это работает</h2>
          <ol class="welcome-steps">
            <li><h3>Расскажите о себе</h3><p>Укажите предметы, уровень подготовки и время, которое готовы уделять занятиям.</p></li>
            <li><h3>Найдите подходящего человека</h3><p>Посмотрите анкеты и отметьте тех, с кем хотели бы заниматься.</p></li>
            <li><h3>Договоритесь о занятии</h3><p>При взаимном лайке откроется чат. Выберите время и добавьте встречу в календарь.</p></li>
          </ol>
        </div>
      </section>
      <section class="welcome-faq welcome-width" id="faq">
        <h2>Частые вопросы</h2>
        <div>
          <details><summary>Можно искать ученика, а не преподавателя?</summary><p>Да. При регистрации выберите роль преподавателя, чтобы в ленте отображались анкеты учеников.</p></details>
          <details><summary>Когда можно написать человеку?</summary><p>Личный чат открывается после взаимного лайка.</p></details>
          <details><summary>Где посмотреть расписание занятий?</summary><p>В календаре видны ваши личные встречи, занятия и домашние задания в учебных группах.</p></details>
        </div>
      </section>
    </main>
    <footer class="welcome-footer"><div class="welcome-width">
      <a class="ui-brand" href="#top" aria-label="Tutor Match, к началу страницы">${brand()}</a>
      <nav aria-label="Навигация внизу страницы"><a href="#how">Как работает</a><a href="#faq">Вопросы</a></nav>
    </div></footer>
  </div>`;
}
