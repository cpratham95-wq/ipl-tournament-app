"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { formatOvers, strikeRate } from "@/lib/cricket";
import { useSeason } from "@/hooks/useSeason";
import { buildPlayerStats, type PlayerStats } from "@/lib/player-stats";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import type {
  CricketBatting,
  CricketBowling,
  FootballGoal,
  Match,
  Player,
  Team,
} from "@/lib/types";

export default function PlayerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { season } = useSeason();
  const [stats, setStats] = useState<PlayerStats | null>(null);

  useEffect(() => {
    if (!season || !isSupabaseConfigured()) return;
    const seasonId = season.id;
    const supabase = getSupabase();

    async function load() {
      const { data: player } = await supabase
        .from("players")
        .select("*")
        .eq("id", id)
        .single();
      if (!player) return;
      const { data: team } = await supabase
        .from("teams")
        .select("*")
        .eq("id", player.team_id)
        .single();

      const { data: matches } = await supabase
        .from("matches")
        .select("*")
        .eq("season_id", seasonId);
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

      setStats(
        buildPlayerStats(
          player as Player,
          team as Team,
          mlist,
          inningsByMatch,
          (bat.data ?? []) as CricketBatting[],
          (bowl.data ?? []) as CricketBowling[],
          (goals.data ?? []) as FootballGoal[]
        )
      );
    }
    load();
  }, [id, season]);

  if (!stats) {
    return <p className="text-[var(--muted)]">Loading…</p>;
  }

  const t = stats.totals;

  return (
    <div>
      <Link href="/players" className="text-sm text-[var(--muted)]">
        ← All players
      </Link>
      <h1 className="mt-2 text-2xl font-bold">{stats.player.name}</h1>
      <p className="text-[var(--muted)]">{stats.team?.name}</p>

      <div className="card mt-6 grid grid-cols-2 gap-3 text-center text-sm">
        <div>
          <p className="text-2xl font-bold">{t.runs}</p>
          <p className="text-[var(--muted)]">Runs</p>
        </div>
        <div>
          <p className="text-2xl font-bold">{strikeRate(t.runs, t.balls)}</p>
          <p className="text-[var(--muted)]">SR</p>
        </div>
        <div>
          <p className="text-2xl font-bold">{t.wickets}</p>
          <p className="text-[var(--muted)]">Wickets</p>
        </div>
        <div>
          <p className="text-2xl font-bold">
            {t.goals} / {t.assists}
          </p>
          <p className="text-[var(--muted)]">Goals / Ast</p>
        </div>
      </div>

      {stats.cricketBat.length > 0 && (
        <section className="card mt-4">
          <h2 className="font-semibold">Cricket batting</h2>
          <ul className="mt-2 space-y-2 text-sm">
            {stats.cricketBat.map((b, i) => (
              <li key={i} className="flex justify-between">
                <span>
                  Week {b.week}
                  {b.dismissal && (
                    <span className="text-[var(--muted)]"> · {b.dismissal}</span>
                  )}
                </span>
                <span>
                  {b.runs} ({b.balls})
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {stats.cricketBowl.length > 0 && (
        <section className="card mt-4">
          <h2 className="font-semibold">Cricket bowling</h2>
          <ul className="mt-2 space-y-2 text-sm">
            {stats.cricketBowl.map((b, i) => (
              <li key={i} className="flex justify-between">
                <span>Week {b.week}</span>
                <span>
                  {formatOvers(b.overs)} · {b.runs}/{b.wickets}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {stats.football.length > 0 && (
        <section className="card mt-4">
          <h2 className="font-semibold">Football</h2>
          <ul className="mt-2 space-y-2 text-sm">
            {stats.football.map((f, i) => (
              <li key={i} className="flex justify-between">
                <span>Week {f.week}</span>
                <span>
                  {f.goals}G {f.assists}A
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}