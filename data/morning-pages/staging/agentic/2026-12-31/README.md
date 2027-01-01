# Morning pages — staging seed, 2026-12-31, `agentic` persona

The eight page JSON files here are the staging seed for 2026-12-31, one per goal cell
(`기술/개발`, `비즈니스/커리어`, `재테크/투자`, `학습/교육`, `건강/피트니스`,
`인간관계/커뮤니티`, `창작/예술`, `라이프스타일/여행`).

- Source: the 2026-12-31 Agentic Coding mandalart brief, converted with
  `scripts/morning-pages/from-mandalart.ts` (PR #1818). Video ids, titles, channels and
  `useful_for` come from the public YouTube videos the brief collected; every page passes
  `validatePage` (`src/modules/morning-feed/pages.ts`).
- Owner: the staging `agentic` persona owner,
  `morningCards.personaOwners.agentic = 3d3d5754-d677-5f32-b374-bc05497f6539`
  (`charts/insighta/environments/staging.yaml`).
- Load: the `Morning pages staging import` workflow
  (`.github/workflows/morning-pages-stg-import.yml`, workflow_dispatch only). Its default
  is a preview (`write=false`); re-run with `write=true` to upsert into staging
  `public.morning_pages`.
- Staging only. Never point `STG_DIRECT_URL` at production.
