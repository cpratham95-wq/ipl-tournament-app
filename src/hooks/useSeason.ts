"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDbError } from "@/lib/errors";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import type { Season } from "@/lib/types";

export function useSeason() {
  const [season, setSeason] = useState<Season | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!isSupabaseConfigured()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const supabase = getSupabase();
      const { data, error: e } = await supabase
        .from("seasons")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (e) throw new Error(formatDbError(e));
      setSeason(data);
    } catch (err) {
      setError(formatDbError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function ensureSeason(name: string) {
    const trimmed = name.trim();
    if (!trimmed) throw new Error("Season name is required");

    const supabase = getSupabase();
    const { data: existing, error: readErr } = await supabase
      .from("seasons")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (readErr) throw new Error(formatDbError(readErr));
    if (existing) {
      setSeason(existing);
      return existing;
    }

    const { data, error: e } = await supabase
      .from("seasons")
      .insert({ name: trimmed })
      .select()
      .single();
    if (e) throw new Error(formatDbError(e));
    setSeason(data);
    return data;
  }

  return { season, loading, error, refresh, ensureSeason };
}