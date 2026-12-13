"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSeason } from "@/hooks/useSeason";
import { buildPlayerStats } from "@/lib/player-stats";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import type {
  CricketBatting,
  CricketBowling,
  FootballGoal,
  Match,
  Player,
  Team,
} from "@/lib/types";

export default function PlayersPage() {
  const { season } = useSeason();
  const [rows, setRows] = useState<
    ReturnType<typeof buildPlayerStats>[]
  >([]);

  useEffect(() => {
    if (!season || !isSupabaseConfigured()) return;
    const sid = season.id;
    const supabase = getSupabase();

    async function load() {
      const { data: teams } = await supabase
        .from("teams")
        .select("*")
        .eq("season_id", sid);
      const teamIds = (teams ?? []).map((t) => t.id);
      if (teamIds.length === 0) return;

      const { data: players } = await supabase
        .from("players")
        .select("*")
        .in("team_id", teamIds);
      const { data: matches } = await supabase
        .from("matches")
        .select("*")
        .eq("season_id", sid);
      const mlist = (matches ?? []) as Match[];
      const mids = mlist.map((m) => m.id);

      const { data: innings } = await supabase
        .from("cricket_innings")
        .select("id, match_id")
        .in("match_id", mids.length ? mids : ["00000000-0000-0000-0000-000000000000"]);
      const innIds = (innings ?? []).map((i) => i.id);
      const inningsByMatch = new Map<string, { id: string }[]>();
      for (const i of innings ?? []) {
        const list = inningsByMatch.get(i.match_id) ?? [];
        list.push({ id: i.id });
        inningsByMatch.set(i.match_id, list);
      }

      const [bat, bowl, goals] = await Promise.all([
        innIds.length
          ? supabase.from("cricket_batting").select("*").in("innings_id", innIds)
          : Promise.resolve({ data: [] as CricketBatting[] }),
        innIds.length
          ? supabase.from("cricket_bowling").select("*").in("innings_id", innIds)
          : Promise.resolve({ data: [] as CricketBowling[] }),
        mids.length
          ? supabase.from("football_goals").select("*").in("match_id", mids)
          : Promise.resolve({ data: [] as FootballGoal[] }),
      ]);

      const teamById = Object.fromEntries(
        (teams ?? []).map((t) => [t.id, t as Team])
      );
      const stats = (players ?? []).map((p) =>
        buildPlayerStats(
          p as Player,
          teamById[p.team_id],
          mlist,
          inningsByMatch,
          (bat.data ?? []) as CricketBatting[],
          (bowl.data ?? []) as CricketBowling[],
          (goals.data ?? []) as FootballGoal[]
        )
      );
      stats.sort(
        (a, b) =>
          b.totals.runs + b.totals.goals * 25 - (a.totals.runs + a.totals.goals * 25)
      );
      setRows(stats);
    }
    load();
  }, [season]);

  return (
    <div>
      <h1 className="text-2xl font-bold">Players</h1>
      <p className="mt-1 text-sm text-[var(--muted)]">
        Tap a name for full cricket & football stats.
      </p>
      <ul className="mt-6 flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.player.id}>
            <Link href={`/players/${r.player.id}`} className="card block">
              <p className="font-semibold">{r.player.name}</p>
              <p className="text-xs text-[var(--muted)]">{r.team?.name}</p>
              <p className="mt-1 text-sm">
                {r.totals.runs > 0 && <span>{r.totals.runs} runs · </span>}
                {r.totals.wickets > 0 && (
                  <span>{r.totals.wickets} wkts · </span>
                )}
                {r.totals.goals > 0 && (
                  <span>
                    {r.totals.goals}G {r.totals.assists}A
                  </span>
                )}
                {!r.totals.runs &&
                  !r.totals.wickets &&
                  !r.totals.goals && (
                    <span className="text-[var(--muted)]">No games yet</span>
                  )}
              </p>
            </Link>
          </li>
        ))}
        {rows.length === 0 && (
          <p className="text-sm text-[var(--muted)]">No players yet.</p>
        )}
      </ul>
    </div>
  );
}