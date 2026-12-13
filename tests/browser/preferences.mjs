import assert from 'node:assert/strict';
import { mockApi } from './responses.mjs';

async function shot(page, name) {
  await page.evaluate(() => document.fonts.ready);
  const overflow = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('dialog[open],.tm-sheet-body')]
    .some(el => el.scrollWidth > el.clientWidth + 1));
  assert.equal(overflow, false, name);
  if (process.env.BROWSER_SHOTS) {
    await page.screenshot({ path: `${process.env.BROWSER_SHOTS}/${name}.png`, animations: 'disabled' });
  }
}

async function action(page, name) {
  await page.click('.tm-event-menu-trigger');
  await page.click(`[data-event-view=${name}]`);
  await page.locator('.tm-action-dialog').waitFor();
}

async function personal(page, api, base) {
  const messages = [{ id: 8, sender_id: 1, text: 'Прежняя история', created_at: '2026-02-01T04:30:00Z' }];
  const card = page.locator('[data-match-id="6"]');
  const list = page.locator('.tm-chat-messages');
  const confirm = page.locator('[data-confirm-action]');
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.route(base + 'test-api/api/matches', route => {
    const last = messages.at(-1);
    return route.fulfill({ json: [{ id: 6, display_name: 'Павел', user_id: 1, role: 'tutor',
      last_message: last.text, last_message_at: last.created_at, last_message_id: last.id }] });
  });
  await page.route(base + 'test-api/api/chats/6/messages*', route => route.fulfill({ json: messages }));
  await page.click('[data-page=messages]');
  await card.click();
  await list.getByText('Прежняя история').waitFor();
  await action(page, 'clear');
  await page.click('[data-cancel-action]');
  assert.equal(await list.locator('li').count(), 1);
  await action(page, 'clear');
  await confirm.click();
  await page.getByText(/История скрыта у вас/).waitFor();
  assert.doesNotMatch(await card.innerText(), /Прежняя история/);
  await action(page, 'restore');
  await confirm.click();
  await list.getByText('Прежняя история').waitFor();
  await page.setViewportSize({ width: 320, height: 750 });
  await action(page, 'hide');
  assert.match(await page.locator('.tm-action-dialog').innerText(), /Только в этом браузере/);
  await shot(page, 'delete-chat');
  await confirm.click();
  await page.locator('.tm-hidden-chats summary').waitFor();
  await page.reload();
  await page.click('[data-page=messages]');
  await page.click('.tm-hidden-chats summary');
  assert.equal(await card.count(), 0);
  await page.click('[data-restore-chat="6"]');
  await confirm.click();
  await card.click();
  await list.getByText('Прежняя история').waitFor();
  await action(page, 'hide');
  await confirm.click();
  await page.locator('.tm-hidden-chats summary').waitFor();
  messages.push({ ...messages[0], id: 9, text: 'Новый вопрос' });
  await refresh();
  await card.getByText('Новый вопрос').waitFor();
  await card.click();
  await list.getByText('Новый вопрос').waitFor();
  assert.doesNotMatch(await list.innerText(), /Прежняя история/);
  assert.equal(api.writes.some(row => row.method === 'DELETE' || row.path.endsWith('/view')), false);
  await page.click('[data-close-chat]');
  await page.locator('.tm-chat-sidebar').waitFor();
  console.log('PASS • отмена, очистка и восстановление, удаление у себя, перезагрузка, возврат по новому сообщению');
}

