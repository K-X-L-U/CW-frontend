import assert from 'node:assert/strict';
import { mockApi } from './responses.mjs';

async function snapshot(page, name) {
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, name);
  if (process.env.BROWSER_SHOTS) {
    await page.screenshot({ path: `${process.env.BROWSER_SHOTS}/ux-${name}.png`, animations: 'disabled' });
  }
}

async function waitForLayout(page) {
  // The two background gradients run for the lifetime of the screen.
  await page.evaluate(() => Promise.allSettled(document.getAnimations()
    .filter(effect => effect.animationName !== 'site-wash')
    .map(effect => effect.finished)));
}

async function lesson(page) {
  const hero = page.locator('tutor-lesson');
  const tabs = hero.getByRole('radio');
  const notes = hero.locator('.lesson-notes:visible button');
  const counter = hero.locator('.lesson-count button').first();
  const steps = hero.locator('.lesson-step:visible');
  const checkStep = async index => {
    await hero.locator(`.lesson-step:visible[data-step="${index}"][aria-pressed=true]`).waitFor();
    assert.equal(await notes.nth(index).getAttribute('aria-pressed'), 'true');
    assert.equal(await hero.locator('.lesson-count button[aria-pressed=true]').innerText(), String(index + 1));
  };
  await checkStep(0);
  const { x } = await counter.boundingBox();
  await notes.nth(1).hover();
  await checkStep(1);
  assert.ok(Math.abs((await counter.boundingBox()).x - x) < 1, 'Номера шагов сместились при наведении');
  await page.mouse.move(1, 1);
  await checkStep(0);
  for (const index of [1, 2, 0]) {
    await steps.nth(index).evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await checkStep(index);
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await tabs.first().press('ArrowRight');
  await hero.getByRole('heading', { name: 'Почему шипит газировка?' }).waitFor();
  await tabs.last().tap();
  await hero.getByRole('heading', { name: /Я уже в пути/ }).waitFor();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await notes.last().tap();
  await checkStep(2);
  assert.equal(await page.locator('.welcome').evaluate(el => getComputedStyle(el, '::before').animationName), 'none');
  await tabs.first().tap();
  await checkStep(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  console.log('PASS • пробный урок, наведение и выход, прокрутка в обе стороны, клавиатура, касания, три предмета и reduced motion');
}

async function landing(page) {
  assert.equal(await page.locator('.welcome-art').evaluate(el => getComputedStyle(el).animationName), 'ui-rise');
  for (const role of ['student', 'tutor']) {
    const trigger = page.locator(`[data-register-role="${role}"]`);
    await trigger.tap();
    assert.equal(await page.locator('#auth-form [name=role]:checked').inputValue(), role);
    await page.keyboard.press('Escape');
    assert.ok(await trigger.evaluate(el => el === document.activeElement));
  }
  await page.locator('#public-login').tap();
  await page.getByText('Войти в Tutor Match').waitFor();
  await page.keyboard.press('Escape');
  const favicon = await page.locator('link[rel=icon]').evaluate(async link => {
    const image = new Image(16, 16);
    image.src = link.href;
    await image.decode();
    return image.naturalWidth;
  });
  assert.ok(favicon >= 16);
  for (const scheme of ['dark', 'light']) {
    await page.emulateMedia({ colorScheme: scheme });
    const fill = await page.locator('link[rel=icon]').evaluate(async link => {
      const frame = document.createElement('iframe');
      frame.src = link.href;
      const ready = new Promise(resolve => { frame.onload = resolve; });
      document.body.append(frame);
      await ready;
      const svg = frame.contentDocument;
      const colors = ['.tile', '.book'].map(selector => frame.contentWindow.getComputedStyle(svg.querySelector(selector)).fill);
      frame.remove();
      return colors;
    });
    assert.notEqual(fill[0], fill[1]);
    assert.equal(fill[0], scheme === 'dark' ? 'rgb(251, 241, 223)' : 'rgb(37, 75, 58)');
  }
  const faq = page.locator('.welcome-faq summary').first();
  await faq.press('Enter');
  await page.locator('.welcome-faq details[open] p').waitFor();
  await faq.click();
  assert.equal(await page.locator('.welcome-faq details[open]').count(), 0);
  await page.locator('#theme-toggle').tap();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.setViewportSize({ width: 320, height: 780 });
  await snapshot(page, 'welcome-small-dark');
  await page.setViewportSize({ width: 1366, height: 900 });
  await snapshot(page, 'welcome-wide-dark');
  await page.locator('#theme-toggle').tap();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  await page.evaluate(() => window.scrollTo(0, 0));
  await snapshot(page, 'welcome-wide');
  const address = await page.evaluate(() => [location.href, history.length]);
  await page.locator('.welcome-nav').click();
  await page.waitForFunction(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 1);
  await page.locator('.welcome-footer a').press('Enter');
  await page.waitForFunction(() => window.scrollY === 0);
  assert.ok(await page.locator('.welcome-header .ui-brand').evaluate(el => el === document.activeElement));
  assert.deepEqual(await page.evaluate(() => [location.href, history.length]), address);
  await page.locator('.lesson-link').click();
  await page.waitForFunction(() => document.getElementById('lesson').getBoundingClientRect().top < innerHeight / 2);
  await page.locator('.welcome-header .ui-brand').tap();
  await page.waitForFunction(() => window.scrollY === 0);
  assert.deepEqual(await page.evaluate(() => [location.href, history.length]), address);
  console.log('PASS • переходы по главной не меняют адрес и не добавляют записи в историю');
  await lesson(page);
  await page.setViewportSize({ width: 768, height: 900 });
  await snapshot(page, 'welcome-tablet');
  await page.setViewportSize({ width: 390, height: 840 });
  await snapshot(page, 'welcome');
  console.log('PASS • главная, роли регистрации, вход, favicon, FAQ по Enter и мыши, переключение темы касанием');
}

async function feed(page, api, base) {
  const card = page.locator('[data-card]');
  const feedUrl = base + 'test-api/api/feed?*';
  const swipeUrl = base + 'test-api/api/swipes';
  const feedGate = Promise.withResolvers();
  await page.route(feedUrl, async route => { await feedGate.promise; await route.fallback(); }, { times: 1 });
  await page.evaluate(() => localStorage.setItem('tm_token', 'browser-test'));
  await page.reload();
  await page.locator('.feed-loading').waitFor();
  feedGate.resolve();
  await card.waitFor();
  await page.selectOption('#feed-subject', 's0');
  await page.setViewportSize({ width: 320, height: 780 });
  const width = await page.locator('#feed-subject').evaluate(el => el.clientWidth);
  assert.ok(width >= 120, `На экране 320 px у фильтра осталось ${width} px`);
  await snapshot(page, 'filter');
  await page.setViewportSize({ width: 390, height: 840 });
  await page.locator('[data-clear-subject]').tap();
  assert.equal(await page.inputValue('#feed-subject'), '');
  await card.waitFor();
  await waitForLayout(page);
  const layers = await page.locator('.shell').evaluate(el => ['::before', '::after'].map(pseudo => {
    const style = getComputedStyle(el, pseudo);
    return [style.backgroundImage.includes('radial-gradient'), style.animationName, style.pointerEvents];
  }));
  assert.deepEqual(layers, [[true, 'site-wash', 'none'], [true, 'site-wash', 'none']]);
  const box = await card.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + 75;
  const drag = async (dx, dy = 0) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
  };
  await drag(36);
  assert.equal(await card.getAttribute('data-drag'), 'like');
  assert.notEqual(await card.evaluate(el => getComputedStyle(el).transform), 'none');
  const timing = await card.evaluate((el, x) => {
    const samples = [];
    for (let i = 0; i < 80; i++) {
      const event = new PointerEvent('pointermove', { pointerId: 1, clientX: x + 20 + i, clientY: el.getBoundingClientRect().top + 75 });
      const start = performance.now();
      el.dispatchEvent(event);
      samples.push(performance.now() - start);
    }
    return { p95: samples.sort((a, b) => a - b)[75], progress: parseFloat(el.style.getPropertyValue('--strength')) };
  }, x);
  assert.equal(timing.progress, 1);
  console.log(`p95 движения карточки · ${timing.p95.toFixed(2)} мс`);
  await page.mouse.up();
  assert.equal(await card.getAttribute('data-drag'), null);
  await drag(72, 96);
  await page.mouse.up();
  assert.equal(api.swipes, 0);
  const touch = await page.context().newCDPSession(page);
  try {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 82, y }] });
    await page.locator('[data-drag=like]').waitFor();
    await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await page.locator('[data-card]:not([data-drag])').waitFor();
    assert.equal(api.swipes, 0);
  } finally {
    await touch.detach();
  }
  const delayed = Promise.withResolvers();
  let attempts = 0;
  await page.route(swipeUrl, async route => {
    attempts++;
    assert.equal(route.request().postDataJSON().action, 'dislike');
    await delayed.promise;
    await route.fulfill({ status: 503, json: {} });
  });
  await drag(-86);
  assert.equal(await card.getAttribute('data-drag'), 'dislike');
  await snapshot(page, 'drag');
  await page.mouse.up();
  await page.locator('[data-pending=dislike]').waitFor();
  assert.equal(await card.locator('[data-swipe]:disabled').count(), 2);
  assert.equal(await card.locator('[aria-busy=true]').evaluate(el => getComputedStyle(el, '::before').animationName), 'ui-spin');
  await card.locator('[data-swipe=like]').evaluate(button => button.click());
  delayed.resolve();
  await page.getByText(/Повторите действие/).waitFor();
  assert.equal(attempts, 1);
  assert.equal(await card.locator('[data-swipe]:enabled').count(), 2);
  await page.unroute(swipeUrl);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await drag(88);
  assert.equal(await card.getAttribute('data-drag'), 'like');
  assert.equal(await card.evaluate(el => getComputedStyle(el).transform), 'none');
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('[data-card]:not([data-pending])'));
  assert.equal(api.swipes, 1);
  assert.equal(api.writes.at(-1).body.action, 'like');
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.route(swipeUrl, route => route.fulfill({ json: { matched: true, match_id: 6 } }), { times: 1 });
  await card.locator('[data-swipe=like]').tap();
  await page.locator('.tm-chat-messages li').first().waitFor();
  assert.equal(await page.locator('[data-match-id="6"]').getAttribute('aria-current'), 'true');
  console.log('PASS • скелетон, сброс фильтра, движение, отмена, ошибка, блокировка дубля, reduced motion и мэтч');
}

