import { chromium } from 'playwright';
import axe from 'axe-core';
const b = await chromium.launch({ channel: 'chrome' });
try {
  const p = await b.newPage();
  await p.goto(process.env.TARGET_URL || 'https://krikbuzz.129.154.242.239.sslip.io/');
  await p.locator('.timeline-meta').first().waitFor();
  await p.evaluate(axe.source);
  for (const width of [320, 375, 430, 768, 1024, 1440]) {
    await p.setViewportSize({ width, height: 820 });
    for (const tab of ['Live', 'Commentary', 'Scorecard', 'Insights']) {
      await p
        .locator('.match-nav')
        .getByRole('button', { name: new RegExp('^' + tab) })
        .click();
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (overflow) {
        process.exitCode = 1;
        console.log('overflow', width, tab, overflow);
      }
      if ([375, 1440].includes(width)) {
        const result = await p.evaluate(async () =>
          (
            await window.axe.run({
              runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
            })
          ).violations.map((v) => [
            v.id,
            v.nodes.length,
            [
              ...new Set(
                v.nodes.map((n) => n.any[0]?.data?.fgColor + ' ' + n.any[0]?.data?.bgColor),
              ),
            ],
          ]),
        );
        if (result.length) process.exitCode = 1;
        console.log(width, tab, JSON.stringify(result));
      }
    }
  }
} finally {
  await b.close();
}
