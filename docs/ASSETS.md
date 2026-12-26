# Match centre assets

The crests identify the teams in an unofficial simulated exhibition. No affiliation or endorsement is implied. The marks belong to their respective owners.

- [India · BCCI 2024 crest](https://commons.wikimedia.org/wiki/File:Board_of_Control_for_Cricket_in_India_Logo_(2024).svg)
- [Australian national cricket team crest](https://en.wikipedia.org/wiki/File:Australia_cricket_logo.svg)
- [Barlow Condensed ExtraBold Italic](https://github.com/google/fonts/tree/main/ofl/barlowcondensed) is bundled with its SIL Open Font License in public/barlow-license.txt.

## Interface checks · 26 December 2026

Codex implemented the scoreboard illustration, styling and boundary motion. The client only celebrates consecutive foreground WebSocket deliveries after replay completion. Fours use a low drive and sixes use a rising shot. Reduced motion disables the overlay and the chip remains visible.

The local browser suite passed 14 tests. Eight read-only public checks passed across desktop and mobile emulation, including offline reload, both crests, keyboard controls, replay suppression and reduced motion. Both celebrations also appeared on live simulator deliveries. The populated public leaderboard exposed a low-contrast rank color. After correction, the configured axe checks returned zero violations on four views at 375 and 1440 pixels. The frontend was published separately from the unchanged API.

## Batter milestones and match results

The scoreboard celebrates the credited batter crossing 50 or 100, including runs beyond the threshold. A win takes priority and retains any simultaneous milestone in the score line. A tie has no winner banner. Reduced motion keeps the label without the animation.

All 18 local browser checks passed. On the deployed frontend, 12 read-only desktop and mobile checks passed. Private WebSocket fixtures covered both teams winning, a tie, a century, crossing 50, strike rotation, replay and reduced motion. A private replay of stored delivery 135091 showed Kohli crossing from 48 to 52. The unmodified live feed at sequence 135187 showed India winning by 20 runs with the trophy and 42 confetti pieces. The century was fixture-tested only. The replay also revealed a singular ball wording issue, corrected in 5aee695.
After the wording change, all 12 public checks passed again. The configured axe scan reported zero violations on Live, Commentary, Scorecard and Insights at 375 and 1440 pixels.

## Responsive match centre

The desktop layout groups score, batters and bowling across the top. On phones the score sits between both crests, with separate rows for the header, scrolling content and section links. The recent deliveries remain available in the over and commentary feed.

The local Chrome suite passed 20 checks. The deployed frontend passed 14 read-only checks including mobile navigation, text size, offline reload and private animation fixtures. Public previews covered widths of 320, 390, 768, 844, 960, 1200 and 1470 CSS pixels. The configured axe scan returned zero violations for Live, Commentary, Scorecard and Insights at 375 and 1440 pixels. These were browser emulations. Physical devices and other browser engines remain unverified.
