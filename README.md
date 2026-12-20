# Tournament Hub

Mobile-first web app for a multi-week **cricket + football** tournament: live scoring, batting/bowling cards, goals/assists, standings, and shareable links.

## Stack

- **Next.js 15** (App Router)
- **Supabase** (Postgres + Realtime)
- Deploy on **Vercel** (or Netlify / Cloudflare Pages)

## Setup

### 1. Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and paste the contents of `supabase/schema-idempotent.sql`, then run it.  
   (Use this file if you already tried `schema.sql` and see errors like `type "sport_type" already exists`.)
3. Copy **Project URL** and **anon public** key from **Settings → API**.

### 2. Environment

```bash
cp .env.example .env.local
```

Edit `.env.local`:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SCORER_PIN` — only people with this PIN can open scoring / team setup

### 3. Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Run fully local (no Supabase account)

Requires Docker and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started).

```bash
supabase start          # first run pulls Docker images; applies supabase/migrations/*
supabase status -o env  # shows API_URL and ANON_KEY
```

Create `.env.local` with the local values:

```
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY from supabase status>
SCORER_PIN=2025
```

Then `npm run dev`. Supabase Studio (table editor) is at http://127.0.0.1:54323.

- `supabase db reset` — wipe local data and re-apply migrations.
- `supabase stop` — stop the containers (data is kept; `--no-backup` discards it).
- `supabase/migrations/` holds the same SQL as `schema-idempotent.sql` + `migration-cricket-v2.sql`; keep them in sync if you change the schema.

## Usage flow

1. **Teams** (`/setup`, scorer PIN) — create season, teams, players (paste bulk names supported).
2. **Matches** (`/matches`, scorer PIN) — add weekly cricket/football fixtures.
3. **Score** (`/scorer` or match page) — unlock with PIN, confirm **squads** (absent players toggled off), then log live.
4. **Home** (`/`) — public standings + live matches; share this URL with everyone.

### Cricket scoring

- Start innings → pick striker, non-striker, bowler from today’s squad.
- Tap **+0…+6**, **Wicket**, **Wide +1**, **Swap**, **Change bowler**.
- Batting and bowling tables update in Supabase (spectators see changes on refresh/realtime).
- **End innings** twice, then the app marks the match complete and updates the points table.

### Football scoring

- Pick scoring team → **Goal** → scorer → optional assist.
- **Undo last** / **End match** sets winner from goals.

### Cricket scoring (updated)

- **Undo last** reverses the previous ball/event (requires `migration-cricket-v2.sql`).
- **No ball** — penalty + runs off the bat; run out on no ball supported.
- **Wicket** — bowled, caught (fielder), run out (0–3 runs then out), retire hurt (no extra ball, no wicket).
- After **6 legal balls**, strike swaps and you are prompted to pick the next bowler.
- **Players** in the nav — season stats per player.

Run once in Supabase SQL Editor: `supabase/migration-cricket-v2.sql`

### Cricket rules (turf)

- **Overs per innings** — set in *Match settings & late players* on the scoring screen; can change
  until innings 2 starts (late players → more overs). Innings ends automatically when overs run out,
  the side is all out, or the target is reached (scoring stops; tap **End innings** or **Undo**).
- **All out** = squad size − 1 (no last man standing). **Late players** can be added to the squad at any time.
- **Overs per bowler** — match setting (default 1). No bowler bowls two overs in a row.
- **Wide** = 1 run, re-bowled, not a ball faced. **No ball** = 1 run + **free hit** (only a run out on a free hit;
  it carries over wides/no balls). A no ball counts as a ball faced.
- **Dismissals** — bowled, caught (pick the bowler for c & b), stumped, hit wicket, run out (asks which end),
  retired hurt (can come back), retired out. No byes, leg byes or LBW.
- **Tie** — choose a **super over** (1 over, 2 wickets each; tied again → shared) or **share points**.
- **Points** — win 2, tie 1 each, loss 0. Standings tie-break on **net run rate** (all-out sides charged full overs).

### Fast scoring (one request per ball)

Each scoring tap (runs, wide, no ball, wicket, retire hurt, undo) is a single Postgres function call
that updates batter, bowler, innings and the undo log in one transaction and returns the scorecard.

**Before deploying this code**, run once in Supabase SQL Editor:
`supabase/migrations/20250101000002_cricket_scoring_rpc.sql` (safe to re-run).
If the app is deployed first, scoring taps fail with "Could not find the function".

## Deploy (Vercel)

### One-time

1. **Git** (from `D:\Projects\IPL`):
   ```bash
   git init
   git add .
   git commit -m "Tournament app"
   ```
   Create an empty repo on GitHub, then:
   ```bash
   git remote add origin https://github.com/YOUR_USER/YOUR_REPO.git
   git branch -M main
   git push -u origin main
   ```
   (Do not commit `.env.local` — it is gitignored.)

2. **Vercel**: [vercel.com](https://vercel.com) → **Add New** → **Project** → import your GitHub repo.
   - Framework: **Next.js** (auto-detected)
   - Root directory: `.`
   - Deploy once with defaults (it will fail or show “not configured” until env is set).

3. **Environment variables** (Project → **Settings** → **Environment Variables**). Add for **Production**, **Preview**, and **Development**:

   | Name | Value |
   |------|--------|
   | `NEXT_PUBLIC_SUPABASE_URL` | Same as local |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Same as local |
   | `SCORER_PIN` | Your secret PIN (not `1234` in prod) |

4. **Redeploy**: **Deployments** → ⋯ on latest → **Redeploy** (so the build picks up env vars).

5. **Share** the `https://your-app.vercel.app` link — same Supabase data as local, so teams/matches carry over.

### After code changes

Push to `main`; Vercel redeploys automatically.

## Reset data / change teams (not final roster)

All live data is in **Supabase**, not on Vercel.

### Clear matches & scores (keep teams & players)

Supabase → **SQL Editor** → run the **(A)** section in `supabase/reset-tournament.sql` (the five `delete from …` lines for goals, cricket tables, squads, matches).

Then create matches again in the app.

### Change team names or delete a team

The app only **adds** teams/players under **Teams** (`/setup` + scorer PIN).

| Task | Where |
|------|--------|
| **Rename team** | Supabase → **Table Editor** → `teams` → edit `name` |
| **Rename player** | `players` → edit `name` |
| **Remove player** | Delete row in `players` |
| **Remove team** | Run match reset **(A)** first, then delete row in `teams` (players cascade) |
| **New teams from scratch** | Run full reset **(B)** in `reset-tournament.sql`, then use **Create season** / add teams in the app |

### New season (optional)

Either run reset **(B)** + delete `seasons` rows in SQL, or keep one season and only reset matches with **(A)**.

## Security notes

- Scorer PIN is checked server-side; viewers can read all data via Supabase anon key (intended for a friendly tournament).
- For stricter write access, tighten Supabase RLS and add Supabase Auth for scorers only.