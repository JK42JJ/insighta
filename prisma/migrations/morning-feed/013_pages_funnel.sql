-- The runner's counts for a brief (2026-12-02, the home's number picture; approved by James 12-02).
-- funnel = { "seen": <videos the field's searches found, deduplicated> }. Nullable: every earlier
-- page has none. Additive and idempotent; no existing row is touched.
ALTER TABLE public.morning_pages ADD COLUMN IF NOT EXISTS funnel jsonb;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.morning_pages'::regclass
       AND conname = 'morning_pages_funnel_check'
  ) THEN
    ALTER TABLE public.morning_pages
      ADD CONSTRAINT morning_pages_funnel_check
      CHECK (funnel IS NULL OR (jsonb_typeof(funnel) = 'object'
             AND jsonb_typeof(funnel -> 'seen') = 'number'));
  END IF;
END $$;
