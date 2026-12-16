/**
 * Per-account drawing storage.
 *
 * One Durable Object instance per account. The object serialises requests, so
 * two tabs (or two devices) cannot lose each other's read-modify-write updates
 * while adding/removing drawings for the same symbol.
 */

interface DrawingStoreStorage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
}

interface DrawingStoreState {
  storage: DrawingStoreStorage;
}

interface StoredDrawing {
  id: string;
  [key: string]: unknown;
}

interface StoredTemplate {
  name: string;
  [key: string]: unknown;
}

const MAX_BODY_BYTES = 512 * 1024;
const MAX_DRAWINGS_PER_SYMBOL = 5_000;
const MAX_TEMPLATES = 500;
const TEMPLATES_PATH = "/__drawing_templates__";
const TEMPLATES_KEY = "__drawing_templates__";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function symbolFrom(request: Request): string {
  const path = new URL(request.url).pathname;
  const raw = path.split("/").pop() ?? "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return "";
  }
}

function validDrawing(value: unknown): value is StoredDrawing {
  if (!value || typeof value !== "object") return false;
  const id = (value as { id?: unknown }).id;
  return typeof id === "string" && id.length > 0 && id.length <= 200;
}

function validTemplate(value: unknown): value is StoredTemplate {
  if (!value || typeof value !== "object") return false;
  const template = value as { name?: unknown; style?: unknown };
  return (
    typeof template.name === "string" &&
    template.name.length > 0 &&
    template.name.length <= 200 &&
    typeof template.style === "object" &&
    template.style !== null
  );
}

export class DrawingStore {
  constructor(private readonly state: DrawingStoreState) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const templates = url.pathname.endsWith(TEMPLATES_PATH);
    const symbol = templates ? "" : symbolFrom(request);
    if (!templates && !symbol) return json({ error: "missing symbol" }, 400);

    try {
      if (templates) return await this.handleTemplates(request);
      const list = await this.read(symbol);

      if (request.method === "GET") {
        return json({ drawings: list });
      }

      if (request.method === "PUT" || request.method === "POST") {
        const raw = await request.text();
        if (raw.length > MAX_BODY_BYTES) return json({ error: "drawing is too large" }, 413);
        let body: unknown;
        try {
          body = JSON.parse(raw);
        } catch {
          return json({ error: "body is not JSON" }, 400);
        }
        const drawing = (body as { drawing?: unknown } | null)?.drawing;
        if (!validDrawing(drawing)) return json({ error: "invalid drawing" }, 400);
        const index = list.findIndex((item) => item.id === drawing.id);
        if (index >= 0) list[index] = drawing;
        else list.push(drawing);
        const next = list;
        if (next.length > MAX_DRAWINGS_PER_SYMBOL) {
          return json({ error: "too many drawings" }, 413);
        }
        await this.write(symbol, next);
        return json({ ok: true });
      }

      if (request.method === "DELETE") {
        const id = new URL(request.url).searchParams.get("id");
        const next = id ? list.filter((item) => item.id !== id) : [];
        await this.write(symbol, next);
        return json({ ok: true, drawings: next.length });
      }

      return json({ error: "method not allowed" }, 405);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "storage failed" }, 500);
    }
  }

  private async read(symbol: string): Promise<StoredDrawing[]> {
    const stored = await this.state.storage.get<unknown>(symbol);
    return Array.isArray(stored) ? stored.filter(validDrawing) : [];
  }

  private async write(symbol: string, drawings: StoredDrawing[]): Promise<void> {
    await this.state.storage.put(symbol, drawings);
  }

  private async readTemplates(): Promise<StoredTemplate[]> {
    const stored = await this.state.storage.get<unknown>(TEMPLATES_KEY);
    return Array.isArray(stored) ? stored.filter(validTemplate) : [];
  }

  private async writeTemplates(templates: StoredTemplate[]): Promise<void> {
    await this.state.storage.put(TEMPLATES_KEY, templates);
  }

  private async handleTemplates(request: Request): Promise<Response> {
    const list = await this.readTemplates();
    const url = new URL(request.url);

    if (request.method === "GET") {
      return json({ templates: list });
    }

    if (request.method === "PUT" || request.method === "POST") {
      const raw = await request.text();
      if (raw.length > MAX_BODY_BYTES) return json({ error: "template is too large" }, 413);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        return json({ error: "body is not JSON" }, 400);
      }
      const template = (body as { template?: unknown } | null)?.template;
      if (!validTemplate(template)) return json({ error: "invalid template" }, 400);
      const next = list.filter((item) => item.name !== template.name);
      next.push(template);
      if (next.length > MAX_TEMPLATES) return json({ error: "too many templates" }, 413);
      await this.writeTemplates(next);
      return json({ ok: true, templates: next });
    }

    if (request.method === "DELETE") {
      const name = url.searchParams.get("name")?.trim();
      if (!name) return json({ error: "missing template name" }, 400);
      const next = list.filter((item) => item.name !== name);
      await this.writeTemplates(next);
      return json({ ok: true, templates: next });
    }

    return json({ error: "method not allowed" }, 405);
  }
}
