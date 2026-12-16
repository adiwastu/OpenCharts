import { afterEach, describe, expect, it, vi } from "vitest";
import { cloudDrawingTemplates } from "../services/drawingTemplateSync.ts";

function response(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => body,
  } as Response;
}

describe("cloud drawing template sync", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("loads templates from the account endpoint", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(response({ templates: [{ name: "DH1", style: { color: "#000" } }] }));
    vi.stubGlobal("fetch", fetchMock);
    const templates = await cloudDrawingTemplates.list("adi");
    expect(templates.map((template) => template.name)).toEqual(["DH1"]);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("/api/drawing-templates/adi");
    expect(String(url)).not.toContain("drawings/");
    expect(init).toMatchObject({ cache: "no-store" });
  });

  it("upserts by name and deletes by name", async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    const template = { name: "DH1", style: { color: "#000000", width: 1 } };
    await cloudDrawingTemplates.save("raven", template);
    const [saveUrl, saveInit] = fetchMock.mock.calls[0]!;
    expect(String(saveUrl)).toContain("/api/drawing-templates/raven");
    expect(saveInit).toMatchObject({ method: "PUT" });
    expect(JSON.parse(String(saveInit.body))).toEqual({ template });

    await cloudDrawingTemplates.remove("raven", "DH1 New");
    const [deleteUrl, deleteInit] = fetchMock.mock.calls[1]!;
    expect(String(deleteUrl)).toContain("/api/drawing-templates/raven?name=DH1%20New");
    expect(deleteInit).toMatchObject({ method: "DELETE" });
  });
});
