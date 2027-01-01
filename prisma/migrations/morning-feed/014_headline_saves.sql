-- Headlines a reader saved from the home (design v9 bookmark, James 2026-12-04): one row per
-- (reader, cell, seen date) while saved; unsaving deletes the row. Additive and idempotent; no
-- existing row is touched. RLS on with no policy, as every morning table (010_rls.sql): the API
-- connects as the owner.
CREATE TABLE IF NOT EXISTS public.morning_headline_saves (
  user_id    uuid         NOT NULL,
  cell       varchar(50)  NOT NULL,
  seen_date  date         NOT NULL,
  created_at timestamptz  NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, cell, seen_date)
);
ALTER TABLE public.morning_headline_saves ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.morning_headline_saves FROM anon, authenticated;

-- Write paths (grep "morning_headline_saves" src): src/modules/morning-feed/headline-saves.ts
--   setHeadlineSave (INSERT ... ON CONFLICT DO NOTHING / DELETE), reachable only from
--   POST /morning-feed/pages/save. Reads: readHeadlineSaves (GET /morning-feed/pages/saves).
-- Rollback: DROP TABLE public.morning_headline_saves;
NOTIFY pgrst, 'reload schema';
