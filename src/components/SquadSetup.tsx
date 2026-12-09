"use client";

import { useEffect, useState } from "react";
import { PlayerPicker } from "@/components/PlayerPicker";
import { loadSquadPlayerIds, saveSquad } from "@/lib/match-squad";
import { getSupabase } from "@/lib/supabase";
import type { Match, Player } from "@/lib/types";

type Props = {
  match: Match;
  playersA: Player[];
  playersB: Player[];
  onDone: () => void;
};

export function SquadSetup({ match, playersA, playersB, onDone }: Props) {
  const [squadA, setSquadA] = useState<Set<string>>(new Set());
  const [squadB, setSquadB] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const supabase = getSupabase();
    loadSquadPlayerIds(supabase, match.id).then((ids) => {
      if (ids.size === 0) {
        setSquadA(new Set(playersA.map((p) => p.id)));
        setSquadB(new Set(playersB.map((p) => p.id)));
      } else {
        setSquadA(new Set(playersA.filter((p) => ids.has(p.id)).map((p) => p.id)));
        setSquadB(new Set(playersB.filter((p) => ids.has(p.id)).map((p) => p.id)));
      }
    });
  }, [match.id, playersA, playersB]);

  function toggle(
    set: React.Dispatch<React.SetStateAction<Set<string>>>,
    id: string
  ) {
    set((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function save() {
    setSaving(true);
    const supabase = getSupabase();
    await saveSquad(supabase, match.id, [...squadA, ...squadB]);
    const { error } = await supabase
      .from("matches")
      .update({ status: "live" })
      .eq("id", match.id);
    setSaving(false);
    if (!error) onDone();
  }

  return (
    <div className="flex flex-col gap-6">
      <PlayerPicker
        label="Team A — playing today"
        players={playersA}
        selectedIds={squadA}
        onToggle={(id) => toggle(setSquadA, id)}
      />
      <PlayerPicker
        label="Team B — playing today"
        players={playersB}
        selectedIds={squadB}
        onToggle={(id) => toggle(setSquadB, id)}
      />
      <button
        type="button"
        disabled={saving || squadA.size === 0 || squadB.size === 0}
        onClick={save}
        className="tap-target bg-[var(--accent)] text-black disabled:opacity-40"
      >
        {saving ? "Saving…" : "Start scoring"}
      </button>
    </div>
  );
}