import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { DrawingLine } from "../pages/trading/constants.ts";
import { DrawingSettingsDialog } from "../pages/trading/DrawingToolsOverlay.tsx";

function drawing(overrides: Partial<DrawingLine> = {}): DrawingLine {
  return {
    id: "rect-1",
    type: "rectangle",
    price: 3500,
    color: "#2196F3",
    ...overrides,
  };
}

function Harness({
  initial,
  onChange,
}: {
  initial?: DrawingLine;
  onChange?: (drawing: DrawingLine) => void;
}) {
  const [d, setD] = useState<DrawingLine>(initial ?? drawing());
  return (
    <DrawingSettingsDialog
      drawing={d}
      currentTf="15m"
      onUpdate={(next) => {
        setD(next);
        onChange?.(next);
      }}
      onRemove={vi.fn()}
      onClose={vi.fn()}
    />
  );
}

function dialog(): HTMLElement {
  return screen.getByRole("dialog", { name: "Drawing settings" });
}

function timeframeButton(tf: string): HTMLElement {
  return within(dialog()).getByRole("button", { name: tf });
}

describe("drawing timeframe visibility settings", () => {
  it("starts on all timeframes and can narrow to a mixed set", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    expect(within(dialog()).getByRole("button", { name: "All" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    for (const tf of ["1m", "1h", "4h", "1d", "1w"]) {
      fireEvent.click(timeframeButton(tf));
    }

    const last = onChange.mock.calls.at(-1)?.[0] as DrawingLine;
    expect(last.visibleTimeframes).toEqual(["5m", "15m", "30m"]);
    expect(last.visibility).toBe("all");
    for (const tf of ["5m", "15m", "30m"]) {
      expect(timeframeButton(tf)).toHaveAttribute("aria-pressed", "true");
    }
    for (const tf of ["1m", "1h", "4h", "1d", "1w"]) {
      expect(timeframeButton(tf)).toHaveAttribute("aria-pressed", "false");
    }
    expect(within(dialog()).getByText(/Chart is on 15m/)).toBeInTheDocument();
  });

  it("restores all timeframes from the All button", () => {
    const onChange = vi.fn();
    render(<Harness initial={drawing({ visibleTimeframes: ["5m", "15m"] })} onChange={onChange} />);

    fireEvent.click(within(dialog()).getByRole("button", { name: "All" }));
    const last = onChange.mock.calls.at(-1)?.[0] as DrawingLine;
    expect(last.visibleTimeframes).toBeUndefined();
    for (const tf of ["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w"]) {
      expect(timeframeButton(tf)).toHaveAttribute("aria-pressed", "true");
    }
  });

  it("keeps at least one timeframe selected", () => {
    render(<Harness initial={drawing({ visibleTimeframes: ["5m"] })} />);
    fireEvent.click(timeframeButton("5m"));
    expect(timeframeButton("5m")).toHaveAttribute("aria-pressed", "true");
    expect(timeframeButton("5m")).toBeDisabled();
  });

  it("opens with a legacy createdTf selection", () => {
    render(<Harness initial={drawing({ visibility: "tf", createdTf: "30m" })} />);
    expect(timeframeButton("30m")).toHaveAttribute("aria-pressed", "true");
    expect(timeframeButton("15m")).toHaveAttribute("aria-pressed", "false");
  });
});
