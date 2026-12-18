# WO-2026-12-19 Edition app: usability decided by reader scenarios

status: in-progress
owner: CC
scope: stg only, no prod, no main, no new API. Continues WO-2026-12-18-edition-app.

## Goal

James 2026-12-19: the edition app was built without thinking of its use. Examples he gave: the
docked video buries the text being read; the time marks in the text are huge and disturb reading;
the colours are so strong they hurt the eyes. Decide every screen again from zero by walking the
reader's scenarios, one touch at a time, and improve until the scenarios raise nothing. Also fill
the missing video lengths.

## Method

`ux-scenarios` (Playwright, 390x844, fixture route): each touch is logged with the finger's
place, the travel from the last touch, the target size, the reach zone (easy = lower 45 % of the
screen, stretch = middle 30 %, hard = upper 25 %), and what happened to the line the reader was
looking at (moved, covered). Screens are also measured for loudness (share of strongly saturated
pixels; near-black ground with near-white text) and the article for reading measures.

Scenarios: S1 first screen in the morning, S2 open and read a brief to its end, S3 check a source
at the top, middle and end of the text, S4 finish and go on, S5 back to the cover and between
fields, S6 the index.

## Baseline (build 51387597): 22 findings

| kind | n | what was measured |
|---|---|---|
| BURIED | 3 | a source tapped in the middle of the text: 66 px of its sentence under the player; at the end: 277 px |
| INTERRUPT | 1 | a source mark is a 68x21 px bordered bold box in 17 px text, 25 of them in one brief |
| LOUD | 5 | cover 87 % near-black with near-white weight-900 text at 17.2:1, 4.7 % saturated orange |
| ORDER | 2 | the cover's largest text is the video count, the headline starts at 51 % of the height |
| NOISE | 2 | 28 pieces of text on the cover; 353 px of ledger between the last sentence and the next brief |
| HARD-REACH | 3 | the only way back while reading is at the top left (y 24) |
| MISSING | 3 | no save, no share, no progress while reading |
| CONTINUITY | 1 | after two briefs the cover is still the first field |
| DISCOVER | 1 | nothing says the cover can be swiped |
| EXTRA-STEP | 1 | an index row opens the cover, not the brief |

## Decisions taken from the findings

1. Ground: paper with dark grey text at about 12:1, weight 700-800 at most; one muted accent used
   for the field number, the source marks and what is current. A soft dark set for a phone in
   dark mode. Target: saturated pixels under 1 % on a screen without a video still.
2. Cover: the headline is first and largest. One line of facts under it. The evidence rows and
   the ledger move into the brief. Read, share, save and next field are in the lower part.
3. Brief: text starts in the first screen. A source mark is the video's number at superscript
   size, no box, no time; its touch area is 44 px. The second is shown by the player.
4. Player: docks at the top; the tapped sentence is never under it (the text is moved only as far
   as needed, and back when the player is closed).
5. Reading bar at the bottom: back, save, share, next brief. A thin line shows how far the text is
   read.
6. After a brief, the cover is the next unread field. An index row opens the brief.

## Verification criteria

restated:

1. `ux-scenarios` on the new build: 0 BURIED, 0 INTERRUPT, 0 LOUD, 0 ORDER, 0 MISSING, 0 HARD-REACH
   for anything needed while reading, 0 CONTINUITY, 0 EXTRA-STEP. Every remaining finding is
   listed with the reason it stays.
2. `ed-check` (layout at five sizes, taps, shift, stills, motion, flow) and `ed-stg` all pass.
3. tsc, vitest, build, lint, `/verify`; unit and screen tests follow the new behaviour.
4. Video lengths: cause found with evidence; the fix goes through the owner of that data.

## Log

- 2026-12-19 baseline run, decisions above.
- 2026-12-19 rebuilt (commits 1941824e, 9f353bc3 on top of persona-data 70d461c6). `ux-scenarios`
  grew to ten scenarios (S7 video view and back to the same line, S8 save, leave part-way, come
  back, S9 between fields, S10 saved and profile), 25 touches, run at 390x844 light and dark,
  360x640, 320x568 and 430x932 dark.

## After the rebuild (fixture route)

| run | findings |
|---|---|
| 390x844 light | 0 |
| 390x844 dark | 0 |
| 360x640 light | 0 |
| 430x932 dark | 0 |
| 320x568 light | 3 ROOM: with the player open the text has 281 px (49 % of the screen) |

The ROOM finding stays: a 16:9 player across a 320 px wide, 568 px high screen leaves that much.

Measures at 390x844: cover 9 pieces of text (was 28), headline at 13 % of the height and the
largest text; saturated pixels 0.04 % (was 4.7 %); text contrast 12.4:1 (was 17.9:1); the first
sentence of a brief at 29 % of the height (was 39 %); a source mark 12x11 px drawn, 46x47 px
touched (was a 68x21 px box); reach of 25 touches: 16 easy, 8 stretch, 1 hard (a source mark
that happened to be near the top of the text).

