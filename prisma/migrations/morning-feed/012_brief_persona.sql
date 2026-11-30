-- Brief persona per reader (decision 2026-11-30). Additive and idempotent; no existing row is touched.
-- No row = general (the shared owner's briefs). persona = which persona owner
-- (MORNING_BRIEF_PERSONA_OWNERS) the reader reads in the persona cells; source = who set it
-- ('self' = the reader in the account sheet, 'suggested' = reserved for a suggestion later).
CREATE TABLE IF NOT EXISTS public.morning_brief_persona (
  user_id    uuid         PRIMARY KEY,
  persona    varchar(16)  NOT NULL,
  source     varchar(16)  NOT NULL DEFAULT 'self',
  updated_at timestamptz  NOT NULL DEFAULT now()
);

-- Apart from CREATE TABLE: `prisma db push` runs first and makes the table without checks.
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.morning_brief_persona'::regclass
       AND conname = 'morning_brief_persona_persona_check'
  ) THEN
    ALTER TABLE public.morning_brief_persona
      ADD CONSTRAINT morning_brief_persona_persona_check
      CHECK (persona IN ('independent', 'company'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.morning_brief_persona'::regclass
       AND conname = 'morning_brief_persona_source_check'
  ) THEN
    ALTER TABLE public.morning_brief_persona
      ADD CONSTRAINT morning_brief_persona_source_check
      CHECK (source IN ('self', 'suggested'));
  END IF;
END $$;

-- Same rule as 010/011: no policy, no anon/authenticated access; the API connects as the owner.
ALTER TABLE public.morning_brief_persona ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.morning_brief_persona FROM anon, authenticated;

-- Write paths (grep the table name in src):
--   morning_brief_persona  src/modules/morning-feed/brief-persona.ts saveBriefPersona (upsert, and
--                          DELETE for 'general'), reachable only from PUT /morning-feed/persona.
-- Rollback: DROP TABLE public.morning_brief_persona; (readers then read the shared owner again)
NOTIFY pgrst, 'reload schema';
