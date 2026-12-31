import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IChartApi, ISeriesApi, SeriesType } from "lightweight-charts";
import { DrawingToolsManager } from "@/lib/chart-plugins/drawing-tools/manager";
import { suspendChartShortcuts } from "@/lib/chart-plugins/drawing-tools/shortcuts";
import type { DrawingCallbacks } from "@/lib/chart-plugins/drawing-tools/types";
import type { DrawingLine, DrawingTool } from "@/pages/trading/constants";

let container: HTMLDivElement;
let manager: DrawingToolsManager | null = null;

const chart = {
  timeScale: () => ({ width: () => 800, height: () => 30 }),
} as unknown as IChartApi;

function setup(overrides: Partial<DrawingCallbacks> = {}): {
  series: ISeriesApi<SeriesType>;
  callbacks: DrawingCallbacks;
} {
  const series = {
    attachPrimitive: vi.fn(),
    detachPrimitive: vi.fn(),
    data: vi.fn(() => []),
    coordinateToPrice: vi.fn((y: number) => 1000 - y),
    priceToCoordinate: vi.fn(() => null),
  } as unknown as ISeriesApi<SeriesType>;
  const callbacks: DrawingCallbacks = {
    onAdd: vi.fn(),
    onUpdate: vi.fn(),
    onRemove: vi.fn(),
    onToolFinished: vi.fn(),
    ...overrides,
  };
  manager = new DrawingToolsManager({
    chart,
    series,
    container,
    intervalSec: 900,
    timeframe: "15m",
    pricePrecision: 2,
    callbacks,
  });
  return { series, callbacks };
}

function press(
  code: string,
  options: KeyboardEventInit = {},
  target: EventTarget = window,
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    code,
    key: code.startsWith("Key") ? code.slice(3).toLowerCase() : code,
    bubbles: true,
    cancelable: true,
    ...options,
  });
  target.dispatchEvent(event);
  return event;
}

function movePointer(clientX: number, clientY: number): void {
  window.dispatchEvent(
    new MouseEvent("mousemove", { clientX, clientY, bubbles: true }),
  );
}

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  container.getBoundingClientRect = () =>
    ({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 800,
      bottom: 400,
      width: 800,
      height: 400,
      toJSON: () => ({}),
    }) as DOMRect;
});

afterEach(() => {
  manager?.destroy();
  manager = null;
  container.remove();
});

describe("chart hotkeys", () => {
  it("arms the drawing tools with bare Q/W/E/R/F", () => {
    const onSelectTool = vi.fn();
    setup({ onSelectTool });
    const cases: [string, DrawingTool][] = [
      ["KeyQ", "trendline"],
      ["KeyW", "long-position"],
      ["KeyE", "short-position"],
      ["KeyR", "rectangle"],
      ["KeyF", "fibonacci"],
    ];

    for (const [code, tool] of cases) {
      const event = press(code);
      expect(onSelectTool).toHaveBeenLastCalledWith(tool);
      expect(event.defaultPrevented).toBe(true);
    }
  });

  it("keeps the existing Alt shortcuts and modified keys intact", () => {
    const onSelectTool = vi.fn();
    const onUndo = vi.fn();
    const onStopLossAtCursor = vi.fn();
    setup({ onSelectTool, onUndo, onStopLossAtCursor });
    movePointer(100, 100);

    press("KeyF", { altKey: true });
    expect(onSelectTool).toHaveBeenLastCalledWith("fibonacci");

    press("KeyQ", { ctrlKey: true });
    expect(onSelectTool).toHaveBeenCalledTimes(1);

    press("KeyZ", { ctrlKey: true });
    expect(onUndo).toHaveBeenCalledTimes(1);

    press("KeyZ", { shiftKey: true });
    expect(onStopLossAtCursor).not.toHaveBeenCalled();
  });

  it("ignores bare keys while typing in form fields", () => {
    const onSelectTool = vi.fn();
    const onCopyCursorPrice = vi.fn();
    setup({ onSelectTool, onCopyCursorPrice });
    movePointer(100, 100);

    const input = document.createElement("input");
    document.body.appendChild(input);
    press("KeyQ", {}, input);
    press("KeyA", {}, input);

    expect(onSelectTool).not.toHaveBeenCalled();
    expect(onCopyCursorPrice).not.toHaveBeenCalled();
    input.remove();
  });

  it("copies the price under the cursor with A", () => {
    const onCopyCursorPrice = vi.fn();
    setup({ onCopyCursorPrice });

    movePointer(100, 100);
    const event = press("KeyA");
    expect(onCopyCursorPrice).toHaveBeenCalledWith(900);
    expect(event.defaultPrevented).toBe(true);

    onCopyCursorPrice.mockClear();
    movePointer(100, 380); // below the pane (over the time scale)
    press("KeyA");
    expect(onCopyCursorPrice).not.toHaveBeenCalled();

    movePointer(-5, 100); // off the chart entirely
    press("KeyA");
    expect(onCopyCursorPrice).not.toHaveBeenCalled();
  });

  it("clears the cursor price when the pointer leaves the chart", () => {
    const onCopyCursorPrice = vi.fn();
    setup({ onCopyCursorPrice });
    movePointer(100, 100);
    container.dispatchEvent(new MouseEvent("mouseleave"));
    press("KeyA");
    expect(onCopyCursorPrice).not.toHaveBeenCalled();
  });

  it("passes the cursor price to Z (stop loss) and X (entry)", () => {
    const onStopLossAtCursor = vi.fn();
    const onEntryAtCursor = vi.fn();
    setup({ onStopLossAtCursor, onEntryAtCursor });
    movePointer(120, 80);

    press("KeyZ");
    expect(onStopLossAtCursor).toHaveBeenCalledWith(920);
    press("KeyX");
    expect(onEntryAtCursor).toHaveBeenCalledWith(920);
  });

  it("ignores auto-repeat on price shortcuts", () => {
    const onCopyCursorPrice = vi.fn();
    setup({ onCopyCursorPrice });
    movePointer(100, 100);
    press("KeyA", { repeat: true });
    expect(onCopyCursorPrice).not.toHaveBeenCalled();
  });

  it("pauses chart shortcuts while an overlay suspends them", () => {
    const onSelectTool = vi.fn();
    const onCopyCursorPrice = vi.fn();
    setup({ onSelectTool, onCopyCursorPrice });
    movePointer(100, 100);

    const release = suspendChartShortcuts();
    try {
      press("KeyQ");
      press("KeyA");
      expect(onSelectTool).not.toHaveBeenCalled();
      expect(onCopyCursorPrice).not.toHaveBeenCalled();
    } finally {
      release();
    }

    press("KeyQ");
    expect(onSelectTool).toHaveBeenCalledWith("trendline");
  });

  it("deletes the selected drawing with D and keeps Delete working", () => {
    const onRemove = vi.fn();
    setup({ onRemove });
    const drawing: DrawingLine = {
      id: "rect-1",
      type: "rectangle",
      price: 110,
      price2: 100,
      time: 1_700_000_000,
      time2: 1_700_003_600,
      color: "#ffffff",
    };
    manager!.setDrawings([drawing]);
    manager!.setSelection(["rect-1"]);

    const event = press("KeyD");
    expect(onRemove).toHaveBeenCalledWith("rect-1");
    expect(event.defaultPrevented).toBe(true);

    onRemove.mockClear();
    press("KeyD");
    expect(onRemove).not.toHaveBeenCalled();

    manager!.setDrawings([drawing]);
    manager!.setSelection(["rect-1"]);
    press("Delete");
    expect(onRemove).toHaveBeenCalledWith("rect-1");
  });
});
