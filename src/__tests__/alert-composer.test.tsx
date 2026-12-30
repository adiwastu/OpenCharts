import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AlertComposer } from "../pages/trading/AlertComposer.tsx";

function setup(onSubmit = vi.fn().mockResolvedValue(undefined)) {
  render(
    <AlertComposer
      x={100}
      y={100}
      symbol="XAUUSD"
      timeframe="15m"
      price={3622.5}
      pipDigits={2}
      tick={{ bid: 3622.7, ask: 3622.9, timestamp: Date.now() }}
      onClose={vi.fn()}
      onSubmit={onSubmit}
    />,
  );
  return { onSubmit };
}

describe("AlertComposer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("starts as a price alert with the clicked price", () => {
    setup();
    expect(screen.getByLabelText("Alert price")).toHaveValue(3622.5);
    expect(screen.getByRole("button", { name: /Price alert/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByText(/Alert me when XAUUSD touches 3622.50/)).toBeInTheDocument();
    expect(screen.getByText(/Broadcast to all subscribed chats/)).toBeInTheDocument();
  });

  it("switches to candle close and submits the selected direction and timeframe", async () => {
    const { onSubmit } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Candle close/ }));

    expect(screen.getByText(/15m candle closes below 3622.50/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Closes above" }));
    expect(screen.getByText(/15m candle closes above 3622.50/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Alert comment"), {
      target: { value: "BoS retest" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Set alert" }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({
      kind: "candle",
      symbol: "XAUUSD",
      target: 3622.5,
      direction: "above",
      timeframe: "M15",
      note: "BoS retest",
    });
  });

  it("shows a failed request without closing", async () => {
    const onSubmit = vi.fn().mockRejectedValue(new Error("alert bot unreachable"));
    setup(onSubmit);
    fireEvent.click(screen.getByRole("button", { name: "Set alert" }));
    expect(await screen.findByText("alert bot unreachable")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set alert" })).toBeEnabled();
  });
});
