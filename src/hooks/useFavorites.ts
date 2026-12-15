import { useCallback, useEffect, useState } from "react";
import type { DrawingTool, Timeframe } from "../pages/trading/constants.ts";

/** Built-in favorite tools / timeframes for a fresh profile. */
export const DEFAULT_DRAWING_FAVORITES: DrawingTool[] = [
  "trendline",
  "rectangle",
  "long-position",
  "short-position",
  "fibonacci",
];

export const DEFAULT_TIMEFRAME_FAVORITES: Timeframe[] = [
  "1m",
  "5m",
  "15m",
  "1h",
  "4h",
];

export const DRAWING_FAVORITES_KEY = "oc_drawing_favorites";
export const TIMEFRAME_FAVORITES_KEY = "oc_timeframe_favorites";

function readList<T extends string>(key: string, fallback: readonly T[]): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [...fallback];
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === "string")) {
      return parsed as T[];
    }
  } catch {
    /* storage unavailable / malformed */
  }
  return [...fallback];
}

function readOnlyFlag(key: string): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === "false") return false;
    if (raw === "true") return true;
  } catch {
    /* storage unavailable */
  }
  // Favorites are the default view.
  return true;
}

/**
 * Persisted ordered favorites plus the "only favorites" view flag.
 * Right-clicking a tool/timeframe toggles membership.
 */
export function useFavorites<T extends string>(
  favoritesKey: string,
  onlyKey: string,
  defaults: readonly T[],
) {
  const [favorites, setFavorites] = useState<T[]>(() => readList(favoritesKey, defaults));
  const [onlyFavorites, setOnlyFavorites] = useState<boolean>(() => readOnlyFlag(onlyKey));

  useEffect(() => {
    try {
      localStorage.setItem(favoritesKey, JSON.stringify(favorites));
    } catch {
      /* storage unavailable */
    }
  }, [favorites, favoritesKey]);

  useEffect(() => {
    try {
      localStorage.setItem(onlyKey, String(onlyFavorites));
    } catch {
      /* storage unavailable */
    }
  }, [onlyFavorites, onlyKey]);

  const toggleFavorite = useCallback((item: T) => {
    setFavorites((previous) =>
      previous.includes(item)
        ? previous.filter((entry) => entry !== item)
        : [...previous, item],
    );
  }, []);

  const toggleOnlyFavorites = useCallback(() => setOnlyFavorites((value) => !value), []);

  return { favorites, toggleFavorite, onlyFavorites, toggleOnlyFavorites };
}
