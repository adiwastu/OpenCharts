import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CrackedAlertPanel } from "@/pages/trading/CrackedAlertPanel";
import {
  buildCancelConditionCommand,
  buildCandleAlertCommand,
  buildLaterCommand,
  buildPriceAlertCommand,
  buildTradeCommand,
  DEFAULT_TRADE_SETTINGS,
  formatOrderNumber,
  laterReadout,
  tradeReadout,
  type LaterFields,
  type TradeFields,
} from "@/pages/trading/crackedAlertCommands";

const FIELDS: TradeFields = {
  entry: "",
  stopLoss: "2395.00",
  smartStop: "",
  smartTimeframe: "M5",
  cancelPrice: "",
};

const SETTINGS = { ...DEFAULT_TRADE_SETTINGS };

describe("cracked alert command builders", () => {
  it("builds a market order with the bot's flag order", () => {
    expect(buildTradeCommand(SETTINGS, FIELDS)).toBe(
      "/m --sl 2395.00 --widen n --rr 2 --risk 0.5 --account live100k",
    );
  });

  it("adds the smart stop after the trade flags", () => {
    expect(buildTradeCommand(SETTINGS, { ...FIELDS, smartStop: "2398.50" })).toBe(
      "/m --sl 2395.00 --widen n --rr 2 --risk 0.5 --account live100k --smart-sl 2398.50 M5",
    );
  });

  it("builds a pending order with entry, cancel condition and smart stop", () => {
    expect(
      buildTradeCommand(
        { ...SETTINGS, orderType: "pending" },
        { ...FIELDS, entry: "2400", cancelPrice: "2410", smartStop: "2398", smartTimeframe: "M15" },
      ),
    ).toBe(
      "/p --entry 2400 --sl 2395.00 --widen n --rr 2 --risk 0.5 --account live100k --cancel 2410 --smart-sl 2398 M15",
    );
  });

  it("refuses a pending order without an entry and any order without a stop", () => {
    expect(buildTradeCommand({ ...SETTINGS, orderType: "pending" }, FIELDS)).toBeNull();
    expect(buildTradeCommand(SETTINGS, { ...FIELDS, stopLoss: " " })).toBeNull();
  });

  it("builds a scheduled pending order", () => {
    const fields: LaterFields = {
      time: "06:00",
      bandLow: "4330",
      bandHigh: "4350",
      entry: "4336",
      stopLoss: "4330",
      smartStop: "",
      smartTimeframe: "M5",
      cancelPrice: "",
    };
    expect(buildLaterCommand(SETTINGS, fields)).toBe(
      "/later --time 06:00 --band-low 4330 --band-high 4350 p --entry 4336 --sl 4330 --widen n --rr 2 --risk 0.5 --account live100k",
    );
  });

  it("refuses a band that can never fire", () => {
    const fields: LaterFields = {
      time: "06:00",
      bandLow: "4360",
      bandHigh: "4350",
      entry: "4336",
      stopLoss: "4330",
      smartStop: "",
      smartTimeframe: "M5",
      cancelPrice: "",
    };
    expect(buildLaterCommand(SETTINGS, fields)).toBeNull();
    expect(laterReadout(fields)?.tone).toBe("warn");
  });

  it("builds the three alert commands", () => {
    expect(buildPriceAlertCommand({ price: "2450", notes: "BoS", broadcast: true })).toBe(
      "/alert --price 2450 --notes BoS --all",
    );
    expect(
      buildCandleAlertCommand({
        timeframe: "M15",
        price: "2440",
        direction: "below",
        symbol: "XAUUSD",
        notes: "",
        broadcast: false,
      }),
    ).toBe("/ccalert --tf M15 --price 2440 --dir below --symbol XAUUSD");
    expect(buildCancelConditionCommand({ orderId: "4467051", price: "2490" })).toBe(
      "/ocancel --id 4467051 --price 2490",
    );
  });

  it("falls back to XAUUSD when the candle symbol is blank", () => {
    expect(
      buildCandleAlertCommand({
        timeframe: "M5",
        price: "2450",
        direction: "above",
        symbol: "  ",
        notes: "",
        broadcast: false,
      }),
    ).toBe("/ccalert --tf M5 --price 2450 --dir above --symbol XAUUSD");
  });

  it("scales the risk readout to the smart stop", () => {
    const readout = tradeReadout(
      { ...SETTINGS, orderType: "pending", risk: 1 },
      { ...FIELDS, entry: "2400", stopLoss: "2390", smartStop: "2395" },
    );
    expect(readout?.text).toContain("Risk at smart SL: 0.50% (1% at original SL)");
    expect(readout?.text).toContain("candle CLOSES past 2395");
  });

  it("prints order numbers the way the bot's page does", () => {
    expect(formatOrderNumber(4330)).toBe("4330");
    expect(formatOrderNumber("4330.50")).toBe("4330.5");
    expect(formatOrderNumber(null)).toBe("–");
  });
});