async function searches(page, base) {
  const search = page.getByRole('searchbox');
  await page.locator('#chats-tab-groups').tap();
  await search.fill('  ХИМ  ');
  assert.equal(await page.locator('[data-group-choice]').count(), 1);
  await search.press('Escape');
  assert.equal(await page.locator('[data-group-choice]').count(), 2);
  await page.setViewportSize({ width: 1366, height: 860 });
  const gate = Promise.withResolvers();
  const people = Array.from({ length: 100 }, (_, id) => ({ id: id + 6, display_name: `Учитель ${id + 1}` }));
  let requests = 0;
  await page.route(base + 'test-api/api/matches', async route => {
    requests++;
    await gate.promise;
    await route.fulfill({ json: people });
  });
  await page.click('#chats-tab-personal');
  await page.locator('.tm-list-loading').waitFor();
  gate.resolve();
  await search.fill('ничего');
  await page.getByText('Ничего не найдено.', { exact: false }).waitFor();
  await page.getByRole('button', { name: 'Очистить поиск' }).click();
  assert.equal(await page.locator('[data-match-id]').count(), 100);
  const timing = await search.evaluate(input => {
    const samples = [];
    for (let i = 0; i < 50; i++) {
      input.value = i % 2 ? 'учитель 1' : '';
      const start = performance.now();
      input.dispatchEvent(new Event('input', { bubbles: true }));
      samples.push(performance.now() - start);
    }
    return samples.sort((a, b) => a - b)[47];
  });
  console.log(`p95 поиска по 100 диалогам · ${timing.toFixed(2)} мс`);
  assert.equal(requests, 1);
  assert.equal(await page.locator('[data-match-id]').count(), 12);
  people[0].display_name = 'Учитель 1 · Физика';
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.getByText('Учитель 1 · Физика').waitFor();
  assert.equal(await search.inputValue(), 'учитель 1');
  assert.ok(await search.evaluate(el => document.activeElement === el));
  console.log('PASS • поиск по группам и личным чатам, сброс, фокус, обновление без потери запроса');
}

