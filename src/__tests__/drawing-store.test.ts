import { describe, expect, it } from "vitest";
import { DrawingStore } from "../../examples/ctrader-adapter/feed-worker/src/drawing-store.ts";

function fakeStorage() {
  const values = new Map<string, unknown>();
  return {
    values,
    storage: {
      async get<T>(key: string): Promise<T | undefined> {
        return values.get(key) as T | undefined;
      },
      async put<T>(key: string, value: T): Promise<void> {
        values.set(key, value);
      },
    },
  };
}

const request = (method = "GET", body?: unknown) =>
  new Request("https://example.test/__drawing_templates__", {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe("drawing template storage", () => {
  it("upserts and lists per-account templates without touching drawings", async () => {
    const { storage, values } = fakeStorage();
    const store = new DrawingStore({ storage });
    const template = { name: "DH1", style: { color: "#000000", width: 1 }, text: "DH1" };

    const saved = await store.fetch(request("PUT", { template }));
    expect(saved.status).toBe(200);
    expect(values.get("__drawing_templates__")).toEqual([template]);
    expect(values.has("XAUUSD")).toBe(false);

    const listed = await store.fetch(request());
    expect(await listed.json()).toEqual({ templates: [template] });
  });

  it("rejects invalid templates and removes by name", async () => {
    const { storage } = fakeStorage();
    const store = new DrawingStore({ storage });
    const invalid = await store.fetch(request("PUT", { template: { style: {} } }));
    expect(invalid.status).toBe(400);

    await store.fetch(
      request("PUT", { template: { name: "SM15", style: { color: "#f6465d", width: 1 } } }),
    );
    const removed = await store.fetch(new Request(
      "https://example.test/__drawing_templates__?name=SM15",
      { method: "DELETE" },
    ));
    expect(await removed.json()).toMatchObject({ ok: true, templates: [] });
    const missingName = await store.fetch(request("DELETE"));
    expect(missingName.status).toBe(400);
  });
});
