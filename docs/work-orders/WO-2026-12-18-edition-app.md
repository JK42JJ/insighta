# WO-2026-12-18 Edition app (brief screens rebuilt)

status: in-progress
owner: CC
scope: stg only (`agent/landing-v4-stg`), no prod, no main, no DB change, no new API

## Goal

Rebuild the brief screens as one app ("edition") in `frontend/src/features/edition/`, on the
existing brief APIs. The screens show how several videos become one checked headline
(product definition 2026-11-25) and give a reason to come back the next day (strategy deck:
2-week retention 40%).

## Context

- James 2026-12-18: the current screens are not at product level; build the real web app, not a
  mock-up; radical, matched to the vision and strategy; no stutter, no flicker, thumbnails must
  not jump. Work in plan / build / verify iterations.
- Design direction (canvas `XMUUVA6pWhHtbZuBMPRNzY`): ink ground, one seal-red accent, evidence
  as the picture.

## Constraints

- Earlier screens stay reachable at `?view=classic` (nothing deleted).
- Only values the data has are drawn. No fact-check count exists in the page data, so the stamp
  counts sentences that carry a source; a video without `duration_sec` has no length bar.
- Usage events keep their names and fields (`home_open`, `brief_open`, `headline_view`,
  `headline_select`, `read_depth`, `sentence_tap`, `play_range`, `reaction`, `share`,
  `headline_save`, `field_switch`, `evidence_open`, `source_sheet_watch`).
- No web font request, no image on the cover, one YouTube player per article.

## Verification criteria

restated:

1. `/morning-cards?view=watch` on stg opens the edition app for an account with a readable brief;
   `?view=classic` opens the earlier screens.
2. Cover, index, article (with docked player and the video view), edition end, saved, profile
   work on real stg data with 0 page errors.
3. At 320x568, 360x640, 375x667, 390x844, 430x932 no element is clipped by the menu or leaves
   the screen on the fixed screens (cover, edition end); the scrolling screens scroll.
4. Layout shift (CLS) on opening an article = 0 after first paint; a thumbnail frame never
   changes size and never shows an empty frame after its first picture.
5. Swiping covers and opening/closing an article stay on compositor properties (transform,
   opacity); no long task over 50 ms from our code during those moves on a 4x slowed CPU.
6. tsc, vitest, build, lint, `/verify` pass; new pure functions have tests.

## Iterations

- [x] 1 model + storage + shell + cover + index
- [x] 2 article, docked player, video view, ledger, next brief
- [x] 3 edition end, saved, profile
- [x] 4 wiring into the route, events, tests
- [x] 5 stg deploy, measure criteria 2-5, fix, repeat

## Found while building (2026-12-18)

- `duration_sec` is missing for most videos of the 12-17 briefs (of 41 videos 15 have one; no
  brief has all). `/pages/cards` has the same gaps. The cover therefore writes the number of
  videos instead of minutes, and a video without a length has no bar. Filling the lengths is a
  pipeline change (not part of this order).
- The fixture route `/morning-cards?fixture=1&view=edition` runs the app on the 12-17 stg briefs
  without a sign-in (`slow=`, `only=`, `lengths=1`).

## Measured on stg (2026-12-18, commit 51387597, build index-WFD92x47.js)

- Deploy run 50325359105: all jobs green; staging E2E 12 passed, including
  `tests/stg/edition.spec.ts` and the earlier screens' spec at `?view=classic`.
- Signed-in Playwright run (headless Chromium, DPR 3): 8 covers from the real API; no picture on
  the cover; CLS 0.0022 on first load (the boot screen's line, before the app) and 0 inside the
  article; article stills drawn 7 ms after opening, frames never resized; the dock shows a still
  at once and the real player comes up over it; one iframe for article and video view; layout
  clean at 320x568, 360x640, 375x667, 390x844, 430x932 on all 8 covers; 0 page errors.
- Fixture run on a 4x slowed CPU: 166 frames while swiping covers, none over 34 ms, no long task.

Not verified: a real iPhone or Android phone; the video picture itself (headless Chromium does not
decode it); criterion 5 was measured on the fixture route, not on stg.

Open: `duration_sec` gaps (see above); the persona-add UI of PR #1815 is not in the profile yet.
