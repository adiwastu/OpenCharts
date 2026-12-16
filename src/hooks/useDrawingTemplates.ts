import { useCallback, useEffect, useMemo, useState } from "react";
import { safeStorage } from "../lib/safe-storage.ts";
import { toast } from "../services/toast.ts";
import {
  isCloudDrawingAccount,
  useDrawingAccount,
  type DrawingAccount,
} from "../services/drawingAccounts.ts";
import { cloudDrawingTemplates } from "../services/drawingTemplateSync.ts";
import {
  mergeDrawingTemplates,
  templateFromDrawing,
  type DrawingTemplate,
} from "../pages/trading/drawingStyles.ts";
import type { DrawingLine } from "../pages/trading/constants.ts";

const GUEST_KEY = "oc_drawing_templates_guest";
const NO_TEMPLATES: DrawingTemplate[] = [];

// One shared cache per drawing account so multiple dialogs/menus do not each
// issue their own request, and a save in Settings is visible to the next menu.
const cache = new Map<DrawingAccount, DrawingTemplate[]>();
const loading = new Map<DrawingAccount, Promise<void>>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of [...listeners]) listener();
}

function asTemplates(value: unknown): DrawingTemplate[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is DrawingTemplate =>
          !!item &&
          typeof item === "object" &&
          typeof (item as { name?: unknown }).name === "string",
      )
    : [];
}

function readGuestTemplates(): DrawingTemplate[] {
  try {
    return asTemplates(JSON.parse(safeStorage.getItem(GUEST_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

function writeGuestTemplates(templates: DrawingTemplate[]): void {
  safeStorage.setItem(GUEST_KEY, JSON.stringify(templates));
}

function ensureLoaded(account: DrawingAccount): Promise<void> {
  if (cache.has(account)) return Promise.resolve();
  const inFlight = loading.get(account);
  if (inFlight) return inFlight;

  const promise = (async () => {
    if (isCloudDrawingAccount(account)) {
      try {
        cache.set(account, await cloudDrawingTemplates.list(account));
        notify();
      } catch {
        // Keep the local/offline view (built-ins only) and retry on the next
        // dialog open instead of caching an empty cloud result.
      }
    } else {
      cache.set(account, readGuestTemplates());
      notify();
    }
  })().finally(() => {
    loading.delete(account);
  });
  loading.set(account, promise);
  return promise;
}

function upsert(
  templates: readonly DrawingTemplate[],
  template: DrawingTemplate,
): DrawingTemplate[] {
  return [...templates.filter((item) => item.name !== template.name), template];
}

async function saveTemplate(
  account: DrawingAccount,
  name: string,
  drawing: DrawingLine,
): Promise<void> {
  await ensureLoaded(account);
  const previous = cache.get(account) ?? [];
  const template = templateFromDrawing(name, drawing);
  const next = upsert(previous, template);
  cache.set(account, next);
  notify();

  if (isCloudDrawingAccount(account)) {
    try {
      await cloudDrawingTemplates.save(account, template);
    } catch (error) {
      cache.set(account, previous);
      notify();
      throw error;
    }
  } else {
    writeGuestTemplates(next);
  }
}

async function deleteTemplate(account: DrawingAccount, name: string): Promise<void> {
  await ensureLoaded(account);
  const previous = cache.get(account) ?? [];
  const next = previous.filter((item) => item.name !== name);
  cache.set(account, next);
  notify();

  if (isCloudDrawingAccount(account)) {
    try {
      await cloudDrawingTemplates.remove(account, name);
    } catch (error) {
      cache.set(account, previous);
      notify();
      throw error;
    }
  } else {
    writeGuestTemplates(next);
  }
}

export function useDrawingTemplates() {
  const account = useDrawingAccount();
  const [state, setState] = useState<{
    account: DrawingAccount;
    saved: DrawingTemplate[];
  }>(() => ({
    account,
    saved: cache.get(account) ?? [],
  }));

  // Tagged by account like useTraderPreferences: switching Adi/Raven cannot
  // paint the previous account's template list for a frame.
  const saved =
    state.account === account ? state.saved : (cache.get(account) ?? NO_TEMPLATES);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (active) setState({ account, saved: cache.get(account) ?? [] });
    };
    listeners.add(refresh);
    refresh();
    void ensureLoaded(account);
    return () => {
      active = false;
      listeners.delete(refresh);
    };
  }, [account]);

  const templates = useMemo(() => mergeDrawingTemplates(saved), [saved]);

  const save = useCallback(
    async (name: string, drawing: DrawingLine) => {
      try {
        await saveTemplate(account, name, drawing);
      } catch {
        toast.error("Templates", "Failed to save template — check your connection");
      }
    },
    [account],
  );

  const remove = useCallback(
    async (name: string) => {
      try {
        await deleteTemplate(account, name);
      } catch {
        toast.error("Templates", "Failed to delete template — check your connection");
      }
    },
    [account],
  );

  return { templates, saveTemplate: save, deleteTemplate: remove };
}
