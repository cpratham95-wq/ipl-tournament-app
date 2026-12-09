"use client";

import type { Player } from "@/lib/types";

type Props = {
  players: Player[];
  selectedIds: Set<string>;
  onToggle: (id: string) => void;
  label?: string;
};

export function PlayerPicker({
  players,
  selectedIds,
  onToggle,
  label = "Playing squad",
}: Props) {
  if (players.length === 0) {
    return (
      <p className="text-sm text-[var(--muted)]">No players on this team yet.</p>
    );
  }
  return (
    <div>
      <p className="mb-2 text-sm font-medium text-[var(--muted)]">{label}</p>
      <div className="flex flex-wrap gap-2">
        {players.map((p) => {
          const on = selectedIds.has(p.id);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onToggle(p.id)}
              className={`rounded-full px-3 py-2 text-sm font-medium transition-colors ${
                on
                  ? "bg-[var(--accent)] text-black"
                  : "bg-[var(--surface-2)] text-[var(--muted)] line-through opacity-60"
              }`}
            >
              {p.name}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-[var(--muted)]">
        Tap to toggle — faded = absent
      </p>
    </div>
  );
}