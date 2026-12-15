import { useSyncExternalStore } from "react";
import { safeStorage } from "../lib/safe-storage.ts";

export const DRAWING_ACCOUNTS = [
  { id: "guest", label: "Guest", synced: false },
  { id: "adi", label: "Adi", synced: true },
  { id: "raven", label: "Raven", synced: true },
] as const;

export type DrawingAccount = (typeof DRAWING_ACCOUNTS)[number]["id"];
export type CloudDrawingAccount = Exclude<DrawingAccount, "guest">;

const STORAGE_KEY = "oc_drawing_account";
const listeners = new Set<() => void>();
let current: DrawingAccount = readDrawingAccount();
let listeningForStorage = false;

export function isCloudDrawingAccount(account: DrawingAccount): account is CloudDrawingAccount {
  return account === "adi" || account === "raven";
}

export function drawingAccountLabel(account: DrawingAccount): string {
  return DRAWING_ACCOUNTS.find((entry) => entry.id === account)?.label ?? "Guest";
}

export function readDrawingAccount(): DrawingAccount {
  const stored = safeStorage.getItem(STORAGE_KEY);
  return DRAWING_ACCOUNTS.some((entry) => entry.id === stored)
    ? (stored as DrawingAccount)
    : "guest";
}

export function setDrawingAccount(account: DrawingAccount): void {
  if (current === account) return;
  current = account;
  safeStorage.setItem(STORAGE_KEY, account);
  for (const listener of listeners) listener();
}

export function getDrawingAccount(): DrawingAccount {
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  ensureStorageListener();
  return () => listeners.delete(listener);
}

function ensureStorageListener(): void {
  if (listeningForStorage || typeof window === "undefined") return;
  listeningForStorage = true;
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    const next = readDrawingAccount();
    if (next === current) return;
    current = next;
    for (const listener of listeners) listener();
  });
}

export function useDrawingAccount(): DrawingAccount {
  return useSyncExternalStore(subscribe, () => current, () => "guest" as const);
}
