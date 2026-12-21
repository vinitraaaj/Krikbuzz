import { expect, test } from '@playwright/test';

test('live match, scorebook, insights, and keyboard-accessible sign-in work on this viewport', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Cricket, in the moment/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Live scoreboard' })).toBeVisible();
  await expect(page.getByText('Live connection', { exact: true })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    .toBe(true);

  await page.getByRole('button', { name: 'Scorecard', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'The scorebook' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Batter', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Insights', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Runs tell a story.' })).toBeVisible();

  await page.getByRole('button', { name: 'Join the action' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Email address')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  expect(errors).toEqual([]);
});

test('a fan can register, ask a grounded question, submit a prediction, and chat', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Live scoreboard' })).toBeVisible();
  await page.getByRole('button', { name: 'Join the action' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Create account', exact: true }).click();
  const suffix = `${Date.now()}${testInfo.project.name}`;
  await dialog.getByLabel('Your name').fill('Browser Fan');
  await dialog.getByLabel('Email address').fill(`browser-${suffix}@test.invalid`);
  await dialog.getByLabel('Password', { exact: true }).fill('Browser-check-safe-482!');
  await dialog.getByRole('button', { name: 'Create my account' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();

  await page.getByLabel('Ask a question about this match').fill('Who is the top scorer?');
  await page.getByRole('button', { name: 'Ask the match', exact: true }).click();
  await expect(page.locator('.ask-answer')).toContainText(/top scorer|No deliveries/);
  await expect(page.locator('.ask-answer')).toContainText(/sequence/);

  const buckets = page.getByRole('group', { name: 'Runs bucket for next over' });
  await buckets.getByRole('button').first().click();
  const submission = page.waitForResponse(
    (response) => response.url().endsWith('/predictions') && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Lock my prediction' }).click();
  const result = await submission;
  // The window may close at the exact live-ball boundary; the server must be authoritative.
  expect([201, 409]).toContain(result.status());
  if (result.status() === 201)
    await expect(page.getByRole('button', { name: 'Your call is locked' })).toBeVisible();
  else await expect(page.getByRole('alert')).toContainText(/locked|next available/i);

  const text = `Good cricket ${suffix}`;
  await page.getByLabel('Your message to the stands').fill(text);
  await page.getByRole('button', { name: 'Send chat message' }).click();
  await expect(page.getByRole('log', { name: 'Fan chat messages' })).toContainText(text);
});

test('the installed app shell reloads offline with its cached scorecard', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Live scoreboard' })).toBeVisible();
  await expect(page.getByText('Live connection', { exact: true })).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);
  await expect
    .poll(() => page.evaluate(() => Boolean(localStorage.getItem('krikbuzz:scorecard:v1'))))
    .toBe(true);
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('region', { name: 'Live scoreboard' })).toBeVisible();
  await expect(page.getByText('Offline scorecard', { exact: true })).toBeVisible();
  await expect(page.getByText(/Your last saved scorecard is here/)).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText('Live connection', { exact: true })).toBeVisible();
});

test('footer launches only the fixed local Mac connection URL', async ({ page }, info) => {
  await page.goto('/');
  const link = page.getByRole('link', { name: 'connect macOS', exact: true });
  await expect(link).toHaveAttribute('href', 'krikbuzz-mac://connect/');
  await link.scrollIntoViewIfNeeded();
  await expect(link).toBeInViewport();
  if (info.project.name === 'mobile') {
    await link.click();
    await expect(
      page.getByText('Open this link on the Mac with Krikbuzz Connect installed.'),
    ).toBeVisible();
  }
});
