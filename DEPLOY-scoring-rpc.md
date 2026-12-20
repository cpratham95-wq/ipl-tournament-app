# Rolling out `scoring-rpc` to production

Vercel deploys the app automatically when this branch is merged to `main`.
**It does not touch the database.** The scoring now runs inside Postgres
functions, so the database migration must be run by hand **before** merging.
If you merge first, every scoring tap fails until the migration is run.

## Steps

### 1. Run the migration on the cloud database (before merging)

1. Open the Supabase dashboard → your project → **SQL Editor** → **New query**.
2. Paste the whole of
   [`supabase/migrations/20250101000002_cricket_scoring_rpc.sql`](supabase/migrations/20250101000002_cricket_scoring_rpc.sql)
   and click **Run**. It should finish with "Success. No rows returned".

Safe to run while the current version is live: it only adds columns and
functions, and the app now on `main` doesn't use anything it replaces. It is
also safe to run more than once.

To check it worked, run this in the SQL Editor. It should list 6 functions:

```sql
select proname from pg_proc
where proname like 'cricket\_%' escape '\'
order by proname;
```

Expected: `cricket_score_dismissal`, `cricket_score_legal_runs`,
`cricket_score_no_ball`, `cricket_score_retire_hurt`, `cricket_score_wide`,
`cricket_undo_last`.

### 2. Push the branch and open the PR

```bash
git push -u origin scoring-rpc
```

Open a PR from `scoring-rpc` into `main`.

The PR also contains the earlier branches this one was built on:
- the Next 16 / ESLint 10 package upgrade
- `AGENTS.md`
- the local Supabase setup

That is expected; one PR covers all of it.

### 3. Check the preview deployment (optional, recommended)

Vercel posts a preview URL on the PR. The preview most likely uses the same
cloud Supabase as production, so test with a **throwaway match**, not a real one:

- [ ] Unlock with the scorer PIN, start scoring, open innings 1.
- [ ] Taps register in well under a second (one request per ball now).
- [ ] Wide, no-ball (FREE HIT badge shows), a wicket on the last ball of an over.
- [ ] **Undo last** reverses the last ball.
- [ ] Open the same match on a second phone: it shows the same score and batters.

Delete the throwaway match afterwards. Its result counts in the standings.

### 4. Merge

Merge the PR. Vercel deploys `main` to production in a couple of minutes.

### 5. After deploying

- [ ] Open a finished match's page: the scorecard still loads.
- [ ] Home page standings show the new **T** (ties) and **NRR** columns.
  Any finished match that ended with no winner now counts as a tie,
  worth 1 point to each side.
- [ ] Match settings on the scoring screen: overs per innings and overs per
  bowler (defaults to 1) can be changed there. The new-match form doesn't
  ask for overs yet.

## If something goes wrong

- **Scoring taps show an error mentioning a missing function** → step 1 was
  skipped or failed. Run the migration; no redeploy needed.
- **Need to roll back the app** → in Vercel, open Deployments, pick the
  previous production deployment and choose **Promote to Production**
  (or revert the merge commit on `main`). The migration can stay: the old
  app works with the new columns.

You can delete this file after the rollout.
