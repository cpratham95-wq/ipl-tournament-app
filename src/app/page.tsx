"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { SetupBanner } from "@/components/SetupBanner";
import { formatDbError } from "@/lib/errors";
import { fetchHomeDashboard } from "@/lib/home-dashboard";
import { cricketStandings, footballStandings } from "@/lib/standings";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import type { NrrInnings } from "@/lib/cricket-rules";
import type { FootballGoal, Match, Team } from "@/lib/types";
import { useSeason } from "@/hooks/useSeason";

export default function HomePage() {
  const { season, loading: seasonLoading } = useSeason();
  const [teams, setTeams] = useState<Team[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [goals, setGoals] = useState<FootballGoal[]>([]);
  const [innings, setInnings] = useState<NrrInnings[]>([]);
  const [squadSizes, setSquadSizes] = useState<Map<string, number>>(new Map());
  const [loadErr, setLoadErr] = useState<string | null>(null);

  const seasonId = season?.id;

  useEffect(() => {
    if (!seasonId || !isSupabaseConfigured()) return;
    const sid: string = seasonId;
    const supabase = getSupabase();

    async function load() {
      try {
        const data = await fetchHomeDashboard(sid);
        setTeams(data.teams);
        setMatches(data.matches);
        setGoals(data.goals);
        setInnings(data.innings);
        setSquadSizes(data.squadSizes);
        setLoadErr(null);
      } catch (e) {
        setLoadErr(formatDbError(e));
      }
    }
    load();

    const channel = supabase
      .channel("home")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "matches" },
        () => load()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "football_goals" },
        () => load()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [seasonId]);

  const live = matches.filter((m) => m.status === "live");
  const fb = footballStandings(teams, matches, goals);
  const cr = cricketStandings(
    teams,
    matches,
    innings,
    (m, t) => squadSizes.get(`${m}:${t}`) ?? 11
  );

  return (
    <div>
      <SetupBanner />
      <h1 className="text-2xl font-bold">Standings</h1>
      <p className="mt-1 text-sm text-[var(--muted)]">
        Share this page — updates live during matches.
      </p>

      {(loadErr || seasonLoading) && (
        <p className="mt-4 text-sm text-[var(--muted)]">
          {loadErr ?? "Loading…"}
        </p>
      )}

      {live.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-[var(--accent)]">
            Live now
          </h2>
          <div className="flex flex-col gap-2">
            {live.map((m) => (
              <Link
                key={m.id}
                href={`/matches/${m.id}`}
                className="card flex items-center justify-between border-[var(--accent)]/30"
              >
                <span className="capitalize">{m.sport}</span>
                <span className="text-sm">Week {m.week_number} →</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="mt-8">
        <h2 className="mb-3 flex items-center gap-2 font-semibold">
          <span className="h-2 w-2 rounded-full bg-[var(--football)]" />
          Football
        </h2>
        {fb.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">No teams yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-[var(--muted)]">
              <tr>
                <th className="pb-2">Team</th>
                <th>P</th>
                <th>W</th>
                <th>GF</th>
                <th>GA</th>
                <th className="text-right">Pts</th>
              </tr>
            </thead>
            <tbody>
              {fb.map((r) => (
                <tr key={r.team_id} className="border-t border-white/5">
                  <td className="py-2 font-medium">{r.team_name}</td>
                  <td>{r.played}</td>
                  <td>{r.won}</td>
                  <td>{r.goals_for}</td>
                  <td>{r.goals_against}</td>
                  <td className="text-right font-bold">{r.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="mt-8">
        <h2 className="mb-3 flex items-center gap-2 font-semibold">
          <span className="h-2 w-2 rounded-full bg-[var(--cricket)]" />
          Cricket
        </h2>
        {cr.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">No teams yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-[var(--muted)]">
              <tr>
                <th className="pb-2">Team</th>
                <th>P</th>
                <th>W</th>
                <th>L</th>
                <th>T</th>
                <th>NRR</th>
                <th className="text-right">Pts</th>
              </tr>
            </thead>
            <tbody>
              {cr.map((r) => (
                <tr key={r.team_id} className="border-t border-white/5">
                  <td className="py-2 font-medium">{r.team_name}</td>
                  <td>{r.played}</td>
                  <td>{r.won}</td>
                  <td>{r.lost}</td>
                  <td>{r.tied}</td>
                  <td className="tabular-nums">
                    {r.nrr === null ? "—" : `${r.nrr >= 0 ? "+" : ""}${r.nrr.toFixed(2)}`}
                  </td>
                  <td className="text-right font-bold">{r.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <Link
        href="/matches"
        className="tap-target mt-8 block w-full bg-[var(--surface-2)] text-center"
      >
        All matches
      </Link>
    </div>
  );
}