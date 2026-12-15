import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  CRACKED_ALERT_ORIGIN,
  CRACKED_ALERT_PREFILL_MESSAGE,
  CrackedAlertEmbed,
} from "@/pages/trading/CrackedAlertEmbed";

describe("CrackedAlertEmbed prefill queue", () => {
  it("merges chart right-click patches until the iframe has loaded", () => {
    const postMessage = vi.fn();
    const { container, rerender } = render(<CrackedAlertEmbed />);
    const iframe = container.querySelector("iframe")!;
    Object.defineProperty(iframe, "contentWindow", {
      value: { postMessage },
      configurable: true,
    });

    rerender(<CrackedAlertEmbed prefill={{ stopLoss: 2395 }} />);
    rerender(<CrackedAlertEmbed prefill={{ entry: 2400 }} />);
    expect(postMessage).not.toHaveBeenCalled();

    fireEvent.load(iframe);
    expect(postMessage).toHaveBeenCalledWith(
      {
        type: CRACKED_ALERT_PREFILL_MESSAGE,
        version: 1,
        prefill: { stopLoss: 2395, entry: 2400 },
      },
      CRACKED_ALERT_ORIGIN,
    );

    postMessage.mockClear();
    rerender(<CrackedAlertEmbed prefill={{ orderType: "pending" }} />);
    expect(postMessage).toHaveBeenCalledWith(
      {
        type: CRACKED_ALERT_PREFILL_MESSAGE,
        version: 1,
        prefill: { orderType: "pending" },
      },
      CRACKED_ALERT_ORIGIN,
    );

    postMessage.mockClear();
    rerender(<CrackedAlertEmbed prefill={{ reset: true, orderType: "pending" }} />);
    expect(postMessage).toHaveBeenCalledWith(
      {
        type: CRACKED_ALERT_PREFILL_MESSAGE,
        version: 1,
        prefill: { reset: true, orderType: "pending" },
      },
      CRACKED_ALERT_ORIGIN,
    );
  });
});
