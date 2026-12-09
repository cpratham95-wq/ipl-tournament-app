-- Run in Supabase → SQL Editor when you want a clean slate.
-- Your app URL on Vercel still works; only database data changes.

-- ─────────────────────────────────────────────────────────────
-- A) Clear MATCHES & SCORES only (keep season, teams, players)
--    Use this before a rehearsal or to redo a match day.
-- ─────────────────────────────────────────────────────────────
delete from football_goals;
delete from cricket_bowling;
delete from cricket_batting;
delete from cricket_innings;
delete from match_squads;
delete from matches;

-- ─────────────────────────────────────────────────────────────
-- B) Full reset (also remove teams & players; keeps season row)
--    Uncomment the block below INSTEAD of stopping after (A).
-- ─────────────────────────────────────────────────────────────
-- delete from football_goals;
-- delete from cricket_bowling;
-- delete from cricket_batting;
-- delete from cricket_innings;
-- delete from match_squads;
-- delete from matches;
-- delete from players;
-- delete from teams;

-- ─────────────────────────────────────────────────────────────
-- C) Brand-new season name (optional)
-- ─────────────────────────────────────────────────────────────
-- update seasons set name = 'Inspecity Premier League 2026' where id = (
--   select id from seasons order by created_at desc limit 1
-- );
-- -- Or delete all seasons and create again in the app:
-- delete from football_goals;
-- delete from cricket_bowling;
-- delete from cricket_batting;
-- delete from cricket_innings;
-- delete from match_squads;
-- delete from matches;
-- delete from players;
-- delete from teams;
-- delete from seasons;