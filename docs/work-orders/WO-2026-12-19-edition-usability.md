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

## 2026-12-19 11:30 James: three findings (scenario Q, R, A)

1. The blank part of the first screen reads as unfinished.
2. Going from one brief to the next is unnatural and inconvenient.
3. Going from one persona to another should be natural; now it is hard or not found.
Order of importance he gave: the scenarios first, then the finish of the design (the bar: would
this be among the hundred best-selling apps of a store; the answer has to be yes).

Baseline (build 19c67049, fixture route):

| scenario | measured |
|---|---|
| Q first screen | between the facts and the button nothing is drawn for 361 px of 844 (43 %); 194 px of 640 (30 %); 429 px of 932 (46 %) |
| R next brief | after the touch the next brief's text is there in the first frame: no motion, same place, same bar; no sideways move in a brief; the way back goes to a cover, not to the brief before |
| A next persona | from the first screen: menu 나, then a row (2 touches, the second in the upper half); the whole page is then loaded again and opens at the first unread field, not the field the reader was on |

Decisions:

1. One screen per field, not a cover and a brief: the field's page starts with the headline and the
   text follows on the same page. Nothing is opened; reading is scrolling. The first screen is
   the headline, what the brief was made from (the videos' stills) and the start of the text.
2. The fields are side by side: a sideways move of the finger goes to the next field anywhere in
   the text (the browser's own snap scrolling). The bar's next and the block at the end of a text
   do the same move. Every page keeps its own place.
3. The personas are a row on the first screen of every field, and the other ones are offered
   again at the end of a text. A change keeps the reader on the field and at the app: only the
   briefs are read again, the page is not loaded again.
4. Finish: the menu has pictures, a touch answers, the menu gives its room to the text while the
   reader moves down.

restated (verification):

1. Q: on the first screen of every field at 390x844, 360x640, 430x932 and 320x568 no band taller
   than 15 % of the screen is empty above the bar.
2. R: the next field is reached by one sideways move from any place in a text and by one touch
   in the lower part; the move is drawn over several frames; going back sideways shows the field
   before at the place it was left.
3. A: from the first screen one touch changes the persona; the field on screen stays; no
   document load; the fields whose brief differs show the new headline; a brief read under one
   persona is not shown as read when the other persona's brief differs.
4. The ten earlier scenarios still raise nothing (ux-scenarios rewritten for the new flow),
   ed-check and ed-stg pass, tsc, vitest, build, hardcode audit, /verify.

More from James while this was built (2026-12-19, all taken in):

- A reader has to be able to read a day's briefs of every persona on, without a stop, and to go
  straight to any place wanted.
- No word a reader does not use ("판" as in "오늘 판 끝").
- A reader keeps a headline and also one sentence of a brief; what is kept is what the reader
  writes a report, a short video or a post from (today's, the week's, the month's); later it is
  to go on the graph layer. Shared with the other session; kept in memory.
- The design reads as a wireframe, far from a product that is sold.

### Result (fixture route, `ux-flow`: 29 touches per run, four sizes)

| run | findings |
|---|---|
| 390x844 light | 0 |
| 360x640 light | 0 |
| 430x932 dark | 0 |
| 320x568 light | 0 |

| scenario | before | after |
|---|---|---|
| Q first screen | 30-46 % of the screen empty | largest empty band 3-5 %; headline, the stills of the brief's videos and 2 (320x568) to 7 (430x932) lines of the text |
| R next field | text swapped in one frame, no sideways move | a sideways move of the finger anywhere in a text; the bar's next drawn at 18-21 places of the move; going back shows the field at the place it was left (523 px = 523 px) |
| A next persona | 2 touches, the page loaded again, the field lost | 1 touch at the top of a page or after a text, 2 touches from the middle of a text (bar, lower part); 0 document loads; the field stays; about 370 ms on the fixture |
| C one persona after another | the day ended after the last field | after the last field the bar and the block name the next persona and go to its first field |
| D straight to a place | index -> cover -> read | 3 touches from reading to any field of another persona (menu, persona, row) |
| L a sentence | not there | a touch on a sentence offers keep and copy in the lower part; kept sentences are marked in the text, listed under saved by span (today, 7, 30 days, all), copied as text with headline and video address, and open at the sentence |

Performance on a 4x slower CPU: layout shift 0.0000 on load with briefs 700 ms late and on a
persona change; frames of the sideways move, of the text and of the bar's next p95 17 ms, none
over 50 ms.

How it is built: `EditionArticle` is a field's page ('page') or a brief by itself ('push');
`EditionApp` holds the pages in the snap scroller; `useBriefPersona(reload)` takes a reload that
answers with a promise and then keeps the app (`EditionLive` reads the home and the brief of the
field on screen again and draws the app again on that field and screen); the read record keeps
the start of the headline read, so another persona's brief of the same field and day is not
shown as read; kept sentences are in localStorage (`insighta-edition-lines`).

The finish: the stills of a brief's videos at its top (one large, two beside it), a colour per
field (badge, marks, place in the bar), surfaces with a soft shadow, filled chips, a next button
that looks like one, menu pictures, a still per row of the index.

Not done / not verified:

- Kept sentences are on the device only: no server store, so they do not follow the reader to
  another phone and cannot go on the graph layer yet. Needs a table and routes (backend).
- brief_open is now sent when the reader goes on from a field's first screen (48 px), not on a
  button: the funnel numbers before and after this build are not comparable one to one.
- Real phones not checked; the persona change against the real server is checked after deploy.
- No drawing was added for empty states (James asked for an opinion; answered: not on the
  pages, only for empty states, later).

## 2026-12-19 12:55 stg (commit cf02061f, build index-LdDXVgFp.js)

- Runs 50435582534 (7d2b8529) and 50437702555 (cf02061f): every deploy step and the smoke check
  green; the staging E2E job failed both times on `tests/stg/edition.spec.ts`, each time a fault
  of the spec, not of the app: (1) it still asked for the headline in the top quarter after the
  stills were put above it; (2) it touched a sentence by a corner of its box, which for a
  sentence over several lines is the sentence before; (3) it used the menu while the menu had
  given its room to the text. Fixed in the spec and run from here against stg: 1 passed.
- `stg-flow` with a real sign-in on cf02061f: all pass. Layout shift on load 0 (0.07 on
  7d2b8529: the row of personas arrived after the pages; its room is held now). A sideways move
  shows the next field and back shows the first at 499 px; the real player docks with the
  sentence under it; a real change of persona (일반 -> 회사에서 일하기) took 754 ms, kept the
  field, loaded no document and showed eight other headlines; put back to 일반. A kept sentence
  is marked, listed under saved and was let go again.
- The backend change of PR #1816 (a persona keeps its own page of the day before until the page
  of the day arrives) is in this build, merged as c0a65c15; its redeclared day constant was
  replaced by the shared one (cf02061f): backend tsc clean, 13 suites / 167 tests.

## 2026-12-19 13:30 James: a persona has to read as a person

His words, in short: the personas do not read as personas at all; the app has a logo, use it; a
colour per field is good; at the last field (08) the button to the next persona looks like the
button to a next field, so the change of persona is not noticed; draw a persona as a simple face
(like the existing figure, but not as it is: the face seen close, told apart by a prop, the
expression, saturation and colour); the names "독립해서 일하기 / 회사에서 일하기" are hard, a
person is easier (취준생, 창업가, 수험생, 여행가, 작가 ...), in a structure that takes any.

Decisions:

1. A persona is drawn as a face (`PersonaFace`): the head of the app's figure seen close, on a
   round ground of its own colour, with one thing worn (cap, glasses, headset, headband, beret,
   sun hat, bun) and an expression. The look comes from `personaLook(id, name)`: the three known
   personas as drawn for them, any other from a word of its name (수험 -> headband, 여행 -> sun hat,
   작가 -> beret, 개발 -> headset, ...) or else from its id, always the same for the same persona.
   A persona the server adds or a reader makes needs no drawing and no change of the app.
2. Where a persona is named it is with its face: the row at a page's top (face and name), the bar,
   the sheet, after a text, the index, the profile.
3. After the last field the next person is not drawn like a field: the bar's button carries the
   face on a light ground (a field's button is dark with its number), the block after the text
   is a card with the face at 64 px and "<name>의 눈으로 이어 읽기". While the briefs of the
   person chosen are read, that face is shown over the dimmed pages.
4. The words speak of people: "누구의 눈으로 읽을까요", "<name>의 눈으로 읽습니다",
   "직접 만들기" (the example names in the form: 수험생, 여행가, 작가).
5. Names: the other session renamed the built-in ones (independent -> 창업가, company -> 직장인;
   general stays 일반, James's own word of 12-01, asked of him separately) and added a fourth on
   stg by settings (agentic, "AI 개발자"). Merged as 03935c07.
6. The app's logo (`BrandLogo`) is at the top of a page, drawn for a dark ground in dark mode.

Checked on the fixture route (the fixture has the fourth persona and one of the reader's own):
`ux-flow` 0 findings at the four sizes, `ux-persona` 0 findings at three; on a short screen
(height under 700 px) the people stand in one line so that two lines of the text stay on the
first screen; layout shift 0 on load and on a change; frames p95 17 ms on a 4x slower CPU.

## 2026-12-19 14:10 James: the finish and one way to the personas

His words, in short: the row of marks in the bar is a mock-up's style; the menu's pictures should
be larger and understood without a word; the end of the text and the menu run into each other, a
soft edge as on Medium would show the border and that the text goes on; is the row of faces at
the top the best there is; the top's personas, the bar's button and the profile's persona menu
do not agree with one another (the scenarios were not checked as a whole); a date stands twice
on one screen.

Decisions:

1. One way to the personas. Who is read as is written the same way wherever it stands: the face
   and "<name>의 눈으로" with the other faces beside it (`WhoRow`: a page's top, the index, the
   profile) and the face with the name in the bar. Each of them opens the same people to choose
   from (`ViewSheet`): large faces, as one picks who is watching. Making a person and removing
   one (after 편집, asked once, cancel where the finger is) are in that sheet only; the profile's
   own list is gone.
2. The bar says where the reader is with the number and a filled track (`Progress`), not a row
   of marks.
3. The menu is four pictures of 26 px without words (the words stay for a screen reader); the
   one shown is filled.
4. Over the bars of the reading screen the text goes out softly (44 px), so the border is seen
   and that the text goes on.
5. A brief's day is written only when it is not today ("12.17 목 발행"); the top writes today.

Checked on the fixture route: `ux-flow` 0 findings at the four sizes (31 touches), `ux-persona`
0 findings at three (make, use, edit, remove asked once, limit), layout shift under 0.01,
frames p95 17 ms on a 4x slower CPU.

## 2026-12-19 17:30 faces drawn with an image model (interim, James: "우선 차선책으로 적용")

James asked for the pictures to be made in the ego lite browser with an image model. Three
sheets were made (centred; large and set to the lower right; the same in a quieter editorial
hand). He chose the second: the head large, set to the lower right of its round ground and cut
by it, which makes the face larger in the same frame. A second sheet in that hand added six
more. The twelve were cut out with a transparent ground, their rims cleaned, and written as
216 px webp files of 9-11 KB (`frontend/public/edition-faces/`).

- `personaFace(id, name)`: general, independent, company and agentic keep their own face; a
  persona a reader makes gets the face a word of its name asks for (수험 -> student, 여행 ->
  traveler, 작가 -> writer, 취준 -> jobseeker, 부모 -> parent, 투자 -> investor, 가게 -> chef,
  은퇴 -> retiree); any other gets one of the eight others, the same every time.
- `PersonaFace` draws the picture in a frame of its size; the drawn-in-code faces are removed.
- Checked on the fixture route: `ux-flow` 0 findings at 390x844, `ux-persona` 0 findings.

Open: the job seeker's face is the weakest of the twelve (its tie is small); the design basis
of the same day (canvas) is not applied yet, this is the faces only.

## 2026-12-19 19:00 James: wording, sheets that follow the finger, the field said in two places

His words, in short: "누구의 눈으로 읽을까요", "개발자의 눈으로" are AI wording; the people's
sheet comes up from below but a move of the finger down does not put it away; the profile at
the lower right should be such a sheet too; "01 기술·개발", "02 비즈니스" take room for little;
the persona could stand at the top, in the middle; the field under the stills ("03 재테크") and
the button at the lower right ("04 학습 >") are apart, which confuses. He asked for the whole
to be judged and improved together.

Decisions (one structure answers them together):

1. The top of today is one line: the app's mark, who is read as in the middle (face and name,
   a touch opens the people), the day. Under it one row names the fields of the day; the one on
   screen is marked in its own colour and the next one stands beside it. Where the reader is
   and where the next touch goes are read in the same place; the badge under the stills and the
   next button under the text are removed, and so is the reading bar. Under the screens there
   is the menu only.
2. Sheets are vaul drawers (the library the app's component set uses for a sheet): they follow
   the finger and a move down puts them away. The people and the reader's own things ("나" in
   the menu) are both such sheets; the profile screen is gone.
3. Words (the writing skill: no figure of speech in place of the plain word): "읽는 사람",
   "고른 사람에게 맞춘 글로 8개 분야를 보여 줍니다", "<name>에게 맞춘 글입니다",
   "<name>에게 맞춘 글 보기", "이 분야의 다른 글", "직접 만든 사람". Recorded in the skill's
   dictionary. A test fails on 눈으로 / 관점 / 맞춤 / 판 anywhere on the screens.
4. The headline is kept or sent beside it at the top of a page and again at the end of a text.
5. A persona may name the fields its own way (the server's `option.cells`, the other session's
   backend change of the same day): the row of fields and the index show those names; what is
   stored and read stays the goal cell.

Checked on the fixture route: `ux-flow` 0 findings at the four sizes (a move down puts both
sheets away; the row of fields marks the field on screen and shows the next beside it; nothing
names the field in a second place), `ux-persona` 0 findings, layout shift 0, frames p95 17 ms.
The top controls (who is read as, the row of fields) are in the upper quarter of the screen:
7 of 34 touches of a run are there. A sideways move of the finger anywhere and the block at
the end of a text remain the ways in the lower part.

## 2026-12-19 21:30 영상 길이 확인 (2026-12-20 브리프 실행)

- 실행 `brief-2026-12-20-170534-c4525d` 종료(21:23 기준 `brief_runner` 프로세스 없음, 원장 마지막 `brief.version` 3건 뒤 설치 기록 R969).
- 발행 5개 분야, outbox 파일 기준 영상 길이(`duration_sec`) 보유: tech 5/5, biz 6/6, fin 6/6, health 5/5, life 5/5 = 27/27.
- 미발행 3개 분야(원장 `published: false`): 학습/교육(독립 검증에서 헤드라인 불일치가 남음), 인간관계/커뮤니티(같은 물음을 4편 이상 다루는 주제 없음), 창작/예술(후보 영상이 모두 유료 광고 표시).
- stg API: `/pages?cell=<분야>&date=2026-12-20` 은 8개 분야 모두 `null` (홈의 `today` = 2026-12-19). 12-20 페이지의 API 값은 날짜가 바뀐 뒤 다시 확인한다.
- stg API 의 12-19 페이지(창작/예술은 12-17): 8개 분야 영상 38편 모두 `duration_sec` 있음.

## 2026-12-19 22:50 페르소나 하위 주제 이름 (stg 7ef79a9a)

- `origin/agent/persona-cell-names`(580bc2a1) 병합. 병합 전 원장에서 설치 R969, R970 `ok` 확인. 검사: 백엔드 tsc, morning-feed 13묶음 168개, 프런트 1,253개, 빌드, hardcode-audit 286, 로컬 응답 200.
- 배포 실행 50491898064 성공(Staging E2E 포함). `GET /persona` 의 `agentic` 옵션에 `cells` 8개 값 확인.
- stg 화면(390x844, AI 개발자로 바꾼 뒤 일반으로 되돌림): 분야 줄 8칸이 하위 주제 이름으로 표시, 줄 높이 44, 가로로 밀어 이동(전체 1173 / 화면 390). 목차 행의 이름도 하위 주제.
- 관찰: 22:45 기준 하위 주제 글이 있는 자리는 2개(아키텍처 · 오케스트레이션, 코딩 에이전트 워크플로). 페르소나 페이지가 없는 자리(컨텍스트 · 메모리 · RAG, MCP · 도구 · 자동화, 로컬 모델 · 파인튜닝, 제품 · 개발자 생산성)는 일반 분야 글(환율, 내신 5등급제, 리더 신뢰, 미니멀 생활)이 하위 주제 이름 아래 표시된다. 평가 · 가드레일, 배포 · 비용 · 관측 자리는 낮에 전달된 옛 글. 하위 주제 글이 채워지면 해소되는지 재확인 필요. 페이지가 없는 날의 자리 처리(일반 글 대신 무엇을 보일지)는 미정.

## 2026-12-20 00:50 영상 길이 확인 (stg API, 12-20 페이지)

- stg API 홈 `today` = 2026-12-20. 12-20 페이지 6개 분야의 영상 모두 `duration_sec` 있음: 기술 5/5, 비즈니스 6/6, 재테크 6/6, 학습 5/5(재실행으로 추가 발행, outbox 에 `brief-2026-12-20-learn.json`), 건강 5/5, 라이프 5/5 = 32/32.
- 12-20 페이지가 없는 분야: 인간관계/커뮤니티(12-19 페이지 4/4), 창작/예술(12-17 페이지 5/5).
- 화면: 분야 줄을 칩 형태로(선 없음), 오늘 글이 아닌 페이지의 날짜 줄을 "오늘 새 글이 없어 12.17 목 글을 보여 줍니다"로 변경(9981dd0c, 배포 실행 50504047141).

## 2026-12-20 03:40 성능·깜빡임 (stg 7a6692dc)

측정 조건: stg 실데이터, 로그인 계정, 390x844, CPU 4배 감속, 4G(지연 150 ms, 내려받기 4 Mbps), 서비스 워커 차단(첫 방문). 스크립트 `scratchpad/stg-perf.mjs`, `stg-water.mjs`, `stg-repeat.mjs`.

| 항목 | d3b95e45 계열(수정 전) | 7a6692dc |
|---|---|---|
| 첫 헤드라인 | 4.65~4.75 s | 4.09~4.15 s (3회) |
| 첫 썸네일 | 5.4 s | 4.22~4.28 s |
| 옆으로 이동 도착 시 첫 썸네일 | 320 px, 도착 후 1280 px 로 교체 | 도착 시 1280 px |
| 페르소나 변경 | 새 페이지가 빈 썸네일 틀로 그려짐 | 썸네일이 있는 상태로 그려짐 |
| 부팅 화면 색 | 어두운 색 → 흰색 → 종이색 | 종이색(기기 밝음/어두움 설정) |
| layout shift / 50 ms 초과 긴 작업(이동 중) | 0 / 0 | 0 / 0 |

- 재방문(HTTP 캐시 있음, 같은 감속 조건): 헤드라인 1.1~1.2 s, 썸네일 동시(수정 전 값은 재지 않음).
- 커밋: 92401de1(앱 코드 시작 시 읽기, 부팅 색, 썸네일 soft-in, 상단 숨김) → 213f31b5(index.html 에서 미리 읽기) → 40399961(head 맨 앞) → 4b9f7be7(미리 받는 썸네일 3장, 화면 코드 preload) → 7a6692dc(화면 코드의 import 까지 preload, 나머지 썸네일은 앱이 그려진 뒤).
- 중간 회귀: 40399961 은 썸네일 24장을 head 에서 요청해 메인 번들이 1 s 늦어짐(헤드라인 5.2~5.4 s). 4b9f7be7 에서 해소.
- 92401de1 배포의 Staging E2E 실패: 스펙이 상단이 숨겨진 상태에서 분야 칩을 눌렀음. 스펙을 새 동작(아래로 읽으면 `ed-top[data-slim]`, 위로 올리면 복귀)에 맞춤.
- 상단(로고 줄 + 분야 줄)은 페이지 위에 겹친 층(`.ed-top`)으로, 아래로 읽는 동안 메뉴와 함께 숨겨짐. 영상이 상단에 재생 중일 때도 숨김.
- 남은 것: 메인 번들 `index-*.js` 667 KB(전송) 가 4G 에서 약 2.8 s 이고 독자 화면도 이것을 기다림. 독자 주소와 무관한 요청(`/api/v1/mandalas/list`, lemon.js, posthog 부가 스크립트, Google Fonts CSS). 실제 폰 미확인.
