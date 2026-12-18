-- Personas a reader adds for themselves (2026-12-18). One row per added persona.
-- slug: the persona id stored in morning_brief_persona.persona when the reader reads with it
--   (same shape as a configured id; "u-" + 10 hex, made by the server).
-- sources: {"<goal cell label>": "<base persona id>"}; a cell not in it reads the general brief.
-- RLS on with no policy: read and written only by the API (service role). Idempotent.
CREATE TABLE IF NOT EXISTS public.morning_brief_user_personas (
  id         uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid         NOT NULL,
  slug       varchar(16)  NOT NULL,
  label      varchar(20)  NOT NULL,
  sources    jsonb        NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT morning_brief_user_personas_user_slug_key UNIQUE (user_id, slug),
  CONSTRAINT morning_brief_user_personas_slug_check CHECK (slug ~ '^u-[0-9a-f]{10}$'),
  CONSTRAINT morning_brief_user_personas_label_check CHECK (char_length(label) BETWEEN 1 AND 20)
);

ALTER TABLE public.morning_brief_user_personas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.morning_brief_user_personas FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
