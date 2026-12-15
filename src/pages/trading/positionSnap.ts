import { safeStorage } from "../../lib/safe-storage.ts";

/** How strongly the position tool's TP/SL handles snap to nearby OHLC prices. */
export type PositionSnapLevel = "off" | "light" | "medium" | "strong";

export interface PositionSnapOption {
  id: PositionSnapLevel;
  label: string;
  /** Snap radius in screen pixels. */
  px: number;
}

export const POSITION_SNAP_LEVELS: readonly PositionSnapOption[] = [
  { id: "off", label: "Off", px: 0 },
  { id: "light", label: "Light", px: 6 },
  { id: "medium", label: "Medium", px: 12 },
  { id: "strong", label: "Strong", px: 20 },
];

export const DEFAULT_POSITION_SNAP: PositionSnapLevel = "light";

const STORAGE_KEY = "oc_position_snap";

export function positionSnapPx(level: PositionSnapLevel): number {
  return POSITION_SNAP_LEVELS.find((option) => option.id === level)?.px ?? 0;
}

export function positionSnapLabel(level: PositionSnapLevel): string {
  return POSITION_SNAP_LEVELS.find((option) => option.id === level)?.label ?? "Light";
}

export function readPositionSnap(): PositionSnapLevel {
  const stored = safeStorage.getItem(STORAGE_KEY);
  const match = POSITION_SNAP_LEVELS.find((option) => option.id === stored);
  return match?.id ?? DEFAULT_POSITION_SNAP;
}

export function writePositionSnap(level: PositionSnapLevel): void {
  safeStorage.setItem(STORAGE_KEY, level);
}
