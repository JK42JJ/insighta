#!/usr/bin/env bash
# ============================================================================
# apply-custom-sql.sh — Idempotent raw SQL runner (LEVEL-3 Hard Rule automation)
# ============================================================================
# Context: `prisma db push` silent-fails on Supabase auth-owned tables, dropping
# ALL new public tables without error. CLAUDE.md LEVEL-3 Hard Rule mandates
# feature-namespace raw SQL DDL under prisma/migrations/<ns>/NNN_*.sql with
# previously-manual psql application. This script automates that step under
# a strict allowlist of files verified idempotent at CP421.
#
# Idempotency contract: every listed file MUST use IF EXISTS / IF NOT EXISTS /
# CREATE OR REPLACE / ON CONFLICT DO NOTHING patterns. Adding a non-idempotent
# file will fail every subsequent deploy.
#
# Required env:
#   DIRECT_URL       — Supabase DIRECT connection URL (NOT pooler; needs DDL).
#
# Optional env:
#   SKIP_SQL_FILES   — space-separated list of allowlist paths to skip for
#                      this run. Used as emergency escape hatch when a specific
#                      file needs temporary disable without reverting the PR.
#                      Example (workflow_dispatch input or repo variable):
#                        SKIP_SQL_FILES="prisma/migrations/ontology/009_backfill_edges.sql"
#                      or to skip multiple:
#                        SKIP_SQL_FILES="prisma/migrations/ontology/009_backfill_edges.sql prisma/migrations/ontology/011_drop_edge_triggers.sql"
#                      Paths must match APPLY_FILES entries exactly.
#
# Safety:
#   - ON_ERROR_STOP=1 — first SQL error halts the script (no partial pass).
#   - statement_timeout=180000 (3 min) — 009 cold-run margin at current scale.
#   - verify-db-tables.js (subsequent step) remains the final safety net.
# ============================================================================

set -euo pipefail

if [ -z "${DIRECT_URL:-}" ]; then
  echo "::error::DIRECT_URL not set"
  exit 1
fi