Found by the scenarios and fixed on the way: a brief was counted as read after its first two
paragraphs (S8: left at 40 % it showed as read); the cover did not follow the reader after a
brief; a brief reopened at its top.

## Video lengths

- Cause (verified in source): r67 `_add_published` looked the length up in today's candidates
  only, while selection has used the six-day pool since 12-03. Fixed in the runner, installed as
  R880 (ledger: req.auto 2026-12-19 01:29:03, install ok, replay 52 pages, no regression). Applies
  from the next run.
- Pages already published: order T129 queued to the agent (videos[] only, from the stored
  candidates, through brief_insert).

## Open

- Real phones (iPhone Safari, Android Chrome) not checked; all runs are headless Chromium.
- The persona-add form of PR #1815 is not in the edition profile yet (the profile lists the
  server's options, the reader's own included).
- T129 result; the share of videos with a length after the 12-19 17:05 run.

## 2026-12-19 02:10 stg (commit 9f353bc3, build index-BeQs-MtU.js)

- Deploy run 50341835326 green; staging E2E 12 passed (edition spec included); `ed-stg` all pass
  (CLS 0, stills drawn 2 ms after a brief opens, the played sentence 14 px under the player).
- `ux-scenarios` on stg with a real sign-in: 1 finding, a source mark whose touch area was 31 px
  wide (two marks side by side shared the room). Fixed: paired marks stand 26 px apart, every
  mark is touched over at least 44x47 px. All 132 marks of the eight fixture briefs measured:
  smallest touch area 44x47, none starts a line by itself (the last word and its marks are kept
  on one line; 5 did before), 3 pairs of touch areas overlap (marks of two short sentences next
  to each other).
- Video lengths on stg: T129 failed (the agent cannot read outside its clone). Done instead with
  the runner's republish of the published pages, which rebuilds a page from its stored spec and
  attaches the video fields again (now from the pool, R880): T130 one field first (12-19 health,
  1 of 6 -> 6 of 6, headline unchanged), then T131 (12-19) and T132 (12-17). Outbox: 33/33 and
  41/41 videos with a length; stg serves all eight briefs with every length.

## 2026-12-19 02:40 stg (commit 5ed1fe71, build index-Cb7E3c2O.js)

- Deploy run 50347206308 green (staging E2E included). `ed-stg` all pass. `ux-scenarios` on stg
  with a real sign-in: 0 findings (25 touches: 17 easy, 7 stretch, 1 hard = a source mark near the
  top of the text). A brief left 1205 px down reopened at 1205 px and its cover says so.
- With the lengths filled, every stg cover writes them, e.g. "영상 4편 · 1시간 35분을 3분에
  읽습니다"; layout clean at the five sizes on all eight covers.

## Next in the loop

1. The persona-add form in the edition profile (hook: useBriefPersona().custom), decided by a
   scenario run of its own (add, pick sources per field, remove, limit reached).
2. After the 12-19 17:05 run: share of videos with a length in the new pages (outbox).
3. Real phones: needs James (iPhone Safari, Android Chrome).

## 2026-12-19 persona of the reader's own (scenario P)

Built in the edition profile on the hook of PR #1815 (`useBriefPersona().custom`), decided by a
scenario of its own (`ux-persona`: make, choose views per field, use, remove, limit; 390x844,
360x640, 320x568 dark; 8 touches each): 0 findings.

- The profile lists the server's personas; the reader's own say so and carry a remove button.
- "내 맞춤 만들기" opens a screen of its own: the name first (16 px field, so an iPhone does not
  zoom), eight rows with the three views side by side (each at least 88x44 px at 320 px wide),
  the bar at the bottom says how many fields were changed and holds the make button.
- Removing asks once. The scenario log showed the confirming button under the same finger place
  as the first touch (344,385 twice): a double touch would have removed it. Cancel now sits
  there and the confirming button is one place to the left (296,385).
- At the limit the add row is replaced by a line that says how many there can be.

Not covered: the hook gives no sign when making fails (the screen just stays); the real API on
stg was not exercised for add and remove (it writes account data).

## 2026-12-19 03:20 stg (commit befaeca9, build index-C8ftf37P.js)

- Deploy run 50352866889 green; `ed-stg` all pass; `ux-scenarios` on stg 0 findings.
- Profile on stg (read-only look, James's account): the three shared personas, 일반 in use, the
  add row says 5 more can be made; the form opens with 8 fields x 3 views, no label clipped, no
  page error. Nothing was made or removed.
- Seen there: the server gives the fields in its own order and under their full labels
  (기술/개발, 학습/교육, 건강/피트니스, ...), not the order and names of the app's other screens.
  Fixed locally (commit after this note, not deployed yet): `personaRows` puts the rows in the
  app's field order under the app's names and still sends the server's cell back.
