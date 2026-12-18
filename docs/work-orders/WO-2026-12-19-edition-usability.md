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
