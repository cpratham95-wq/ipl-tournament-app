"use client";

import { useState } from "react";
import { formatDbError } from "@/lib/errors";
import {
  downloadMatchFile,
  fetchMatchBundle,
  parseMatchExport,
} from "@/lib/match-export";
import { importMatchBundle } from "@/lib/match-import";
import type { Match } from "@/lib/types";

type Props = {
  match: Match;
  scorerMode?: boolean;
  onImported?: () => void;
};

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
      if (text.includes("tournament-season-v1")) {
        throw new Error(
          "This is a full tournament backup — import it under Teams, not on a match page."
        );
      }
      const bundle = parseMatchExport(text);
      const { getSupabase } = await import("@/lib/supabase");
      await importMatchBundle(getSupabase(), match.id, bundle, {
        allowRemap: true,
      });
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