import { afterEach, describe, expect, it, vi } from "vitest";
import type { DrawingLine } from "../pages/trading/constants.ts";
import { cloudDrawings } from "../services/drawingSync.ts";

function drawing(): DrawingLine {
  return { id: "line-1", type: "horizontal", price: 3500, color: "#000", width: 1 };
}

function response(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => body,
  } as Response;
}

describe("cloud drawing sync", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("loads drawings from the account endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ drawings: [drawing()] }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await cloudDrawings.list("adi", "XAUUSD");
    expect(result).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("/api/drawings/adi/XAUUSD");
    expect(init).toMatchObject({ cache: "no-store" });
  });

  it("saves the whole drawing object", async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    await cloudDrawings.save("raven", "EURUSD", drawing());
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("/api/drawings/raven/EURUSD");
    expect(init).toMatchObject({ method: "PUT" });
    expect(JSON.parse(String(init.body))).toMatchObject({ drawing: { id: "line-1" } });
  });

  it("removes one drawing and clears a symbol", async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    await cloudDrawings.remove("adi", "XAUUSD", "line-1");
    expect(String(fetchMock.mock.calls[0]![0])).toContain("id=line-1");
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: "DELETE" });
    await cloudDrawings.clear("adi", "XAUUSD");
    expect(fetchMock.mock.calls[1]![1]).toMatchObject({ method: "DELETE" });
  });
});
