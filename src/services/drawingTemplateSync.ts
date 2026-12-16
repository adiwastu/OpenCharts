import type { DrawingTemplate } from "../pages/trading/drawingStyles.ts";
import type { CloudDrawingAccount } from "./drawingAccounts.ts";

/**
 * Per-drawing-account templates. The Durable Object is the same one that
 * stores that account's drawings, so Adi's templates follow Adi across
 * devices while Raven's remain separate.
 */
function endpoint(account: CloudDrawingAccount): string {
  return `${import.meta.env.BASE_URL}api/drawing-templates/${encodeURIComponent(account)}`;
}

async function request(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, {
    cache: "no-store",
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    throw new Error(`drawing template sync failed (${response.status})`);
  }
  return response;
}

let writeQueue: Promise<unknown> = Promise.resolve();
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(task, task);
  writeQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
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

export const cloudDrawingTemplates = {
  async list(account: CloudDrawingAccount): Promise<DrawingTemplate[]> {
    const response = await request(endpoint(account));
    const body = (await response.json()) as { templates?: unknown };
    return asTemplates(body.templates);
  },

  save(account: CloudDrawingAccount, template: DrawingTemplate): Promise<void> {
    return enqueue(async () => {
      await request(endpoint(account), {
        method: "PUT",
        body: JSON.stringify({ template }),
      });
    });
  },

  remove(account: CloudDrawingAccount, name: string): Promise<void> {
    return enqueue(async () => {
      await request(`${endpoint(account)}?name=${encodeURIComponent(name)}`, {
        method: "DELETE",
      });
    });
  },
};
