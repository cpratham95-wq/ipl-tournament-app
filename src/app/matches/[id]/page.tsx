"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { MatchExportPanel } from "@/components/MatchExportPanel";
import { formatOvers, strikeRate, economy } from "@/lib/cricket";
import { isScorerUnlocked } from "@/lib/scorer-session";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import type {
  CricketBatting,
  CricketBowling,
  CricketInnings,
  FootballGoal,
  Match,
  Player,
  Team,
} from "@/lib/types";

export default function MatchDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [match, setMatch] = useState<Match | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [innings, setInnings] = useState<CricketInnings[]>([]);
  const [batting, setBatting] = useState<CricketBatting[]>([]);
  const [bowling, setBowling] = useState<CricketBowling[]>([]);
  const [goals, setGoals] = useState<FootballGoal[]>([]);
  const [scorerOk, setScorerOk] = useState(false);

  useEffect(() => {
    setScorerOk(isScorerUnlocked());
  }, []);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured()) return;
    const supabase = getSupabase();
    const { data: m } = await supabase
      .from("matches")
      .select("*")
      .eq("id", id)
      .single();
    if (!m) return;
    setMatch(m);

    const teamIds = [m.team_a_id, m.team_b_id];
    const { data: t } = await supabase.from("teams").select("*").in("id", teamIds);
    setTeams(t ?? []);

    const { data: pl } = await supabase
      .from("players")
      .select("*")
      .in("team_id", teamIds);
    setPlayers(pl ?? []);

    if (m.sport === "cricket") {
      setGoals([]);
      const { data: inn } = await supabase
        .from("cricket_innings")
        .select("*")
        .eq("match_id", id)
        .order("innings_number");
      setInnings((inn ?? []) as CricketInnings[]);
      const iids = (inn ?? []).map((i) => i.id);
      if (iids.length) {
        const [b, w] = await Promise.all([
          supabase.from("cricket_batting").select("*").in("innings_id", iids),
          supabase.from("cricket_bowling").select("*").in("innings_id", iids),
        ]);
        setBatting((b.data ?? []) as CricketBatting[]);
        setBowling((w.data ?? []) as CricketBowling[]);
      }
    } else {
      setInnings([]);
      setBatting([]);
      setBowling([]);
      const { data: goalRows, error: goalsErr } = await supabase
        .from("football_goals")
        .select("*")
        .eq("match_id", id)
        .order("created_at");
      if (!goalsErr) setGoals(goalRows ?? []);
    }
  }, [id]);

  useEffect(() => {
    load();
    if (!isSupabaseConfigured()) return;
    const supabase = getSupabase();
    const ch = supabase
      .channel(`match-${id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "matches" },
        () => load()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "cricket_innings" },
        () => load()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "football_goals" },
        () => load()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [id, load]);

  if (!match) {
    return <p className="text-[var(--muted)]">Loading match…</p>;
  }

  const teamName = (tid: string) =>
    teams.find((t) => t.id === tid)?.name ?? "Team";
  const playerName = (pid: string) =>
    players.find((p) => p.id === pid)?.name ?? "Player";

  return (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs uppercase text-[var(--muted)]">
            Week {match.week_number} · {match.sport}
          </p>
          <h1 className="text-xl font-bold">
            {teamName(match.team_a_id)} vs {teamName(match.team_b_id)}
          </h1>
          <p className="mt-1 capitalize text-[var(--accent)]">{match.status}</p>
          {match.result_text ? (
            <p className="text-sm font-semibold">{match.result_text}</p>
          ) : (
            match.winner_team_id && (
              <p className="text-sm">
                Winner: <strong>{teamName(match.winner_team_id)}</strong>
              </p>
            )
          )}
          {match.sport === "cricket" && match.overs_limit && (
            <p className="text-xs text-[var(--muted)]">{match.overs_limit} overs a side</p>
          )}
        </div>
        {match.status !== "completed" && (
          <Link
            href={`/matches/${id}/score`}
            className="tap-target shrink-0 bg-[var(--accent)] px-3 text-sm text-black"
          >
            Score
          </Link>
        )}
      </div>

      <MatchExportPanel
        match={match}
        scorerMode={scorerOk}
        onImported={load}
      />

      {match.sport === "football" && (
        <FootballCard
          match={match}
          teamA={teamName(match.team_a_id)}
          teamB={teamName(match.team_b_id)}
          goals={goals}
          playerName={playerName}
        />
      )}

      {match.sport === "cricket" &&
        innings.map((inn) => (
          <div key={inn.id} className="card mt-4">
            <h2 className="font-semibold">
              {inn.innings_number >= 3 ? `Super over ${inn.innings_number - 2}` : `Innings ${inn.innings_number}`}{" "}
              — {teamName(inn.batting_team_id)}
            </h2>
            <p className="text-2xl font-bold">
              {inn.total_runs}/{inn.total_wickets}{" "}
              <span className="text-base font-normal text-[var(--muted)]">
                ({formatOvers(inn.total_overs)} ov)
              </span>
            </p>
            {inn.extras > 0 && (
              <p className="text-xs text-[var(--muted)]">
                Extras {inn.extras} (wd {inn.wides ?? 0}, nb {inn.no_balls ?? 0})
              </p>
            )}
            <table className="mt-4 w-full text-sm">
              <thead className="text-left text-[var(--muted)]">
                <tr>
                  <th>Batter</th>
                  <th>R</th>
                  <th>B</th>
                  <th>SR</th>
                </tr>
              </thead>
              <tbody>
                {batting
                  .filter((b) => b.innings_id === inn.id)
                  .sort((a, b) => a.batting_order - b.batting_order)
                  .map((b) => (
                    <tr key={b.id} className="border-t border-white/5">
                      <td className="py-1">
                        {playerName(b.player_id)}
                        <span className="block text-xs text-[var(--muted)]">
                          {b.dismissal ?? "not out"}
                        </span>
                      </td>
                      <td>{b.runs}</td>
                      <td>{b.balls}</td>
                      <td>{strikeRate(b.runs, b.balls)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <table className="mt-4 w-full text-sm">
              <thead className="text-left text-[var(--muted)]">
                <tr>
                  <th>Bowler</th>
                  <th>O</th>
                  <th>M</th>
                  <th>R</th>
                  <th>W</th>
                  <th>Econ</th>
                </tr>
              </thead>
              <tbody>
                {bowling
                  .filter((b) => b.innings_id === inn.id)
                  .map((b) => (
                    <tr key={b.id} className="border-t border-white/5">
                      <td className="py-1">{playerName(b.player_id)}</td>
                      <td>{formatOvers(b.overs)}</td>
                      <td>{b.maidens}</td>
                      <td>{b.runs_conceded}</td>
                      <td>{b.wickets}</td>
                      <td>{economy(b.runs_conceded, b.overs)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ))}
    </div>
  );
}

function FootballCard({
  goals,
  match,
  teamA,
  teamB,
  playerName,
}: {
  goals: FootballGoal[];
  match: Match;
  teamA: string;
  teamB: string;
  playerName: (id: string) => string;
}) {
  const a = goals.filter((g) => g.team_id === match.team_a_id).length;
  const b = goals.filter((g) => g.team_id === match.team_b_id).length;
  return (
    <div className="card mt-4">
      <p className="text-center text-4xl font-bold">
        {a} – {b}
      </p>
      <p className="text-center text-sm text-[var(--muted)]">
        {teamA} vs {teamB}
      </p>
      <ul className="mt-4 space-y-2 text-sm">
        {goals.map((g) => (
          <li key={g.id}>
            {playerName(g.scorer_player_id)}
            {g.assist_player_id && (
              <span className="text-[var(--muted)]">
                {" "}
                (assist: {playerName(g.assist_player_id)})
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}