import { chromium, webkit } from 'playwright';
import axe from 'axe-core';
import { mkdir, writeFile } from 'node:fs/promises';
const folder = process.env.REVIEW_DIR || 'test-results/review';
await mkdir(folder, { recursive: true });
const browser = process.env.WEBKIT
  ? await webkit.launch()
  : await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
const p = await browser.newPage({
  ignoreHTTPSErrors:
    process.env.LOCAL_TLS === '1' && process.env.TARGET_URL === 'https://127.0.0.1:3031',
  serviceWorkers: 'block',
  reducedMotion: 'reduce',
});
const url = process.env.TARGET_URL || 'http://127.0.0.1:3027';
const pics = [];
const errors = new Set();
p.on('pageerror', (e) => errors.add(e.message));
async function capture(label, full = false) {
  if (process.env.CHECK_ONLY) return;
  const style = full
    ? await p.addStyleTag({
        content:
          '#root{height:auto;grid-template-rows:auto auto auto}main{overflow:visible}@media(min-width:1120px){#root{grid-template-rows:72px auto}}',
      })
    : null;
  const original = p.viewportSize();
  if (full)
    await p.setViewportSize({
      ...original,
      height: await p.evaluate(() => document.documentElement.scrollHeight),
    });
  await p.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  const data = await p.screenshot({ path: folder + '/' + label + '.png' });
  if (full) await p.setViewportSize(original);
  if (style) await style.evaluate((e) => e.remove());
  pics.push('data:image/png;base64,' + data.toString('base64'));
}
async function sheet(name, width, cols) {
  if (!pics.length) return;
  const q = await browser.newPage();
  const png = await q.evaluate(
    async ({ pics, width, cols }) => {
      const images = await Promise.all(
        pics.map(async (src) => {
          const img = new Image();
          img.src = src;
          await img.decode();
          return img;
        }),
      );
      const c = document.createElement('canvas');
      c.width = cols * (width + 6);
      const h = Math.max(...images.map((i) => Math.ceil((i.height * width) / i.width))) + 6;
      c.height = h * Math.ceil(images.length / cols);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#a9bcb8';
      ctx.fillRect(0, 0, c.width, c.height);
      images.forEach((i, n) =>
        ctx.drawImage(
          i,
          (n % cols) * (width + 6),
          Math.floor(n / cols) * h,
          width,
          (i.height * width) / i.width,
        ),
      );
      return c.toDataURL().split(',')[1];
    },
    { pics, width, cols },
  );
  await writeFile(folder + '/' + name + '.png', Buffer.from(png, 'base64'));
  pics.length = 0;
  await q.close();
}
async function inspect(key, audit) {
  const issues = await p.evaluate(() =>
    [...document.querySelectorAll('body,main,main *,header,nav,dialog,dialog *')]
      .filter(
        (e) =>
          e.clientWidth > 0 &&
          !e.matches('.sr-only,svg,svg *, .skip-link') &&
          (e.scrollWidth > e.clientWidth + 2 ||
            (e.matches('button,input,summary,a') && e.getBoundingClientRect().height < 43)),
      )
      .map((e) => [e.className || e.tagName, e.scrollWidth - e.clientWidth, e.clientHeight]),
  );
  if (issues.length) errors.add(key + JSON.stringify(issues.slice(0, 6)));
  if (audit) {
    const result = await p.evaluate(async () =>
      (
        await window.axe.run({
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        })
      ).violations.map((v) => [v.id, v.nodes[0].target]),
    );
    if (result.length) errors.add(key + JSON.stringify(result));
  }
}
const sizes = process.argv.slice(2).map((pair) => pair.split('x').map(Number));
await p.setViewportSize({ width: sizes[0][0], height: sizes[0][1] });
await p.goto(url);
await p.waitForSelector('.timeline-meta');
await p.evaluate(axe.source);
if (!process.env.STRESS) {
  for (const [width, height] of sizes) {
    await p.setViewportSize({ width, height });
    await p.locator('main').evaluate((e) => (e.scrollTop = 0));
    await inspect(width, false);
    await capture(width + 'x' + height, true);
  }
  await sheet('all', Number(process.env.THUMB || 180), Number(process.env.COLS || sizes.length));
  for (const [i, [width, height]] of sizes.entries()) {
    await p.setViewportSize({ width, height });
    for (const tab of ['Commentary', 'Scorecard', 'Insights', 'Live']) {
      await p.locator('.match-nav').getByRole('button', { name: tab, exact: true }).click();
      await p.locator('.match-nav').evaluate((e) => e.scrollIntoView());
      await inspect(width + tab, i === 0);
      if (i === 0) await capture(tab);
    }
    for (const id of ['predictions', 'ask-match', 'rankings', 'fan-chat', 'main']) {
      await p.locator('.mobile-match-nav a[href="#' + id + '"]').click();
      await p.waitForSelector('[data-view="' + id + '"]');
      await inspect(width + id, i === 0);
      if (i === 0 && id !== 'main') await capture(id);
    }
    await p.locator('.header-signin').click();
    await p.waitForSelector('dialog.auth-dialog[open]:not(.sound-mixer)');
    await inspect(width + 'login', i === 0);
    await p.getByRole('button', { name: 'Create account', exact: true }).click();
    await inspect(width + 'signup', i === 0);
    if (i === 0) await capture('signup');
    await p.keyboard.press('Escape');
  }
  await sheet('states', Number(process.env.STATE || 225), 3);
} else {
  await p.setViewportSize({ width: 320, height: 680 });
  await p.evaluate(() => {
    document.querySelector('h1').textContent =
      'Western Australian Invitational XI vs India Development Squad';
    document.querySelector('.score-number').textContent = '198/10';
    document.querySelector('.active-batter span:nth-child(2)').textContent =
      'Alexandria Long-Surname';
    document.querySelector('.timeline-copy p').textContent =
      'A very long commentary line. '.repeat(12) + 'x'.repeat(85);
  });
  await inspect('long', false);
  await capture('long', true);
  await p.locator('.match-nav').evaluate((e) => e.scrollIntoView());
  await capture('detail');
  await sheet('dynamic', 220, 2);
  const long = 'VeryLongName'.repeat(4);
  await p.route('**/demo/chat', (r) =>
    r.fulfill({
      json: {
        messages: [
          {
            id: 1,
            name: long,
            text: 'hello '.repeat(20) + 'x'.repeat(90),
            createdAt: new Date().toISOString(),
          },
        ],
      },
    }),
  );
  await p.route('**/demo/leaderboard', (r) =>
    r.fulfill({ json: { entries: [{ name: long, points: 999, correct: 32, userId: 'test' }] } }),
  );
  await p.reload();
  await p.evaluate(axe.source);
  for (const id of ['fan-chat', 'rankings', 'predictions']) {
    await p.locator('.mobile-match-nav a[href="#' + id + '"]').click();
    await p.waitForSelector('[data-view="' + id + '"]');
    if (id === 'predictions') await p.locator('.prediction-options button').first().click();
    await inspect(id, true);
    await capture('stress-' + id);
  }
  await sheet('edge', 260, 3);
  await p.setViewportSize({ width: 680, height: 320 });
  await inspect('rotated', false);
  await p.setViewportSize({ width: 320, height: 680 });
  await p.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await inspect('zoom', false);
  await p.evaluate(() => (document.documentElement.style.fontSize = ''));
  let release;
  const gate = new Promise((r) => (release = r));
  await p.route('**/demo/stats', async (r) => {
    await gate;
    await r.fulfill({ status: 503, json: { error: 'Temporary outage' } });
  });
  await p.evaluate(() => localStorage.clear());
  await p.goto(url, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('.loading-match');
  await capture('loading');
  release();
  await p.waitForSelector('.error-notice');
  await capture('error');
  await sheet('network', 200, 2);
}
console.log('Views checked', sizes.length, [...errors].slice(0, 15));
if (errors.size) process.exitCode = 1;
await browser.close();
