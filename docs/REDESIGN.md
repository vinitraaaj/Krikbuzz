# Krikbuzz match centre redesign

The release starts from 7983099. It changes the client, offline shell version, manifest and browser checks. The Express service, SQLite data, AI pipeline, simulator, authentication and WebSocket protocol are unchanged.

## What changed

The previous page put predictions, questions, rankings and chat in a long column. On phones these tools competed with the feed for scrolling space. They now have individual destinations that preserve component state. Match contains Live, Feed, Scorecard and Insights. The header shows the current innings and both totals during a chase. Celebrations use the venue strip so a wicket never hides the score.

The new stylesheet replaces four overlapping stylesheets. It uses system fonts, tabular figures, 16px body text, 13–14px supporting labels, 44px minimum controls, deep green for the scoreboard and both text and colour for delivery outcomes. The masthead and navigation occupy their own rows. In the reading column, long names and prose wrap independently of numeric values. The live match remains available while reading or using a fan tool.

## Checkpoints and viewports in CSS pixels

| Commit | Phase | Layout and checks |
| --- | --- | --- |
| 1c1aa57 | Mobile | Single reading column, thumb navigation and compact score when using fan tools. 320×680, 360×800, 375×812, 390×844, 412×915, 430×932, 480×900 |
| 40ef47e | Tablet | Related statistics pair at 600px. The score and batters sit alongside each other from 768px. 600×960, 600×480, 768×1024, 768×540, 820×1180, 820×600, 1024×1366, 1024×768 |
| 9d8e825 | Laptop | Navigation moves into the header at 1120px. The left score column stays in view while the selected destination scrolls on taller screens. 1280×720, 1366×768, 1440×900, 1536×864 |
| 5f110f6 | Large desktop | At 1680px spacing and figures grow. The page stops expanding at 1512px and commentary is limited to 65ch. 1920×1080, 2560×1440, 3440×1440 |
| 9b3953c | Integration | Corrected WebKit time labels, isolated event graphics, updated safe areas and reran regression checks |

The 35-size Chrome run includes the 22 configurations above and 344×740, 393×852, 540×720, 599×800, 720×540, 767×900, 888×600, 1119×752, 1120×768, 1250×760, 1679×1000, 1680×1050 and 2160×1220. WebKit ran at 320×680, 375×812, 768×1024, 1280×720 and 1920×1080 over local HTTPS.

## Evidence and limits

- 59 unit and integration tests, 20 private browser tests and 14 read-only production browser checks passed. Private tests cover registration, prediction locking, chat, simulated speech, offline reload, replay suppression, celebrations and keyboard access. Rare match states used browser fixtures. No public chat was sent.
- The layout runner checks overflow and navigation across the matrix. It runs selected axe WCAG A and AA rules on the first size of each invocation. These scans found no remaining violations in the tested views. This is a sample, not an accessibility certification.
- Phase review used full-length captures at the specified sizes and screenshots of key states inspected in contact sheets and individual previews. Full-length captures expand the scrolling region. The browser tests check navigation in the actual viewport. Stress checks included synthetic names and messages, a three-digit score, empty and populated rankings, network errors, portrait and landscape, text enlargement and a Chromium 2× page scale check.
- TypeScript, production build, Oxlint on client and browser review files, and Prettier checks passed. The production CSS bundle is 7.20 kB gzipped. Two short production samples at 390 and 1200px recorded no main-thread tasks over 50ms and summed unexpected layout shifts of about 0.06 each. The samples are not a field performance benchmark.
- Device sizes were emulated. Physical phones, native Safari, Firefox, real microphone input and fully exited browser push delivery remain unverified. The redesign does not change AI quota or fallback behavior.

## Reproduction

Run the private app as described in the README. Use a throwaway local database for write tests. With that server on port 3027 and Chrome installed, run `node scripts/layout-review.mjs 390x844 768x1024 1280x720 1920x1080`. Set REVIEW_DIR for output, CHECK_ONLY=1 to skip captures or STRESS=1 for private long-content and error fixtures. WEBKIT=1 selects Playwright WebKit and needs an HTTPS target. The tests use local fixtures for write operations.
