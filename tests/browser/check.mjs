import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { mockApi } from './responses.mjs';
import { checkExperience } from './experience.mjs';
import { checkPreferences } from './preferences.mjs';
import { checkFeed, checkSchedule, checkChats, checkHomework } from './journeys.mjs';

// The runner can use an existing Playwright installation via NODE_PATH.
const { chromium } = createRequire(import.meta.url)('playwright');
const server = await createServer({
  define: { 'import.meta.env.VITE_API_URL': JSON.stringify('/test-api') },
  server: { host: '127.0.0.1', port: 5193, hmr: false, watch: null },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' });
  await checkPreferences(browser, server.resolvedUrls.local[0]);
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 320, height: 720 }, timezoneId: 'Asia/Krasnoyarsk' });
  page.on('pageerror', error => { console.error(error.message); errors.push(error.message); });
  page.setDefaultTimeout(4500);
  await page.addInitScript(() => localStorage.setItem('tm_token', 'browser-test'));
  const api = await mockApi(page, server.resolvedUrls.local[0], errors);
  await page.goto(server.resolvedUrls.local[0]);
  const card = page.locator('[data-card]');
  await card.waitFor();
  assert.match(await card.innerText(), /Биология/);
  assert.doesNotMatch(await card.innerText(), /Химия/, 'Показываем только пересечение, у кандидата ещё 8 предметов');
  console.log('PASS • одно совпадение из девяти');
  try {
    await checkFeed(page, api);
    await checkSchedule(page, api);
    await checkChats(page, api);
    await checkHomework(page, api);
  } catch (error) {
    console.error((await page.locator('body').innerText()).slice(-800));
    throw error;
  }
  assert.deepEqual(errors, []);
  await checkExperience(browser, server.resolvedUrls.local[0]);
} finally {
  await browser?.close();
  await server.close();
}
