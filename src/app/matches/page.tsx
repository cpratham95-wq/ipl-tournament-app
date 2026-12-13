"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { SetupBanner } from "@/components/SetupBanner";
import { ScorerPinGate } from "@/components/ScorerPinGate";
import { useSeason } from "@/hooks/useSeason";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import type { Match, Sport, Team } from "@/lib/types";

function NewMatchButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="tap-target bg-[var(--accent)] px-4 text-sm text-black"
    >
      + New
    </button>
  );
}

export default function MatchesPage() {
  const { season } = useSeason();
  const [teams, setTeams] = useState<Team[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [week, setWeek] = useState(1);
  const [sport, setSport] = useState<Sport>("cricket");
  const [teamA, setTeamA] = useState("");
  const [teamB, setTeamB] = useState("");
  const [showForm, setShowForm] = useState(false);

  const teamName = (id: string) =>
    teams.find((t) => t.id === id)?.name ?? "…";

  const load = useCallback(async () => {
    if (!season || !isSupabaseConfigured()) return;
    const supabase = getSupabase();
    const [t, m] = await Promise.all([
      supabase.from("teams").select("*").eq("season_id", season.id),
      supabase
        .from("matches")
        .select("*")
        .eq("season_id", season.id)
        .order("week_number", { ascending: false })
        .order("created_at", { ascending: false }),
    ]);
    if (!t.error) setTeams(t.data ?? []);
    if (!m.error) setMatches(m.data ?? []);
  }, [season]);

  useEffect(() => {
    if (teams.length === 2) {
      setTeamA(teams[0].id);
      setTeamB(teams[1].id);
    }
  }, [teams]);

  useEffect(() => {
    load();
    if (!season || !isSupabaseConfigured()) return;
    const supabase = getSupabase();
    const ch = supabase
      .channel("matches-list")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "matches" },
        () => load()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [season, load]);

  async function createMatch(e: React.FormEvent) {
    e.preventDefault();
    if (!season || !teamA || !teamB || teamA === teamB) return;
    const supabase = getSupabase();
    await supabase.from("matches").insert({
      season_id: season.id,
      week_number: week,
      sport,
      team_a_id: teamA,
      team_b_id: teamB,
      status: "scheduled",
    });
    setShowForm(false);
    load();
  }

  const statusColor = (s: string) =>
    s === "live"
      ? "text-[var(--accent)]"
      : s === "completed"
        ? "text-[var(--muted)]"
        : "text-white";

  return (
    <div>
      <SetupBanner />
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Matches</h1>
        <ScorerPinGate>
          <NewMatchButton onClick={() => setShowForm((v) => !v)} />
        </ScorerPinGate>
      </div>

      {showForm && season && (
        <ScorerPinGate>
          <form onSubmit={createMatch} className="card mt-4 flex flex-col gap-3">
            <label className="text-sm text-[var(--muted)]">Week</label>
            <input
              type="number"
              min={1}
              value={week}
              onChange={(e) => setWeek(Number(e.target.value))}
              className="rounded-xl border border-white/15 bg-[var(--surface-2)] px-3 py-2"
            />
            <p className="text-sm text-[var(--muted)]">Sport</p>
            <div className="flex gap-2">
              {(["cricket", "football"] as Sport[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSport(s)}
                  className={`tap-target flex-1 capitalize ${
                    sport === s
                      ? s === "cricket"
                        ? "bg-[var(--cricket)] text-black"
                        : "bg-[var(--football)] text-white"
                      : "bg-[var(--surface-2)]"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
            <select
              value={teamA}
              onChange={(e) => setTeamA(e.target.value)}
              className="rounded-xl border border-white/15 bg-[var(--surface-2)] px-3 py-2"
              required
            >
              <option value="">Team A</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <select
              value={teamB}
              onChange={(e) => setTeamB(e.target.value)}
              className="rounded-xl border border-white/15 bg-[var(--surface-2)] px-3 py-2"
              required
            >
              <option value="">Team B</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="tap-target bg-[var(--accent)] text-black"
            >
              Create match
            </button>
          </form>
        </ScorerPinGate>
      )}

      <ul className="mt-6 flex flex-col gap-2">
        {matches.map((m) => (
          <li key={m.id}>
            <Link href={`/matches/${m.id}`} className="card block">
              <div className="flex justify-between text-xs uppercase text-[var(--muted)]">
                <span className="capitalize">{m.sport}</span>
                <span>Week {m.week_number}</span>
              </div>
              <p className="mt-1 font-semibold">
                {teamName(m.team_a_id)} vs {teamName(m.team_b_id)}
              </p>
              <p className={`mt-1 text-sm capitalize ${statusColor(m.status)}`}>
                {m.status}
              </p>
            </Link>
          </li>
        ))}
        {matches.length === 0 && (
          <p className="text-sm text-[var(--muted)]">No matches yet.</p>
        )}
      </ul>
    </div>
  );
}