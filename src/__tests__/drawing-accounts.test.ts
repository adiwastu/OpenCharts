import { beforeEach, describe, expect, it } from "vitest";
import {
  DRAWING_ACCOUNTS,
  drawingAccountLabel,
  isCloudDrawingAccount,
  readDrawingAccount,
  setDrawingAccount,
} from "../services/drawingAccounts.ts";

describe("drawing accounts", () => {
  beforeEach(() => {
    setDrawingAccount("guest");
    localStorage.clear();
  });

  it("offers Guest, Adi, and Raven", () => {
    expect(DRAWING_ACCOUNTS.map((account) => account.label)).toEqual([
      "Guest",
      "Adi",
      "Raven",
    ]);
    expect(drawingAccountLabel("adi")).toBe("Adi");
    expect(drawingAccountLabel("raven")).toBe("Raven");
  });

  it("defaults to Guest and keeps Guest local", () => {
    expect(readDrawingAccount()).toBe("guest");
    expect(isCloudDrawingAccount("guest")).toBe(false);
    expect(isCloudDrawingAccount("adi")).toBe(true);
    expect(isCloudDrawingAccount("raven")).toBe(true);
  });

  it("persists the selected account", () => {
    setDrawingAccount("raven");
    expect(readDrawingAccount()).toBe("raven");
    expect(localStorage.getItem("oc_drawing_account")).toBe("raven");
    setDrawingAccount("adi");
    expect(readDrawingAccount()).toBe("adi");
  });
});