# Strict allowlist (relative to repo root). Order matters — dependency first.
# CP421 probe verified every file is safe to re-run against current prod state.
#
# NOTE: 009_backfill_edges.sql — intentionally excluded at CP421.
#   CP421 read-only prod probe (breakdown of ontology.edges by src/tgt node
#   type) showed Query 1/2/3 of 009 would insert ~25k new CONTAINS / PLACED_IN
#   edges on first run (Query 4 alone is already pre-applied as ~103k
#   sector→topic edges). That is a scope + runtime (+5–15s) + side-effect
#   expansion beyond this PR's objective (deploy automation +
#   mandala_create_timings). 009 also happens to be untracked today; a later
#   PR can `git add` it and re-include after an edge-ownership policy review
#   (Lever A+ aftermath) confirms the backfill is desired.
APPLY_FILES=(
  "prisma/migrations/ontology/006_graph_functions.sql"
  "prisma/migrations/ontology/011_drop_edge_triggers.sql"
  "prisma/migrations/ontology/012_drop_goal_topic_node_triggers.sql"
  "prisma/migrations/ontology/013_drop_trg_structural_edges_level.sql"
  "prisma/migrations/ontology/014_fix_trigger_seq_scans.sql"
  "prisma/migrations/ontology/016_mentions_similar_to_relation_types.sql"
  "prisma/migrations/ontology/017_fix_sync_mandala_seqscan.sql"
  "prisma/migrations/ontology/020_ontology_conversations.sql"
  # User context: object types user_context/format/channel + relations WANTS/AVOIDS/JUDGED.
  # Dictionary INSERT ... ON CONFLICT (code) DO NOTHING -- idempotent.
  "prisma/migrations/ontology/021_user_context_types.sql"
  "prisma/migrations/youtube/001_youtube_cache_epochs.sql"
  "prisma/migrations/error-events/001_create_error_events.sql"
  "prisma/migrations/mandala-timings/001_create_table.sql"
  "prisma/migrations/video_chunk_embeddings/001_create_table.sql"
  "prisma/migrations/video_rich_summaries/001_add_user_id.sql"
  "prisma/migrations/wizard-precompute/001_table.sql"
  "prisma/migrations/pipeline-events/001_create_pipeline_events.sql"
  "prisma/migrations/note_documents/001_create_table.sql"
  "prisma/migrations/video_pool/001_add_tsvector_gin_index.sql"
  # The v2.1 brief data model. The DDL shipped with #1632 but never reached
  # this allowlist, so `prisma db push` silently dropped all eighteen tables
  # on Supabase and the deploy's own table check failed the release. The file
  # is idempotent -- every table, index and trigger is IF NOT EXISTS or
  # CREATE OR REPLACE -- so it is safe on every deploy.
  "prisma/migrations/newsletter-v2/001_nl_core.sql"
  "prisma/migrations/discover-traces/001_create_video_discover_traces.sql"
  "prisma/migrations/billing/001_billing_subscriptions.sql"
  "prisma/migrations/billing/002_billing_events.sql"
  "prisma/migrations/system-settings/001_system_settings.sql"
  "prisma/migrations/video_pool/002_add_ivfflat_index.sql"
  # Mobile morning cards (PRD #1788): one row per swipe judgment. CREATE ... IF NOT EXISTS -- idempotent.
  "prisma/migrations/morning-cards/001_morning_card_judgments.sql"
  # Morning feed (오늘의 픽): annotation table + 3 judgment columns. IF NOT EXISTS -- idempotent.
  "prisma/migrations/morning-feed/001_morning_feed.sql"
  # Morning feed: third verdict "pass". DROP/ADD CONSTRAINT -- idempotent.
  "prisma/migrations/morning-feed/002_pass_verdict.sql"
  # Morning feed: card info items + watch progress. IF NOT EXISTS -- idempotent.
  "prisma/migrations/morning-feed/003_card_info_watch.sql"
  # Morning feed: watch-screen daily batches + judgment surface column. IF NOT EXISTS -- idempotent.
  "prisma/migrations/morning-feed/004_watch_batches.sql"
  # Morning feed: read-only pages per (user, cell, date); imported by script only. IF NOT EXISTS -- idempotent.
  "prisma/migrations/morning-feed/005_pages.sql"
  "prisma/migrations/morning-feed/006_virtual_day.sql"
  # Morning feed: brief feedback per (viewer, cell, date) + append-only usage events. IF NOT EXISTS -- idempotent.
  "prisma/migrations/morning-feed/007_brief_feedback.sql"
  "prisma/migrations/morning-feed/008_usage_events.sql"
  # Morning feed: comments sent from the app (append-only, RLS on, no policy). IF NOT EXISTS -- idempotent.
  "prisma/migrations/morning-feed/009_app_feedback.sql"
  # Morning feed: withdrawn briefs -- hidden_at / hidden_reason on morning_pages. ADD COLUMN IF NOT EXISTS -- idempotent.
  "prisma/migrations/morning-feed/009_pages_hidden.sql"
  # anon/authenticated lose every access to the morning tables (no policy; the API is the owner)
  "prisma/migrations/morning-feed/010_rls.sql"
  # Brief behaviour events (nullable columns) and sentence concepts (D1). Additive, idempotent.
  "prisma/migrations/morning-feed/011_brief_events.sql"
  # Brief persona per reader (no row = general; RLS on, no policy). IF NOT EXISTS -- idempotent.
  "prisma/migrations/morning-feed/012_brief_persona.sql"
  # The runner's counts per brief (nullable jsonb, home number picture). IF NOT EXISTS -- idempotent.
  "prisma/migrations/morning-feed/013_pages_funnel.sql"
  # Headlines a reader saved from the home (one row per reader, cell, date; RLS on, no policy). Idempotent.
  "prisma/migrations/morning-feed/014_headline_saves.sql"
  # Brief persona ids are data: the persona check takes any config-shaped id except 'general'. Idempotent.
  "prisma/migrations/morning-feed/015_brief_persona_any.sql"
  # Personas a reader adds for themselves (new table; RLS on, no policy). IF NOT EXISTS -- idempotent.
  "prisma/migrations/morning-feed/016_brief_user_personas.sql"
  # Per-mandala learner context column (nullable jsonb, no reader/writer yet). IF NOT EXISTS -- idempotent.
  "prisma/migrations/mandala-context/001_context.sql"
  "prisma/migrations/mandala_embeddings/001_add_ivfflat_index.sql"
  # CP462+ Issue #649 — Card preference signal (heart/archive/delete) +
  # mandala_relevance_pct 0-100 single fit score. Both files use
  # IF NOT EXISTS / DO $$ EXCEPTION duplicate_object NULL — idempotent
  # re-application is safe.
  "prisma/migrations/card-interactions/001_create_table.sql"
  # CP489 Phase 2+3 — add 'surfaced' value to card_signal enum so
  # add-cards can record per-mandala "shown but not picked" history
  # for reuse-priority scoring on subsequent searches. ADD VALUE IF
  # NOT EXISTS — idempotent.
  "prisma/migrations/card-interactions/002_add_surfaced_signal.sql"
  "prisma/migrations/rich-summary-v2/005_mandala_relevance_pct.sql"
  # CP474 — v2 regen gate based on transcript_used (boolean). ADD COLUMN
  # IF NOT EXISTS + idempotent backfill (WHERE transcript_used = false).
  "prisma/migrations/rich-summary-v2/006_add_transcript_used.sql"
  # CP499+ score pipeline (A-2 통합 스키마). 001 = user_mandalas.volatility
  # (merged-gen 1-line judgement, flag-gated writes). 002 = pre-placement
  # relevance gate cache (video x mandala), inert until consumer PRs.
  # Both ADD COLUMN/CREATE TABLE IF NOT EXISTS — idempotent.
  "prisma/migrations/score-pipeline/001_add_user_mandalas_volatility.sql"
  "prisma/migrations/score-pipeline/002_video_mandala_relevance.sql"
  # Book-index track — segment-level relevance sidecar of video_mandala_relevance
  # (PK video_id+mandala_id+segment_idx). CREATE TABLE IF NOT EXISTS + CHECK
  # constraints — idempotent. Inert until the slidegen gate / fill job consume it.
  "prisma/migrations/bookindex/001_video_mandala_segment_relevance.sql"
  # P3 Stage 2 (CP513) — display-only relevance_pct on recommendation_cache for
  # the "관련도순" grid sort. ADD COLUMN IF NOT EXISTS — idempotent. Must apply
  # before the new Prisma client selects the column (CP499+ LEVEL-3).
  "prisma/migrations/rec-cache-relevance/001_add_columns.sql"
  # CP466 — Add Cards Phase 1 (surfacing). `surfaced_at` column + partial
  # index on user_video_states for Layer 1 Coverage dedup. ADD COLUMN IF
  # NOT EXISTS / CREATE INDEX IF NOT EXISTS — idempotent.
  "prisma/migrations/add-cards/001_user_video_states_surfacing_cols.sql"
  # CP474 — Promote auto-added + Heart-pinned rows to user-owned
  # (auto_added=false). Cleans up 120 historical rows that misrepresent
  # their origin; idempotent (subsequent runs match 0 rows).
  "prisma/migrations/user-video-states-cleanup/001_promote_pinned_auto_added.sql"
  # CP474 — youtube_videos 14 missing fields from videos.list. ADD COLUMN
  # IF NOT EXISTS — idempotent.
  "prisma/migrations/youtube-metadata-completeness/001_add_columns.sql"
  # CP488 — Search Quality Overhaul (D11 measurement oracle + D8 backlog +
  # D5 user_curated source documentation). All 3 files use
  # CREATE TABLE/COLUMN/INDEX IF NOT EXISTS + ON CONFLICT DO NOTHING +
  # DO $$ guarded FK creation — fully idempotent.
  "prisma/migrations/search-quality-overhaul/001_algo_versions_catalog.sql"
  "prisma/migrations/search-quality-overhaul/002_trace_run_mandala_cols.sql"
  "prisma/migrations/search-quality-overhaul/003_surfaced_at_user_curated.sql"
  # CP488 FLAG sub-PR — seed v0-pre-cp488 + update v1-current with explicit
  # boolean flags so admin can toggle the 3 CP488 hardenings on/off.
  "prisma/migrations/search-quality-overhaul/004_v0_pre_cp488_seed.sql"
  # CP488+ (2026-05-26) — video_pool.depth_level + companion columns for
  # search-time difficulty filtering. ADD COLUMN IF NOT EXISTS +
  # CREATE INDEX IF NOT EXISTS — fully idempotent.
  "prisma/migrations/video-pool-depth-level/001_add_columns.sql"
  # CP488+ (2026-05-27) — v2 Quality Audit Phase 1 MVP. 3 tables wrapped
  # in BEGIN/COMMIT, every CREATE TABLE / CREATE INDEX uses IF NOT EXISTS
  # — re-application safely no-ops. Default OFF behaviourally
  # (V2_QUALITY_AUDIT_ENABLED=false), so empty tables on prod until
  # operator flips the flag.
  "prisma/migrations/v2-quality-audit/001_create_audit_tables.sql"
  # CP489 (2026-05-28) — center_goal embedding cache (level=0) partial
  # unique index. Enables ON CONFLICT in
  # src/modules/mandala/center-goal-embedding.ts so concurrent add-cards
  # calls race-safely upsert one level=0 row per mandala. CREATE UNIQUE
  # INDEX IF NOT EXISTS — idempotent.
  "prisma/migrations/center-goal-cache/001_partial_unique_level0.sql"
  # CP489 (2026-05-29) — cell_index regression trigger demote escape.
  # 001 (PR #676) blocked EVERY cell_index >= 0 -> -1 to stop the bookmark
  # loss incident. 002 adds the explicit-demote escape clause (NEW
  # level_id='scratchpad' AND mandala_id IS NULL), restoring legitimate
  # scratchpad/delete moves. CREATE OR REPLACE FUNCTION — atomic swap,
  # idempotent. 001 is not in this allowlist because it was applied
  # before this script existed; new deploys re-apply 002 on top of
  # whatever 001 left in prod, which is fine because 002 is a
  # function-body swap that keeps the same trigger row binding.
  "prisma/migrations/user-video-states-guards/002_allow_intentional_scratchpad_move.sql"
  # CP489 (2026-05-29) — youtube_videos title + channel_title HTML
  # entity decode at DB boundary. CREATE OR REPLACE FUNCTION x2 +
  # DROP TRIGGER IF EXISTS + CREATE TRIGGER + bounded UPDATE backfill
  # (WHERE title/channel_title LIKE '%&%'). The backfill is idempotent
  # because the decode function is a no-op on already-decoded text.
  "prisma/migrations/youtube-videos-decode-entities/001_decode_entities.sql"
  # ⑤ snapshot track — figure snapshot cache (video_id, ts_sec, kind). CREATE
  # TABLE IF NOT EXISTS + CHECK constraint — idempotent. Inert until the
  # get-or-extract endpoint / slidegen consume it.
  "prisma/migrations/snapshot/001_video_figure_snapshots.sql"
  # ③ deck UI scaffold — one slide deck per mandala. CREATE TABLE IF NOT
  # EXISTS — idempotent. Drives the FE 없음/생성중/완료+링크 button state.
  "prisma/migrations/slide-decks/001_create_table.sql"
  # Observability Phase 1 — search_trace + search_trace_candidate trail log
  # tables (per-request + per-candidate). CREATE TABLE IF NOT EXISTS +
  # CREATE INDEX IF NOT EXISTS + NOTIFY pgrst — fully idempotent. Inert until
  # SEARCH_TRACE_ENABLED flips on and the v5 emission (STEP 3) writes rows.
  "prisma/migrations/search-trace/001_create_search_trace.sql"
  # Observability Phase 2-B — search_metrics_daily (5-axis daily rollup).
  # CREATE TABLE/INDEX IF NOT EXISTS + NOTIFY pgrst — idempotent. Inert until the
  # rollup job (daily boss.schedule) writes a row.
  "prisma/migrations/search-metrics/001_create_search_metrics_daily.sql"
  # Global search (⌘K) Phase 1 — pg_trgm + 3 GIN trigram indexes for ILIKE
  # substring search (yv.title / yv.channel_title / vrs.one_liner). CREATE
  # EXTENSION/INDEX IF NOT EXISTS — fully idempotent. Perf-only (no schema
  # change); inert until /api/v1/search is called.
  "prisma/migrations/global-search/001_pg_trgm_indexes.sql"
  "prisma/migrations/channel-blocklist/001_create_channel_blocklist.sql"
  # Search redesign R24 — video_domain_fit_cache (per-mandala domain-fit
  # verdict cache for SERVE-edge enforce). CREATE TABLE/INDEX IF NOT EXISTS —
  # fully idempotent. Inert (never read or written) until
  # DOMAIN_FIT_SERVE_ENFORCE flips on.
  "prisma/migrations/domain-fit-serve-cache/001_create_video_domain_fit_cache.sql"
  # Closed-beta application inbox (2026-07-08) — CREATE TABLE IF NOT EXISTS, idempotent.
  "prisma/migrations/beta/001_beta_applications.sql"
  "prisma/migrations/beta/002_add_goal.sql"
  # In-app 새소식 (2026-07-15/16) — 001 created the table (was applied manually,
  # now tracked here); 002 adds banner kind/event_at/cta columns; 003 seeds the
  # two launch notices. All CREATE/ALTER ... IF NOT EXISTS + INSERT ... WHERE NOT
  # EXISTS — fully idempotent.
  "prisma/migrations/app-notices/001_create_app_notices.sql"
  "prisma/migrations/app-notices/002_add_kind_cta.sql"
  "prisma/migrations/app-notices/003_seed_beta_notices.sql"
  "prisma/migrations/app-notices/004_align_cta_urls.sql"
  # Growth Hub curation (2026-07-16 / 2026-07-20). Weekly personalized curation:
  # 001 = curation_subscriptions + curation_items (feed, applied manually at CP521,
  # now tracked here). 002 = curation_interest_profile (async YouTube interest vector)
  # + curation_proposals (append-only reinforcement log). All CREATE TABLE/INDEX
  # IF NOT EXISTS + NOTIFY pgrst — fully idempotent.
  "prisma/migrations/curation/001_create_curation_tables.sql"
  "prisma/migrations/curation/002_curation_personalization.sql"
  # 2026-08-03 weekly-novelty follow-up: deactivate legacy same-user same-topic
  # duplicate subscriptions + partial unique backstop. UPDATE no-ops once clean;
  # index guarded by IF NOT EXISTS — idempotent.
  "prisma/migrations/curation/003_dedupe_subscriptions_unique.sql"
  # curation-watched (2026-07-21): watched_at derived-only column for lineup row
  # meta (M/N listened / weekly complete). ADD COLUMN IF NOT EXISTS = idempotent.
  "prisma/migrations/curation-watched/001_watched_at.sql"
  # Measurement record (shadow mode) — candidate_features per-candidate feature
  # log, 30d TTL. CREATE TABLE/INDEX IF NOT EXISTS + NOTIFY pgrst — idempotent.
  # Inert until MEASUREMENT_RECORD_ENABLED flips on.
  "prisma/migrations/measurement-record/001_create_candidate_features.sql"
)

