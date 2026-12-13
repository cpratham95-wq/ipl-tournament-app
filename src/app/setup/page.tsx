"use client";

import { useCallback, useEffect, useState } from "react";
import { SetupBanner } from "@/components/SetupBanner";
import { ScorerPinGate } from "@/components/ScorerPinGate";
import { useSeason } from "@/hooks/useSeason";
import { formatDbError } from "@/lib/errors";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import type { Player, Team } from "@/lib/types";
import { TournamentBackupPanel } from "@/components/TournamentBackupPanel";

export default function SetupPage() {
  return (
    <ScorerPinGate>
      <SetupContent />
    </ScorerPinGate>
  );
}

function SetupContent() {
  const { season, ensureSeason, refresh } = useSeason();
  const [teams, setTeams] = useState<Team[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [teamName, setTeamName] = useState("");
  const [playerName, setPlayerName] = useState("");
  const [selectedTeam, setSelectedTeam] = useState<string | null>(null);
  const [seasonName, setSeasonName] = useState("Office Tournament 2026");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    if (!season || !isSupabaseConfigured()) return;
    const supabase = getSupabase();
    const [t, p] = await Promise.all([
      supabase.from("teams").select("*").eq("season_id", season.id).order("name"),
      supabase.from("players").select("*"),
    ]);
    if (!t.error) setTeams(t.data ?? []);
    if (!p.error) {
      const teamIds = new Set((t.data ?? []).map((x) => x.id));
      setPlayers((p.data ?? []).filter((pl) => teamIds.has(pl.team_id)));
    }
  }, [season]);

  useEffect(() => {
    load();
  }, [load]);

  async function initSeason() {
    setBusy(true);
    setMsg("");
    try {
      await ensureSeason(seasonName);
      await refresh();
      setMsg("Season ready.");
    } catch (e) {
      setMsg(formatDbError(e));
    } finally {
      setBusy(false);
    }
  }

  async function addTeam(e: React.FormEvent) {
    e.preventDefault();
    if (!season || !teamName.trim()) return;
    setBusy(true);
    const supabase = getSupabase();
    const { error } = await supabase
      .from("teams")
      .insert({ season_id: season.id, name: teamName.trim() });
    setBusy(false);
    if (error) setMsg(error.message);
    else {
      setTeamName("");
      load();
    }
  }

  async function addPlayer(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTeam || !playerName.trim()) return;
    setBusy(true);
    const supabase = getSupabase();
    const { error } = await supabase
      .from("players")
      .insert({ team_id: selectedTeam, name: playerName.trim() });
    setBusy(false);
    if (error) setMsg(error.message);
    else {
      setPlayerName("");
      load();
    }
  }

  async function bulkPlayers(text: string, teamId: string) {
    const names = text
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (names.length === 0) return;
    setBusy(true);
    const supabase = getSupabase();
    const { error } = await supabase
      .from("players")
      .insert(names.map((name) => ({ team_id: teamId, name })));
    setBusy(false);
    if (error) setMsg(error.message);
    else load();
  }

  return (
    <div>
      <SetupBanner />
      <h1 className="text-2xl font-bold">Teams & players</h1>
      <p className="mt-1 text-sm text-[var(--muted)]">
        Set up once. Pick squads per match when someone is absent.
      </p>

      {!season && (
        <div className="card mt-6">
          <label className="text-sm text-[var(--muted)]">Season name</label>
          <input
            value={seasonName}
            onChange={(e) => setSeasonName(e.target.value)}
            className="mt-1 w-full rounded-xl border border-white/15 bg-[var(--surface-2)] px-3 py-2"
          />
          <button
            type="button"
            disabled={busy || !isSupabaseConfigured()}
            onClick={initSeason}
            className="tap-target mt-3 w-full bg-[var(--accent)] text-black disabled:opacity-50"
          >
            Create season
          </button>
        </div>
      )}

      {season && (
        <>
          <p className="mt-4 text-sm">
            Season: <strong>{season.name}</strong>
          </p>

          <form onSubmit={addTeam} className="card mt-6 flex gap-2">
            <input
              placeholder="New team name"
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              className="flex-1 rounded-xl border border-white/15 bg-[var(--surface-2)] px-3 py-2"
            />
            <button
              type="submit"
              disabled={busy}
              className="tap-target bg-[var(--accent)] px-4 text-black"
            >
              Add
            </button>
          </form>

          <div className="mt-6 flex flex-col gap-4">
            {teams.map((team) => (
              <div key={team.id} className="card">
                <h2 className="font-bold">{team.name}</h2>
                <ul className="mt-2 space-y-1 text-sm text-[var(--muted)]">
                  {players
                    .filter((p) => p.team_id === team.id)
                    .map((p) => (
                      <li key={p.id}>{p.name}</li>
                    ))}
                </ul>
                <form
                  onSubmit={addPlayer}
                  className="mt-3 flex gap-2"
                  onFocus={() => setSelectedTeam(team.id)}
                >
                  <input
                    placeholder="Player name"
                    value={selectedTeam === team.id ? playerName : ""}
                    onChange={(e) => {
                      setSelectedTeam(team.id);
                      setPlayerName(e.target.value);
                    }}
                    className="flex-1 rounded-lg border border-white/10 bg-[var(--surface-2)] px-2 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={busy || selectedTeam !== team.id}
                    className="rounded-lg bg-white/10 px-3 text-sm"
                  >
                    +
                  </button>
                </form>
                <details className="mt-2 text-sm">
                  <summary className="cursor-pointer text-[var(--muted)]">
                    Paste many names
                  </summary>
                  <textarea
                    className="mt-2 w-full rounded-lg border border-white/10 bg-[var(--surface-2)] p-2 text-sm"
                    rows={3}
                    placeholder="One per line or comma-separated"
                    onBlur={(e) => {
                      if (e.target.value.trim()) {
                        bulkPlayers(e.target.value, team.id);
                        e.target.value = "";
                      }
                    }}
                  />
                </details>
              </div>
            ))}
          </div>

          <TournamentBackupPanel
            seasonId={season.id}
            seasonName={season.name}
            onImported={load}
          />
        </>
      )}

      {msg && (
        <p className="mt-4 break-words text-sm text-amber-300" role="alert">
          {msg}
        </p>
      )}
    </div>
  );
}