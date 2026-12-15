import type { DrawingLine } from "../pages/trading/constants.ts";
import type { CloudDrawingAccount } from "./drawingAccounts.ts";

const drawingsBase = (): string => `${import.meta.env.BASE_URL}api/drawings`;

function endpoint(account: CloudDrawingAccount, symbol: string): string {
  return `${drawingsBase()}/${encodeURIComponent(account)}/${encodeURIComponent(symbol)}`;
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
    throw new Error(`drawing sync failed (${response.status})`);
  }
  return response;
}

// Mutations are read-modify-write on the per-symbol list. Queue them in the
// tab so a group delete / move cannot arrive at the Durable Object reordered.
let writeQueue: Promise<unknown> = Promise.resolve();
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(task, task);
  writeQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export const cloudDrawings = {
  async list(account: CloudDrawingAccount, symbol: string): Promise<DrawingLine[]> {
    const response = await request(endpoint(account, symbol));
    const body = (await response.json()) as { drawings?: unknown };
    return Array.isArray(body.drawings) ? (body.drawings as DrawingLine[]) : [];
  },

  save(account: CloudDrawingAccount, symbol: string, drawing: DrawingLine): Promise<void> {
    return enqueue(async () => {
      await request(endpoint(account, symbol), {
        method: "PUT",
        body: JSON.stringify({ drawing }),
      });
    });
  },

  remove(account: CloudDrawingAccount, symbol: string, drawingId: string): Promise<void> {
    return enqueue(async () => {
      await request(`${endpoint(account, symbol)}?id=${encodeURIComponent(drawingId)}`, {
        method: "DELETE",
      });
    });
  },

  clear(account: CloudDrawingAccount, symbol: string): Promise<void> {
    return enqueue(async () => {
      await request(endpoint(account, symbol), { method: "DELETE" });
    });
  },
};
