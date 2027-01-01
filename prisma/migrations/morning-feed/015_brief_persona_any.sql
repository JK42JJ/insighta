-- Brief persona ids are data (2026-12-18): a persona is added by configuration
-- (MORNING_BRIEF_PERSONA_OWNERS / MORNING_BRIEF_PERSONA_LABELS, src/config/morning-cards.ts), so the
-- check on morning_brief_persona.persona no longer names two values (012). It now takes any id of
-- the form the config accepts (BRIEF_PERSONA_ID_PATTERN) except 'general' (general = no row).
-- Idempotent: the old check is replaced only while its definition is still the list of 012.
-- Existing rows ('independent', 'company') satisfy the new check; no row is touched.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.morning_brief_persona'::regclass
       AND conname = 'morning_brief_persona_persona_check'
       AND pg_get_constraintdef(oid) NOT LIKE '%general%'
  ) THEN
    ALTER TABLE public.morning_brief_persona
      DROP CONSTRAINT morning_brief_persona_persona_check;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.morning_brief_persona'::regclass
       AND conname = 'morning_brief_persona_persona_check'
  ) THEN
    ALTER TABLE public.morning_brief_persona
      ADD CONSTRAINT morning_brief_persona_persona_check
      CHECK (persona ~ '^[a-z][a-z0-9_-]{0,15}$' AND persona <> 'general');
  END IF;
END $$;

-- Write paths: unchanged (src/modules/morning-feed/brief-persona.ts saveBriefPersona; the route
-- refuses an id outside the configured list before it gets here).
-- Rollback (only while no row holds a third id):
--   ALTER TABLE public.morning_brief_persona DROP CONSTRAINT morning_brief_persona_persona_check;
--   ALTER TABLE public.morning_brief_persona ADD CONSTRAINT morning_brief_persona_persona_check
--     CHECK (persona IN ('independent', 'company'));
NOTIFY pgrst, 'reload schema';