function renderPanel() {
  return render(
    <CrackedAlertPanel
      symbol="XAUUSD"
      tick={{ bid: 2400, ask: 2400.5, timestamp: Date.now() }}
    />,
  );
}

/** Inputs in the hidden tabs stay mounted (state survives tab switches), so
 * queries have to be scoped to the visible tabpanel. */
function visibleTab(name: string) {
  return within(screen.getByRole("tabpanel", { name }));
}

describe("CrackedAlertPanel", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("previews the market command as soon as a stop is entered", async () => {
    const user = userEvent.setup();
    renderPanel();

    expect(screen.getByTestId("ca-command-trade")).toHaveTextContent(
      "Add a stop loss to build the command.",
    );

    await user.type(visibleTab("Trade").getByLabelText("Stop loss"), "2395");
    expect(screen.getByTestId("ca-command-trade")).toHaveTextContent(
      "/m --sl 2395 --widen n --rr 2 --risk 0.5 --account live100k",
    );
  });

  it("switches to the pending command with entry and cancel condition", async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.click(screen.getByRole("button", { name: "Pending" }));
    const trade = visibleTab("Trade");
    await user.type(trade.getByLabelText("Entry price"), "2400");
    await user.type(trade.getByLabelText("Stop loss"), "2395");
    await user.type(trade.getByLabelText("Cancel price"), "2410");

    expect(screen.getByTestId("ca-command-trade")).toHaveTextContent(
      "/p --entry 2400 --sl 2395 --widen n --rr 2 --risk 0.5 --account live100k --cancel 2410",
    );
  });

  it("builds a candle alert for the charted symbol", async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.click(screen.getByRole("tab", { name: "Alerts" }));
    await user.click(screen.getByRole("button", { name: "Candle" }));
    await user.type(screen.getByLabelText("Candle alert price"), "2450");

    const command = screen.getByTestId("ca-command-alerts");
    expect(command).toHaveTextContent(
      "/ccalert --tf M5 --price 2450 --dir above --symbol XAUUSD",
    );
    expect(command).not.toHaveTextContent("--all");

    await user.click(screen.getByRole("checkbox", { name: /alert all subscribers/i }));
    expect(command).toHaveTextContent("--all");
  });

  it("amends a working order's cancel condition from the orders tab", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          accounts: {
            live100k: {
              orders: [
                {
                  id: 4467051,
                  symbol: "XAUUSD",
                  side: "BUY",
                  volume: 0.1,
                  price: 2400,
                  sl: 2395,
                  tp: 2420,
                  extra: null,
                  cancel_level: 2410,
                },
              ],
              error: null,
            },
          },
        }),
      }),
    );

    renderPanel();
    await user.click(screen.getByRole("tab", { name: /Orders/ }));

    const amend = await screen.findByRole("button", { name: "Amend" });
    expect(screen.getByText(/4467051/)).toBeInTheDocument();
    await user.click(amend);

    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "Alerts" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });
    expect(screen.getByTestId("ca-command-alerts")).toHaveTextContent(
      "/ocancel --id 4467051 --price 2410",
    );
  });
});
