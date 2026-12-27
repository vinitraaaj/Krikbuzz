import { expect, test } from '@playwright/test';

test('live match, scorebook, insights, and keyboard-accessible sign-in work on this viewport', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /India vs Australia/i })).toBeVisible();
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

  const join = page.getByRole('button', { name: 'Join the action' });
  await join.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Email address')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(dialog.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  expect(errors).toEqual([]);
});

test('a fan can register, ask a grounded question, submit a prediction, and chat', async ({
  page,
}, testInfo) => {
  test.skip(Boolean(process.env.E2E_URL), 'Write test only runs against the private fixture');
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

  await page.locator('.mobile-match-nav a[href="#ask-match"]').click();
  await page.getByLabel('Ask a question about this match').fill('Who is the top scorer?');
  await page.getByRole('button', { name: 'Ask the match', exact: true }).click();
  await expect(page.locator('.ask-answer')).toContainText(/top scorer|No deliveries/);
  await expect(page.locator('.ask-answer')).toContainText(/sequence/);

  await page.locator('.mobile-match-nav a[href="#predictions"]').click();
  const buckets = page.getByRole('group', { name: 'Runs bucket for next over' });
  await buckets.getByRole('button').first().click();
  const submission = page.waitForResponse(
    (response) => response.url().endsWith('/predictions') && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Lock my prediction' }).click();
  const result = await submission;
  // The window may close at the exact live-ball boundary; the server must be authoritative.
  expect([201, 409]).toContain(result.status());
  if (result.status() === 201) {
    const { prediction: p } = await result.json();
    const receipt = page.locator('.prediction-receipt');
    await expect(receipt).toHaveText(
      'Locked · innings ' + p.innings + ', over ' + (p.over + 1) + ' · ' + p.bucket + ' runs',
    );
    const id = [p.cycle, p.innings, p.over].join('-');
    // Assert the correct control for the currently displayed window.
    if ((await page.locator('#predictions').getAttribute('data-window')) === id) {
      await expect(page.getByRole('button', { name: 'Your call is locked' })).toBeVisible();
      await expect(buckets.getByRole('button').first()).toBeDisabled();
    } else {
      await expect(buckets.getByRole('button').first()).toBeEnabled();
      await expect(page.getByRole('button', { name: 'Lock my prediction' })).toBeDisabled();
    }
  } else await expect(page.getByRole('alert')).toContainText(/locked|next available/i);

  await page.locator('.mobile-match-nav a[href="#fan-chat"]').click();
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

test('footer has no local connection actions', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('footer')).toBeVisible();
  await expect(page.locator('footer a')).toHaveCount(1);
  await expect(page.locator('footer a')).toHaveAttribute('href', '/');
  await expect(page.locator('footer button')).toHaveCount(0);
});

test('initial loading, request failure, retry and empty commentary', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    '**/api/matches/demo/stats',
    async (route) => {
      await gate;
      await route.fulfill({ status: 503, json: { error: 'Temporary test failure' } });
    },
    { times: 1 },
  );
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Finding your seat at the match.')).toBeVisible();
  release();
  await expect(page.getByText('The connection needs a moment.')).toBeVisible();
  await page.route('**/api/matches/demo/stats', (route) =>
    route.fulfill({ json: { balls: [], summaries: [] } }),
  );
  await page.routeWebSocket('**/ws**', () => {});
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByText('Ready for the first delivery.')).toBeVisible();
});
test('simulated recognition fills a question and allows keyboard submission', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'SpeechRecognition', {
      value: class {
        onresult!: (e: unknown) => void;
        start() {
          this.onresult({ results: [[{ transcript: 'Who is the top scorer?' }]] });
        }
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Join the action' }).click();
  await page.getByRole('button', { name: /Try the shared demo/ }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.locator('.mobile-match-nav a[href="#ask-match"]').click();
  await page.getByRole('button', { name: /Dictate a question/ }).click();
  const field = page.getByLabel('Ask a question about this match');
  await expect(field).toHaveValue('Who is the top scorer?');
  await field.press('Enter');
  await expect(page.locator('.ask-answer')).toContainText(/top scorer|No deliveries/);
});

test('crests load and only new boundaries and wickets trigger motion', async ({ page }) => {
  const { balls } = await (await page.request.get('/api/matches/demo/stats')).json();
  const sample = balls.at(-1);
  sample.state.status = 'live';
  sample.state.batters.find((b: { id: string }) => b.id === sample.batterId).runs = 12;
  let send!: (message: object) => void;
  let seq = 0;
  await page.routeWebSocket('**/ws**', (socket) => {
    seq = Number(new URL(socket.url()).searchParams.get('since'));
    send = (msg) => socket.send(JSON.stringify(msg));
  });
  await page.goto('/');
  await expect(page.locator('.crest')).toHaveCount(2);
  await expect
    .poll(() =>
      page
        .locator('.crest')
        .evaluateAll((images) => images.every((i) => (i as HTMLImageElement).naturalWidth > 0)),
    )
    .toBe(true);
  await expect.poll(() => typeof send).toBe('function');
  const hit = (runs: number) =>
    send({
      type: 'ball',
      seq: ++seq,
      ball: { ...sample, seq, batRuns: runs, runs, kind: runs === 4 ? 'four' : 'six' },
    });
  const wicket = () =>
    send({
      type: 'ball',
      seq: ++seq,
      ball: { ...sample, seq, wicket: true, batRuns: 0, runs: 0, kind: 'wicket' },
    });
  hit(4);
  wicket();
  send({ type: 'replay_complete', seq });
  await expect(page.getByText('Live connection', { exact: true })).toBeVisible();
  await expect(page.locator('.boundary, .bowled')).toHaveCount(0);
  for (const runs of [4, 6]) {
    hit(runs);
    await expect(page.locator('.hit-' + runs)).toBeVisible();
    await expect(page.locator('.boundary span')).toHaveText(runs === 4 ? 'FOUR!' : 'SIX!');
  }
  wicket();
  const scene = page.locator('.bowled');
  await expect(scene).toBeVisible();
  const score = await page.locator('.score-number').boundingBox();
  const animation = await scene.boundingBox();
  expect(animation!.y + animation!.height).toBeLessThanOrEqual(score!.y);
  await expect(scene.locator('text')).toHaveText('WICKET!');
  await expect(scene.locator('.bail')).toHaveCount(2);
  await expect(scene.locator('.middle-stump')).toHaveCSS('animation-name', 'stump-out');
  await expect(scene.locator('.bowled-ball')).toHaveCSS('animation-name', 'bowl-in');
  await expect
    .poll(() => scene.locator('.middle-stump').evaluate((el) => getComputedStyle(el).transform))
    .not.toBe('none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(scene).toBeHidden();
  hit(4);
  await expect(page.locator('.hit-4')).toHaveCount(1);
  await expect(page.locator('.hit-4')).toBeHidden();
});

test('score markers stay round on wrapped commentary and the bat logo loads', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.timeline-marker .ball-chip').first()).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator('.brand-icon')
        .first()
        .evaluate((el) => (el as HTMLImageElement).naturalWidth),
    )
    .toBe(96);
  for (const width of [320, 390, 480, 600, 768, 1024, 1280, 1536, 1920, 2560, 3440]) {
    await page.setViewportSize({ width, height: 800 });
    const issues = await page.locator('.ball-chip,.ball-empty').evaluateAll((nodes) =>
      nodes
        .filter((node) => {
          const { width, height } = node.getBoundingClientRect();
          if (!width && !height) return false;
          const css = getComputedStyle(node);
          return (
            Math.abs(width - height) > 0.1 ||
            !node.textContent?.trim() ||
            (node.classList.contains('kind-four') && css.backgroundColor === 'rgba(0, 0, 0, 0)')
          );
        })
        .map((node) => node.outerHTML),
    );
    expect(issues).toEqual([]);
  }
});

test('live milestones and winners respect strike rotation, replay, ties and reduced motion', async ({
  page,
}, info) => {
  const { balls } = await (await page.request.get('/api/matches/demo/stats')).json();
  const ball = balls.at(-1);
  let send!: (message: object) => void;
  let seq = 0;
  await page.routeWebSocket('**/ws**', (socket) => {
    seq = Number(new URL(socket.url()).searchParams.get('since'));
    send = (msg) => socket.send(JSON.stringify(msg));
  });
  await page.goto('/');
  await expect.poll(() => typeof send).toBe('function');
  const deliver = (runs: number, batRuns: number, final?: number) => {
    const state = {
      ...ball.state,
      batters: ball.state.batters.map((b: { id: string }) =>
        b.id === ball.batterId ? { ...b, runs } : b,
      ),
      strikerId: ball.state.batters.find((b: { id: string }) => b.id !== ball.batterId).id,
      status: final === undefined ? 'live' : 'complete',
      battingTeamId: 'aus',
      runs: final ?? runs,
      completedInnings: [{ ...ball.state, teamId: 'ind', runs: 110, innings: 1 }],
      result:
        final === undefined
          ? null
          : final === 110
            ? 'Match tied'
            : final > 110
              ? 'Australia won by 6 wickets'
              : 'India won by 2 runs',
    };
    send({
      type: 'ball',
      seq: ++seq,
      ball: {
        ...ball,
        seq,
        batRuns,
        runs: batRuns,
        kind: batRuns === 4 ? 'four' : batRuns === 6 ? 'six' : 'run',
        wicket: false,
        state,
      },
    });
  };
  const check = async (name: string) => {
    const el = page.locator('.honour.' + name);
    await expect(el).toBeVisible();
    if (process.env.CAPTURE_MOMENTS) {
      await page.waitForTimeout(900);
      await page
        .locator('.score-hero')
        .screenshot({ path: '../../work/' + info.project.name + '-' + name + '.png' });
    }
  };
  deliver(50, 1);
  send({ type: 'replay_complete', seq });
  await expect(page.getByText('Live connection', { exact: true })).toBeVisible();
  await expect(page.locator('.honour')).toHaveCount(0);
  deliver(52, 4);
  await check('fifty');
  await expect(page.locator('.honour')).toContainText(ball.batterName + ' · 52');
  await expect(page.locator('.boundary')).toHaveCount(0);
  deliver(53, 1);
  await expect(page.locator('.honour')).toHaveCount(0);
  deliver(100, 1);
  await check('century');
  deliver(53, 1, 108);
  await check('victory');
  await expect(page.locator('.victory b')).toHaveText('India win!');
  await expect(page.locator('.victory i')).toHaveCount(42);
  deliver(54, 1, 110);
  await expect(page.locator('.honour')).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  deliver(103, 6, 111);
  await expect(page.locator('.victory b')).toHaveText('Australia win!');
  await expect(page.locator('.victory small')).toContainText(ball.batterName + ' · 103');
  await expect(page.locator('.victory')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('.victory i').first()).toBeHidden();
});

test('match layout keeps mobile navigation visible and reading text legible', async ({ page }) => {
  await page.goto('/');
  await page.locator('.timeline-meta').first().waitFor();
  for (const width of [320, 390, 480, 600, 768, 1024, 1280, 1536, 1920, 2560, 3440]) {
    await page.setViewportSize({ width, height: 812 });
    const main = page.locator('main');
    await expect.poll(() => main.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    for (const selector of [
      '.timeline-copy p',
      '.ask-input input',
      '.chat-input input',
      '.prediction-submit',
    ]) {
      expect(
        await page
          .locator(selector)
          .first()
          .evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
      ).toBeGreaterThanOrEqual(16);
    }
    if (width > 760) continue;
    const nav = page.locator('.mobile-match-nav');
    for (const id of ['predictions', 'ask-match', 'rankings', 'fan-chat', 'main']) {
      await nav.locator('a[href="#' + id + '"]').click();
      await expect(page.locator('#' + id)).toBeInViewport();
      await expect
        .poll(() =>
          nav.evaluate((el) => Math.round(el.getBoundingClientRect().bottom - innerHeight)),
        )
        .toBe(0);
      await expect(page.locator('.site-header')).toBeInViewport({ ratio: 0.98 });
    }
    await expect.poll(() => main.evaluate((el) => el.scrollTop)).toBe(0);
  }
});

test('stadium sound is opt-in, audible and limited to new foreground events', async ({ page }) => {
  const audioRequests: string[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('.mp3')) audioRequests.push(r.url());
  });
  await page.addInitScript(() => {
    const log: number[] = [];
    const meters: AnalyserNode[] = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      log.push(args[1] ?? 0);
      return start.apply(this, args);
    };
    const connect = AudioNode.prototype.connect;
    // Listen on a parallel analyser branch without changing the application output.
    AudioNode.prototype.connect = function (this: AudioNode, dest: AudioNode, ...ports: number[]) {
      if (dest instanceof AudioDestinationNode) {
        const meter = this.context.createAnalyser();
        Reflect.apply(connect, this, [meter]);
        meters.push(meter);
      }
      return Reflect.apply(connect, this, [dest, ...ports]);
    } as typeof connect;
    Object.assign(window, {
      probe: () => ({
        log,
        levels: meters.map((m) => {
          const data = new Float32Array(m.fftSize);
          m.getFloatTimeDomainData(data);
          return Math.max(...data.map(Math.abs));
        }),
      }),
    });
  });
  const probe = () =>
    page.evaluate(() =>
      (window as unknown as { probe: () => { log: number[]; levels: number[] } }).probe(),
    );
  const { balls } = await (await page.request.get('/api/matches/demo/stats')).json();
  const sample = balls.at(-1);
  sample.state.status = 'live';
  sample.state.batters.find((b: { id: string }) => b.id === sample.batterId).runs = 14;
  let send!: (msg: object) => void;
  let seq = 0;
  await page.routeWebSocket('**/ws**', (socket) => {
    seq = Number(new URL(socket.url()).searchParams.get('since'));
    send = (msg) => socket.send(JSON.stringify(msg));
  });
  await page.goto('/');
  await expect.poll(() => typeof send).toBe('function');
  const ball = (batRuns: number) =>
    send({
      type: 'ball',
      seq: ++seq,
      ball: {
        ...sample,
        seq,
        batRuns,
        kind: batRuns === 4 ? 'four' : batRuns === 6 ? 'six' : 'wicket',
      },
    });
  expect(audioRequests).toHaveLength(0);
  const toggle = page.locator('.sound-toggle');
  await toggle.click();
  const settings = page.getByRole('button', { name: 'Sound settings' });
  await expect(settings).toBeVisible();
  ball(6);
  send({ type: 'replay_complete', seq });
  await expect.poll(async () => (await probe()).levels[0]).toBeGreaterThan(0.001);
  expect((await probe()).log).toEqual([1]);
  expect(audioRequests).toHaveLength(1);
  ball(4);
  await expect.poll(async () => (await probe()).levels[1]).toBeGreaterThan(0.001);
  ball(6);
  await expect.poll(async () => (await probe()).log).toContain(25.04);
  ball(0);
  await expect
    .poll(async () => (await probe()).log)
    .toEqual([1, 14.08, 20.29, 14.08, 25.04, 18.84, 20.27]);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  ball(4);
  await expect.poll(async () => (await probe()).levels).toEqual([0, 0]);
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'hidden');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(async () => (await probe()).log.length).toBe(8);
  await settings.click();
  await page.getByRole('slider', { name: 'Crowd ambience' }).press('Home');
  await expect.poll(async () => (await probe()).levels[0]).toBeLessThan(0.0001);
  await page.getByRole('button', { name: 'Mute all sounds' }).click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  ball(6);
  await expect(page.locator('.hit-6')).toBeVisible();
  expect((await probe()).log).toHaveLength(8);
});

test('compact branding and scrolling content have accessible keyboard targets', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Krikbuzz Live home' })).toBeVisible();
  await page.locator('.mobile-match-nav a[href="#rankings"]').click();
  const region = page.locator('main[data-view="rankings"]');
  await expect(region).toHaveAttribute('tabindex', '0');
  await region.focus();
  await expect(region).toBeFocused();
});