async function thread(page, base) {
  const messages = Array.from({ length: 56 }, (_, i) => ({
    id: i + 1, sender_id: 1, text: `Сообщение ${i + 1}`, created_at: new Date(1700000000000 + i * 1000).toISOString(),
  }));
  const received = [];
  const gate = Promise.withResolvers();
  await page.route(base + 'test-api/api/chats/6/messages*', async route => {
    const request = route.request();
    if (request.method() === 'GET') {
      const end = messages.length - Number(new URL(request.url()).searchParams.get('offset'));
      return route.fulfill({ json: messages.slice(Math.max(0, end - 50), end) });
    }
    received.push(request.postDataJSON().text);
    await gate.promise;
    const message = { id: messages.length + 1, sender_id: 2, text: received.at(-1), created_at: new Date().toISOString() };
    messages.push(message);
    await route.fulfill({ json: message });
  });
  await page.click('[data-match-id="6"]');
  const history = page.locator('.tm-chat-history');
  const jump = page.locator('.tm-jump');
  const input = page.locator('#tm-chat-input');
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('online')));
  await history.getByText('Сообщение 56').waitFor();
  assert.equal(await history.locator('.tm-new-message').count(), 0);
  assert.ok(await jump.isHidden());
  await history.evaluate(el => { el.scrollTop = 0; });
  await jump.waitFor();
  const anchor = history.getByText('Сообщение 7', { exact: true });
  await waitForLayout(page);
  const previous = await anchor.boundingBox();
  await page.click('[data-older]');
  await history.getByText('Сообщение 1', { exact: true }).waitFor();
  const current = await anchor.boundingBox();
  assert.ok(Math.abs(current.y - previous.y) < 2, `История сместилась на ${current.y - previous.y} px`);
  assert.equal(await history.locator('.tm-new-message').count(), 0);
  await history.evaluate(el => { el.scrollTop = 120; });
  messages.push({ ...messages.at(-1), id: 57, text: 'Новое сообщение' });
  await refresh();
  await jump.getByText(/Новые сообщения · 1/).waitFor();
  assert.equal(await history.evaluate(el => el.scrollTop), 120);
  await snapshot(page, 'history');
  await jump.press('Enter');
  await page.waitForFunction(() => {
    const el = document.querySelector('.tm-chat-history');
    return el.scrollHeight - el.scrollTop - el.clientHeight < 2;
  });
  assert.ok(await jump.isHidden());
  await input.press('Control+Enter');
  const min = await input.evaluate(el => el.offsetHeight);
  await input.fill('Строка\n'.repeat(12));
  const max = await input.evaluate(el => el.offsetHeight);
  assert.ok(max > min && max <= 160);
  await input.fill('Первая');
  await input.press('Enter');
  await input.pressSequentially('123');
  assert.equal(await input.inputValue(), 'Первая\n123');
  await input.dispatchEvent('keydown', { key: 'Enter', ctrlKey: true, isComposing: true });
  assert.equal(received.length, 0);
  await input.press('Control+Enter');
  await page.locator('.tm-chat-composer [aria-busy=true]').waitFor();
  await input.press('Control+Enter');
  gate.resolve();
  await history.locator('.tm-new-message').getByText(/Первая/).waitFor();
  assert.deepEqual(received, ['Первая\n123']);
  assert.equal(await input.inputValue(), '');
  assert.equal(await input.evaluate(el => el.offsetHeight), min);
  const response = page.waitForResponse(r => r.url().includes('chats/6/messages?'));
  await refresh();
  await response;
  assert.equal(await history.getByText(/Первая/).count(), 1);
  await snapshot(page, 'chat');
  console.log('PASS • история, индикатор, прокрутка, размер поля, Enter, IME и однократный Ctrl+Enter');
}