async function synced(page, base) {
  const urls = base + 'test-api/api/';
  let chat_view = null;
  let avatar_subject = null;
  const avatars = [];
  let attempts = 0;
  await page.route(urls + 'me', route => route.fulfill({ json: { user_id: 1, role: 'tutor',
    capabilities: ['group_info', 'group_chat', 'events_v2', 'chat_visibility', 'group_avatar'] } }));
  await page.route(urls + 'groups', route => route.fulfill({ json: [
    { id: 8, name: 'Биология и химия', tutor_id: 1, chat_view, avatar_subject, last_message_id: 42, member_count: 3 },
  ] }));
  await page.route(urls + 'groups/8', route => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    const data = route.request().postDataJSON();
    avatars.push(data);
    if (avatars.length === 1) return route.fulfill({ status: 403, json: { error: 'Действие недоступно' } });
    avatar_subject = data.avatar_subject_slug ? { slug: 's8', name: 'Математика' } : null;
    return route.fulfill({ json: { id: 8, tutor_id: 1, avatar_subject } });
  });
  await page.route(urls + 'groups/8/view', route => {
    attempts++;
    assert.equal(route.request().method(), 'PUT');
    if (attempts === 1) return route.fulfill({ status: 503, json: {} });
    chat_view = route.request().postDataJSON();
    return route.fulfill({ json: chat_view });
  });
  await page.reload();
  await page.click('[data-page=messages]');
  await page.click('#chats-tab-groups');
  await page.click('[data-group-choice="8"]');
  await page.locator('[data-chat-event]').waitFor();
  await action(page, 'clear');
  await page.click('[data-confirm-action]');
  await page.locator('.tm-action-dialog [role=alert]').getByText(/Ошибка сервера/).waitFor();
  assert.equal(attempts, 1);
  assert.equal(await page.locator('.tm-chat-messages li').count(), 2);
  await page.click('[data-confirm-action]');
  await page.getByText(/История скрыта у вас/).waitFor();
  assert.deepEqual(chat_view, { through_id: 42, hidden: false });
  await page.click('#tm-timeline-tab');
  await page.locator('[data-event-id="4"]').waitFor();
  await page.click('#tm-thread-tab');
  await action(page, 'restore');
  await page.click('[data-confirm-action]');
  await page.locator('[data-chat-event]').waitFor();
  assert.deepEqual(chat_view, { through_id: null, hidden: false });
  console.log('PASS • серверная очистка группы, отказ 503 без повтора, сохранность событий и восстановление');
  await page.click('[data-open-info]');
  await page.click('[data-edit-avatar]');
  const choices = page.locator('.subject-options');
  await choices.waitFor();
  assert.equal(await choices.locator('button').count(), 9);
  await shot(page, 'subjects-mobile');
  const search = page.getByRole('searchbox', { name: 'Поиск предмета' });
  await search.fill('неизвестный');
  await page.getByText('Предмет не найден.').waitFor();
  await search.fill('мАтЕ');
  assert.equal(await choices.getByRole('button').count(), 1);
  await choices.getByRole('button').click();
  await page.locator('[data-avatar-note]').getByText(/Действие недоступно/).waitFor();
  assert.equal(await page.locator('[data-edit-avatar] .subject-avatar').count(), 0);
  await choices.getByRole('button').click();
  await page.locator('[data-edit-avatar]').getByText('π').waitFor();
  assert.deepEqual(avatars[1], { avatar_subject_slug: 's8' });
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1366, height: 860 });
  await page.locator('[data-open-info]').getByText('π').waitFor();
  await page.locator('[data-group-choice="8"]').getByText('π').waitFor();
  await page.click('[data-open-info]');
  await page.click('[data-edit-avatar]');
  await choices.waitFor();
  await shot(page, 'subjects-wide');
  await page.click('[data-reset-avatar]');
  await page.getByText(/Исходная аватарка/).waitFor();
  assert.deepEqual(avatars[2], { avatar_subject_slug: null });
  assert.equal(await page.locator('[data-group-choice="8"] .subject-avatar').count(), 0);
  console.log('PASS • каталог предметов, фильтр, отказ 403, выбор π в трёх представлениях и сброс');
}

async function localAvatar(page, api) {
  const open = async () => {
    await page.reload();
    await page.click('[data-page=messages]');
    await page.click('#chats-tab-groups');
    await page.click('[data-group-choice="8"]');
    await page.click('[data-open-info]');
    await page.locator('[data-roster] li').first().waitFor();
  };
  await open();
  assert.equal(await page.locator('[data-edit-avatar]').count(), 0);
  api.role = 'tutor';
  await open();
  await page.click('[data-edit-avatar]');
  await page.getByText('Только для вас в этом браузере.').waitFor();
  await page.getByRole('button', { name: 'Химия', exact: true }).click();
  await page.locator('[data-edit-avatar] .subject-avatar svg').waitFor();
  await open();
  await page.locator('[data-edit-avatar] .subject-avatar svg').waitFor();
  assert.equal(api.writes.some(row => row.body?.avatar_subject_slug), false);
  console.log('PASS • ученик без административных кнопок, локальный значок сохраняется при перезагрузке');
}

export async function checkPreferences(browser, base) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 860 }, timezoneId: 'Asia/Krasnoyarsk' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(4500);
  try {
    await page.addInitScript(() => localStorage.setItem('tm_token', 'browser-test'));
    const api = await mockApi(page, base, errors);
    api.modern = true;
    await page.goto(base);
    await personal(page, api, base);
    await localAvatar(page, api);
    await synced(page, base);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
