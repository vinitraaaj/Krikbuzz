import { chromium } from 'playwright';
import assert from 'node:assert/strict';
// Explicit manual smoke test. Starts an empty temporary Chrome profile.
const origin = new URL(process.env.TARGET_URL || 'https://krikbuzz.129.154.242.239.sslip.io')
  .origin;
const ctx = await chromium.launchPersistentContext('', {
  channel: 'chrome',
  headless: !process.env.VISIBLE,
  ignoreDefaultArgs: [
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
  ],
  args: ['--no-first-run'],
});
let page = await ctx.newPage();
const start = async () => {
  page.on('response', (r) => {
    if (r.url().includes('/api/push/')) console.log(r.url().split('/').pop(), r.status());
  });
  await page.goto(origin);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
};
try {
  await ctx.grantPermissions(['notifications'], { origin });
  await start();
  const bell = page.locator('.alert-button');
  await bell.click();
  await page.locator('.toast').waitFor({ timeout: 90000 });
  console.log(await page.locator('.toast').innerText());
  assert.equal(await bell.getAttribute('aria-pressed'), 'true');
  await page.reload();
  await page.waitForSelector('.alert-button.active');
  const since = (await (await fetch(origin + '/api/matches/demo')).json()).match.lastSeq;
  await page.close();
  assert.ok(ctx.pages().every((p) => !p.url().startsWith(origin)));
  console.log('Closed all match tabs', since);
  let wicket;
  for (let i = 0; i < 60 && !wicket; i++) {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    const { balls } = await (await fetch(origin + '/api/matches/demo/balls?since=' + since)).json();
    wicket = balls.find((b) => b.wicket && b.seq > since + 1);
  }
  assert.ok(wicket, 'no wicket observed');
  console.log('Real wicket', wicket.seq);
  await new Promise((resolve) => setTimeout(resolve, 6000));
  page = await ctx.newPage();
  await start();
  const notifications = await page.evaluate(async () =>
    (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({
      tag: n.tag,
      title: n.title,
      body: n.body,
    })),
  );
  console.log('Browser notifications', notifications);
  assert.ok(
    notifications.find(
      (n) => n.tag === 'wicket-' + wicket.seq && n.body.includes(wicket.batterName),
    ),
  );
  console.log('PASS background push');
} finally {
  try {
    if (page.isClosed()) {
      page = await ctx.newPage();
      await start();
    }
    await page.evaluate(async () => {
      const r = await navigator.serviceWorker.ready;
      (await r.getNotifications()).forEach((n) => n.close());
      const s = await r.pushManager.getSubscription();
      if (s) {
        await fetch('/api/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(s),
        });
        await s.unsubscribe();
      }
    });
  } finally {
    await ctx.close();
  }
}
