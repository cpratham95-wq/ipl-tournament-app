"use client";

import { useState } from "react";
import { formatDbError } from "@/lib/errors";
import {
  downloadMatchFile,
  MATCH_EXPORT_FORMAT,
  parseMatchExport,
  type MatchExportBundle,
} from "@/lib/match-export";
import { importMatchBundle } from "@/lib/match-import";
import { getSupabase } from "@/lib/supabase";
import type {
  CricketBatting,
  CricketBowling,
  CricketInnings,
  FootballGoal,
  Match,
  Player,
} from "@/lib/types";

type Props = {
  match: Match;
  scorerMode?: boolean;
  onImported?: () => void;
};

export async function fetchMatchBundle(
  matchId: string
): Promise<MatchExportBundle> {
  const supabase = getSupabase();
  const { data: match } = await supabase
    .from("matches")
    .select("*")
    .eq("id", matchId)
    .single();
  if (!match) throw new Error("Match not found");

  const { data: squad } = await supabase
    .from("match_squads")
    .select("player_id")
    .eq("match_id", matchId);

  const teamIds = [match.team_a_id, match.team_b_id];
  const { data: players } = await supabase
    .from("players")
    .select("*")
    .in("team_id", teamIds);

  const { data: goals } = await supabase
    .from("football_goals")
    .select("*")
    .eq("match_id", matchId)
    .order("created_at");

  const { data: innings } = await supabase
    .from("cricket_innings")
    .select("*")
    .eq("match_id", matchId)
    .order("innings_number");

  const innIds = (innings ?? []).map((i) => i.id);
  let batting: CricketBatting[] = [];
  let bowling: CricketBowling[] = [];
  if (innIds.length) {
    const [b, w] = await Promise.all([
      supabase.from("cricket_batting").select("*").in("innings_id", innIds),
      supabase.from("cricket_bowling").select("*").in("innings_id", innIds),
    ]);
    batting = (b.data ?? []) as CricketBatting[];
    bowling = (w.data ?? []) as CricketBowling[];
  }

  return {
    format: MATCH_EXPORT_FORMAT,
    exported_at: new Date().toISOString(),
    match: match as Match,
    squad_player_ids: (squad ?? []).map((s) => s.player_id),
    players: (players ?? []) as Player[],
    football_goals: (goals ?? []) as FootballGoal[],
    cricket_innings: (innings ?? []) as CricketInnings[],
    cricket_batting: batting,
    cricket_bowling: bowling,
  };
}

export function MatchExportPanel({ match, scorerMode, onImported }: Props) {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    setStatus("");
    try {
      const bundle = await fetchMatchBundle(match.id);
      downloadMatchFile(
        bundle,
        `match-w${match.week_number}-${match.sport}-${match.id.slice(0, 8)}.txt`
      );
      setStatus("Downloaded.");
    } catch (e) {
      setStatus(formatDbError(e));
    } finally {
      setBusy(false);
    }
  }

  async function onFile(file: File) {
    setBusy(true);
    setStatus("");
    try {
      const text = await file.text();
      const bundle = parseMatchExport(text);
      await importMatchBundle(getSupabase(), match.id, bundle);
      setStatus("Import complete — stats restored.");
      onImported?.();
    } catch (e) {
      setStatus(formatDbError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card mt-4 flex flex-col gap-2 text-sm">
      <p className="font-medium">Match backup (.txt)</p>
      <p className="text-xs text-[var(--muted)]">
        Human-readable summary plus JSON. Re-import on this match page to restore.
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={download}
        className="tap-target bg-[var(--surface-2)]"
      >
        Download statistics
      </button>
      {scorerMode && (
        <label className="tap-target cursor-pointer bg-[var(--surface-2)] text-center">
          Upload statistics
          <input
            type="file"
            accept=".txt,text/plain"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFile(f);
              e.target.value = "";
            }}
          />
        </label>
      )}
      {status && <p className="text-amber-300">{status}</p>}
    </div>
  );
}