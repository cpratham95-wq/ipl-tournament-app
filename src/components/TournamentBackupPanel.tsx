"use client";

import { useState } from "react";
import { formatDbError } from "@/lib/errors";
import {
  downloadTournamentFile,
  fetchTournamentBundle,
  parseTournamentExport,
} from "@/lib/tournament-export";
import { importTournamentBundle } from "@/lib/tournament-import";
import { getSupabase } from "@/lib/supabase";

type Props = {
  seasonId: string;
  seasonName: string;
  onImported?: () => void;
};

export function TournamentBackupPanel({
  seasonId,
  seasonName,
  onImported,
}: Props) {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    setStatus("");
    try {
      const b = await fetchTournamentBundle(seasonId);
      downloadTournamentFile(
        b,
        `tournament-${seasonName.replace(/\s+/g, "-").toLowerCase()}.txt`
      );
      setStatus("Tournament backup downloaded.");
    } catch (e) {
      setStatus(formatDbError(e));
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    if (
      !confirm(
        "Replace all teams, players, matches and stats in this season with the backup? This cannot be undone."
      )
    ) {
      return;
    }
    setBusy(true);
    setStatus("");
    try {
      const text = await file.text();
      const bundle = parseTournamentExport(text);
      await importTournamentBundle(getSupabase(), seasonId, bundle);
      setStatus("Tournament restored from backup.");
      onImported?.();
    } catch (e) {
      setStatus(formatDbError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card mt-6 flex flex-col gap-2 border border-white/10">
      <p className="font-medium">Full tournament backup</p>
      <p className="text-xs text-[var(--muted)]">
        Teams, player names, all matches and stats. Restore after a database
        clear so IDs stay consistent.
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={download}
        className="tap-target bg-[var(--accent)] text-black"
      >
        Download tournament
      </button>
      <label className="tap-target cursor-pointer bg-[var(--surface-2)] text-center">
        Upload tournament backup
        <input
          type="file"
          accept=".txt,text/plain"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload(f);
            e.target.value = "";
          }}
        />
      </label>
      {status && <p className="text-sm text-amber-300">{status}</p>}
    </div>
  );
}