async function attachments(page) {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.click('#theme-toggle');
  await page.click('[data-page=notifications]');
  await page.click('[data-notification-action=open]');
  assert.equal(await page.locator('.tm-sheet[open]').last().evaluate(el => getComputedStyle(el).animationName), 'sheet-rise');
  const picker = page.locator('.tm-work .file-picker');
  const input = picker.locator('[type=file]');
  const file = { name: 'Ответ.txt', mimeType: 'text/plain', buffer: Buffer.from('ok') };
  await input.setInputFiles(file);
  await picker.locator('.file-added').waitFor();
  await picker.getByText(/Прикреплено · 1/).waitFor();
  await picker.locator('[data-remove-file]').tap();
  assert.equal(await picker.locator('li').count(), 0);
  await picker.getByText(/Файл убран/).waitFor();
  assert.ok(await picker.locator('[data-attach]').evaluate(el => el === document.activeElement));
  await input.setInputFiles(file);
  await picker.locator('.file-added').waitFor();
  await snapshot(page, 'files');
  console.log('PASS • добавление, удаление, возврат фокуса и повторный выбор файла на 320 px');
}

async function calendar(page, base) {
  await page.setViewportSize({ width: 768, height: 900 });
  const day = new Date('2026-05-14T12:00:00+07:00');
  await page.clock.setFixedTime(day);
  await page.route(base + 'test-api/api/v2/events?*', route => route.fulfill({ json: {
    items: [{ id: 4, title: 'Генетика', event_type: 'lesson', scheduled_at: '2026-05-16T05:00:00Z' }],
  } }));
  await page.click('[data-page=schedule]');
  const next = page.locator('.schedule-next');
  await next.waitFor();
  assert.equal(await next.getAttribute('data-date'), '2026-05-16');
  await next.press('Enter');
  await page.locator('[data-event-id="4"]').waitFor();
  assert.equal(await page.locator('.schedule-date:focus').getAttribute('data-date'), '2026-05-16');
  await page.locator('[data-event-id="4"]').click();
  await page.locator('.agenda-summary').waitFor();
  assert.equal(await page.locator('.tm-sheet[open]').evaluate(el => getComputedStyle(el).animationName), 'ui-dialog');
  await page.keyboard.press('Escape');
  await page.locator('.tm-sheet').waitFor({ state: 'detached' });
  await page.locator('.schedule-date[aria-pressed=true]').focus();
  await page.locator('.schedule-date:focus').press('ArrowRight');
  assert.equal(await next.count(), 0);
  await page.locator('.schedule-toggle').click();
  assert.equal(await page.locator('.schedule-date').count(), 7);
  await page.locator('[data-step="1"]').click();
  await page.locator('.schedule-empty').waitFor();
  assert.equal(await next.count(), 0);
  await page.locator('[data-step="-1"]').click();
  await page.locator('.schedule-toggle').click();
  await page.locator('[data-today]').click();
  await next.waitFor();
  await snapshot(page, 'calendar');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('.schedule-toggle').click();
  await next.waitFor();
  assert.equal(await page.locator('.schedule').evaluate(el => el.getAnimations({ subtree: true }).length), 0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.unroute(base + 'test-api/api/v2/events?*');
  console.log('PASS • неделя и месяц, ближайшее событие только вперёд и в загруженном диапазоне');
}

export async function checkExperience(browser, base) {
  const page = await browser.newPage({ viewport: { width: 390, height: 840 }, hasTouch: true,
    timezoneId: 'Asia/Krasnoyarsk', colorScheme: 'light', reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(5000);
  try {
    const api = await mockApi(page, base, errors);
    api.modern = true;
    await page.goto(base);
    await landing(page);
    await feed(page, api, base);
    await page.locator('[data-close-chat]').click();
    await page.locator('.tm-chat-sidebar').waitFor();
    await searches(page, base);
    await thread(page, base);
    await calendar(page, base);
    await attachments(page);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