SKIP_FILES=" ${SKIP_SQL_FILES:-} "

# Every file here re-runs on every deploy, and most of them contain ALTER TABLE
# or DROP TRIGGER, which take ACCESS EXCLUSIVE. That lock is not just slow to
# get on a busy table -- while it is *queued*, PostgreSQL holds every new reader
# behind it. So a statement that waits also stops the table being read.
#
# With statement_timeout alone that wait could last three minutes. On
# 2026-08-20 it did: 011_drop_edge_triggers.sql, whose triggers were dropped at
# CP416 and which is now a pure no-op, sat three minutes on
# user_mandala_levels (20,483 rows) and failed the deploy. The deploys where it
# succeeded are the ones worth worrying about -- the table was stalled and
# nothing recorded it.
#
# lock_timeout bounds the waiting rather than the statement. A DDL that cannot
# have the table promptly gives it up instead of forming a queue behind itself.
LOCK_TIMEOUT_MS="${SQL_LOCK_TIMEOUT_MS:-5000}"
LOCK_RETRIES="${SQL_LOCK_RETRIES:-3}"
LOCK_RETRY_SLEEP="${SQL_LOCK_RETRY_SLEEP:-10}"
export PGOPTIONS="-c statement_timeout=180000 -c lock_timeout=${LOCK_TIMEOUT_MS}"

# Retry is for contention only. A file that fails for any other reason fails the
# deploy on the first try, because re-running a statement that raised a real
# error just raises it again more slowly.
apply_one() {
  local f="$1" attempt=1 out rc
  while :; do
    out=$(psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f "$f" 2>&1)
    rc=$?
    printf '%s\n' "$out"
    [ $rc -eq 0 ] && return 0
    if ! printf '%s' "$out" | grep -q "canceling statement due to lock timeout"; then
      return $rc
    fi
    if [ "$attempt" -ge "$LOCK_RETRIES" ]; then
      echo "::error::$f could not take its lock in $LOCK_RETRIES attempts."
      echo "::error::Something is holding the table. This is contention, not a broken migration."
      return $rc
    fi
    echo "::warning::$f lost a lock race (attempt $attempt/$LOCK_RETRIES); retrying in ${LOCK_RETRY_SLEEP}s"
    attempt=$((attempt + 1))
    sleep "$LOCK_RETRY_SLEEP"
  done
}

for f in "${APPLY_FILES[@]}"; do
  if [[ "$SKIP_FILES" == *" $f "* ]]; then
    echo "::warning::Skipping $f (matched SKIP_SQL_FILES)"
    continue
  fi
  if [ ! -f "$f" ]; then
    echo "::error::Missing SQL file: $f"
    exit 1
  fi
  echo "::group::Applying $f"
  apply_one "$f"
  rc=$?
  echo "::endgroup::"
  [ $rc -eq 0 ] || exit $rc
done

echo "Custom SQL migrations applied (${#APPLY_FILES[@]} files in allowlist)."
