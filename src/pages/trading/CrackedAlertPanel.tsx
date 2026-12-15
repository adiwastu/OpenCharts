import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  BellRing,
  Check,
  Clock,
  Copy,
  ListOrdered,
  Zap,
} from "lucide-react";
import { cn } from "../../lib/utils.ts";
import { safeStorage } from "../../lib/safe-storage.ts";
import { CrackedAlertOrders } from "./CrackedAlertOrders.tsx";
import { copyText } from "./crackedAlertClipboard.ts";
import {
  ACCOUNT_OPTIONS,
  ALERT_TIMEFRAMES,
  DEFAULT_TRADE_SETTINGS,
  NOTE_PRESETS,
  RISK_OPTIONS,
  RR_OPTIONS,
  SMART_TIMEFRAMES,
  buildCancelConditionCommand,
  buildCandleAlertCommand,
  buildLaterCommand,
  buildPriceAlertCommand,
  buildTradeCommand,
  formatOrderCount,
  laterReadout,
  tradeReadout,
  type AlertDirection,
  type AlertMode,
  type AlertTimeframe,
  type CancelConditionFields,
  type CandleAlertFields,
  type LaterFields,
  type PriceAlertFields,
  type Readout,
  type SmartTimeframe,
  type TradeFields,
  type TradeSettings,
  type WorkingOrder,
} from "./crackedAlertCommands.ts";

/**
 * Cracked Alert — the right-hand command deck.
 *
 * A native take on the bot's own `frontend/ui.html`: the same market/pending
 * order builder, one-shot `/later` scheduler, price/candle/cancel alerts and
 * read-only working-orders list, arranged for a 280–320px terminal sidebar.
 * Every card produces a Telegram command; the dock at the bottom of each tab
 * always shows exactly what the Copy button will put on the clipboard.
 */

const SETTINGS_KEY = "cracked_alert_trade_settings";

type PanelTab = "trade" | "later" | "alerts" | "orders";

const ACCENT: Record<
  PanelTab,
  { active: string; dot: string; text: string; hover: string }
> = {
  trade: {
    active: "bg-primary text-primary-foreground",
    dot: "bg-primary",
    text: "text-primary",
    hover: "hover:bg-primary/10",
  },
  later: {
    active: "bg-[#0e7490] text-white",
    dot: "bg-[#0e7490]",
    text: "text-[#22c7d8]",
    hover: "hover:bg-[#0e7490]/10",
  },
  alerts: {
    active: "bg-[#1e4bd2] text-white",
    dot: "bg-[#1e4bd2]",
    text: "text-[#6b8cff]",
    hover: "hover:bg-[#1e4bd2]/10",
  },
  orders: {
    active: "bg-[#6d28d9] text-white",
    dot: "bg-[#6d28d9]",
    text: "text-[#b794ff]",
    hover: "hover:bg-[#6d28d9]/10",
  },
};

const TABS = [
  { id: "trade", label: "Trade", icon: Zap },
  { id: "later", label: "Later", icon: Clock },
  { id: "alerts", label: "Alerts", icon: BellRing },
  { id: "orders", label: "Orders", icon: ListOrdered },
] as const satisfies ReadonlyArray<{ id: PanelTab; label: string; icon: typeof Zap }>;

const INPUT_CLASS =
  "h-9 w-full px-2 py-0 text-[14px] font-mono tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";
const SELECT_CLASS = "h-9 w-full px-1.5 py-0 text-[14px]";

export interface CrackedAlertPanelProps {
  /** Chart symbol, used as the default for candle alerts. */
  symbol: string;
  tick?: { bid: number; ask: number; timestamp: number };
}

export function CrackedAlertPanel({ symbol, tick }: CrackedAlertPanelProps) {
  const [tab, setTab] = useState<PanelTab>("trade");
  const [settings, setSettings] = useState<TradeSettings>(readTradeSettings);
  const [orderCount, setOrderCount] = useState(0);
  const [alertMode, setAlertMode] = useState<AlertMode>("price");
  const [cancelCondition, setCancelCondition] = useState<CancelConditionFields>({
    orderId: "",
    price: "",
  });

  useEffect(() => {
    safeStorage.setJSON(SETTINGS_KEY, settings);
  }, [settings]);

  const amendCancel = (order: WorkingOrder, level: number) => {
    // "Amend" on a working order jumps straight to the cancel-condition form
    // with that order's id and level already filled in.
    setAlertMode("ocancel");
    setCancelCondition({ orderId: String(order.id), price: String(level) });
    setTab("alerts");
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-card text-[14px]" data-testid="cracked-alert-panel">
      <PanelHeader symbol={symbol} tick={tick} />

      <datalist id="ca-note-presets">
        {NOTE_PRESETS.map((note) => (
          <option key={note} value={note} />
        ))}
      </datalist>

      <div
        className="grid shrink-0 grid-cols-4 border-b border-border bg-card"
        role="tablist"
        aria-label="Cracked Alert"
      >
        {TABS.map(({ id, label, icon: Icon }) => {
          const selected = tab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`ca-panel-${id}`}
              id={`ca-tab-${id}`}
              onClick={() => setTab(id)}
              className={cn(
                "relative flex items-center justify-center gap-1 py-1.5 text-[13px] font-medium transition-colors",
                selected
                  ? "bg-secondary/50 text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="h-3 w-3" />
              {label}
              {id === "orders" && orderCount > 0 && (
                <span className="rounded-full bg-[#6d28d9] px-1 text-[10px] font-bold leading-3 text-white">
                  {formatOrderCount(orderCount)}
                </span>
              )}
              {selected && (
                <span
                  className={cn("absolute inset-x-3 bottom-0 h-[2px] rounded-full", ACCENT[id].dot)}
                />
              )}
            </button>
          );
        })}
      </div>

      <div
        className="flex min-h-0 flex-1 flex-col"
        style={{ display: tab === "trade" ? "flex" : "none" }}
        role="tabpanel"
        id="ca-panel-trade"
        aria-labelledby="ca-tab-trade"
      >
        <TradeTab settings={settings} onSettingsChange={setSettings} tick={tick} />
      </div>

      <div
        className="flex min-h-0 flex-1 flex-col"
        style={{ display: tab === "later" ? "flex" : "none" }}
        role="tabpanel"
        id="ca-panel-later"
        aria-labelledby="ca-tab-later"
      >
        <LaterTab settings={settings} onSettingsChange={setSettings} />
      </div>

      <div
        className="flex min-h-0 flex-1 flex-col"
        style={{ display: tab === "alerts" ? "flex" : "none" }}
        role="tabpanel"
        id="ca-panel-alerts"
        aria-labelledby="ca-tab-alerts"
      >
        <AlertsTab
          symbol={symbol}
          mode={alertMode}
          onModeChange={setAlertMode}
          cancelCondition={cancelCondition}
          onCancelConditionChange={setCancelCondition}
        />
      </div>

      <div
        className="flex min-h-0 flex-1 flex-col"
        style={{ display: tab === "orders" ? "flex" : "none" }}
        role="tabpanel"
        id="ca-panel-orders"
        aria-labelledby="ca-tab-orders"
      >
        <CrackedAlertOrders
          active={tab === "orders"}
          onAmendCancel={amendCancel}
          onCountChange={setOrderCount}
        />
      </div>
    </div>
  );
}

function PanelHeader({
  symbol,
  tick,
}: {
  symbol: string;
  tick?: { bid: number; ask: number; timestamp: number };
}) {
  return (
    <div className="shrink-0 border-b border-border bg-secondary/60 px-2.5 py-2">
      <div className="flex items-start gap-2">
        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#6d28d9]/15 text-[#8b5cf6]">
          <BellRing className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate text-[13px] font-semibold leading-none tracking-tight">
              Cracked Alert
            </span>
            <span className="shrink-0 text-[13px] font-medium leading-none text-muted-foreground">
              {symbol}
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="shrink-0 text-[13px] leading-none text-muted-foreground">
              for Telegram
            </span>
            {tick ? (
              <span className="truncate font-mono text-[13px] leading-none tabular-nums">
                <span className="text-buy">{compactPrice(tick.bid)}</span>
                <span className="text-muted-foreground/50"> / </span>
                <span className="text-sell">{compactPrice(tick.ask)}</span>
              </span>
            ) : (
              <span className="text-[13px] leading-none text-muted-foreground/60">no feed</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function TradeTab({
  settings,
  onSettingsChange,
  tick,
}: {
  settings: TradeSettings;
  onSettingsChange: (settings: TradeSettings) => void;
  tick?: { bid: number; ask: number; timestamp: number };
}) {
  const [fields, setFields] = useState<TradeFields>({
    entry: "",
    stopLoss: "",
    smartStop: "",
    smartTimeframe: "M5",
    cancelPrice: "",
  });

  const command = useMemo(() => buildTradeCommand(settings, fields), [settings, fields]);
  const readout = tradeReadout(settings, fields);

  const setField = <K extends keyof TradeFields>(key: K, value: TradeFields[K]) => {
    setFields((previous) => ({ ...previous, [key]: value }));
  };
  const setSetting = <K extends keyof TradeSettings>(key: K, value: TradeSettings[K]) => {
    onSettingsChange({ ...settings, [key]: value });
  };

  const pending = settings.orderType === "pending";

  return (
    <>
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-2.5">
        <Segmented
          accent="trade"
          value={settings.orderType}
          onChange={(value) => setSetting("orderType", value)}
          options={[
            { value: "market", label: "Market" },
            { value: "pending", label: "Pending" },
          ]}
        />

        <div className="grid grid-cols-2 gap-2">
          <Field label="Account">
            <select
              value={settings.account}
              onChange={(event) => setSetting("account", event.target.value)}
              className={SELECT_CLASS}
              aria-label="Account"
            >
              {ACCOUNT_OPTIONS.map((account) => (
                <option key={account} value={account}>
                  {account}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Risk %">
            <select
              value={settings.risk}
              onChange={(event) => setSetting("risk", Number(event.target.value))}
              className={SELECT_CLASS}
              aria-label="Risk percent"
            >
              {RISK_OPTIONS.map((risk) => (
                <option key={risk} value={risk}>
                  {risk}
                </option>
              ))}
            </select>
          </Field>
          <Field label="R:R">
            <select
              value={settings.rr}
              onChange={(event) => setSetting("rr", Number(event.target.value))}
              className={SELECT_CLASS}
              aria-label="Reward to risk"
            >
              {RR_OPTIONS.map((rr) => (
                <option key={rr} value={rr}>
                  {rr}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Widen">
            <select
              value={settings.widen ? "y" : "n"}
              onChange={(event) => setSetting("widen", event.target.value === "y")}
              className={SELECT_CLASS}
              aria-label="Widen stop"
            >
              <option value="n">No</option>
              <option value="y">Yes</option>
            </select>
          </Field>
        </div>

        <div className={cn("grid gap-2", pending ? "grid-cols-2" : "grid-cols-1")}>
          {pending && (
            <Field label="Entry" required>
              <input
                type="number"
                step="0.01"
                inputMode="decimal"
                value={fields.entry}
                onChange={(event) => setField("entry", event.target.value)}
                placeholder={tick ? compactPrice(tick.ask) : "2400.00"}
                aria-label="Entry price"
                className={INPUT_CLASS}
              />
            </Field>
          )}
          <Field label="Stop loss" required>
            <input
              type="number"
              step="0.01"
              inputMode="decimal"
              value={fields.stopLoss}
              onChange={(event) => setField("stopLoss", event.target.value)}
              placeholder="Stop price"
              aria-label="Stop loss"
              className={INPUT_CLASS}
            />
          </Field>
        </div>

        {pending && (
          <Field label="Cancel if hits">
            <input
              type="number"
              step="0.01"
              inputMode="decimal"
              value={fields.cancelPrice}
              onChange={(event) => setField("cancelPrice", event.target.value)}
              placeholder="e.g. 2490.00"
              aria-label="Cancel price"
              className={INPUT_CLASS}
            />
          </Field>
        )}

        <div className="grid grid-cols-[minmax(0,1fr)_76px] gap-2">
          <Field label="Smart SL">
            <input
              type="number"
              step="0.01"
              inputMode="decimal"
              value={fields.smartStop}
              onChange={(event) => setField("smartStop", event.target.value)}
              placeholder="optional"
              aria-label="Smart stop loss"
              className={INPUT_CLASS}
            />
          </Field>
          <Field label="Candle TF">
            <select
              value={fields.smartTimeframe}
              onChange={(event) => setField("smartTimeframe", event.target.value as SmartTimeframe)}
              className={SELECT_CLASS}
              aria-label="Smart stop timeframe"
            >
              {SMART_TIMEFRAMES.map((timeframe) => (
                <option key={timeframe} value={timeframe}>
                  {timeframe}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <ReadoutNote readout={readout} />

        <p className="text-[13px] leading-relaxed text-muted-foreground/70">
          Uses the bot&rsquo;s trade symbol (XAUUSD unless changed on the server), not the chart
          symbol.
        </p>
      </div>

      <CommandDock
        command={command}
        hint={pending ? "Pending order" : "Market order"}
        accent="trade"
        testId="ca-command-trade"
        empty="Add a stop loss to build the command."
      />
    </>
  );
}

function LaterTab({
  settings,
  onSettingsChange,
}: {
  settings: TradeSettings;
  onSettingsChange: (settings: TradeSettings) => void;
}) {
  const [fields, setFields] = useState<LaterFields>({
    time: "06:00",
    bandLow: "",
    bandHigh: "",
    entry: "",
    stopLoss: "",
    smartStop: "",
    smartTimeframe: "M5",
    cancelPrice: "",
  });

  const command = useMemo(() => buildLaterCommand(settings, fields), [settings, fields]);
  const readout = useMemo(() => laterReadout(fields), [fields]);

  const setField = <K extends keyof LaterFields>(key: K, value: LaterFields[K]) => {
    setFields((previous) => ({ ...previous, [key]: value }));
  };
  const setSetting = <K extends keyof TradeSettings>(key: K, value: TradeSettings[K]) => {
    onSettingsChange({ ...settings, [key]: value });
  };

  return (
    <>
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-2.5">
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          One shot: at the set time, if price is inside the band, the bot places this pending order.
          Cancel any time with <span className="font-mono text-foreground">/later off</span>.
        </p>

        <div className="grid grid-cols-2 gap-2">
          <Field label="Time">
            <input
              type="time"
              value={fields.time}
              onChange={(event) => setField("time", event.target.value)}
              className={cn(INPUT_CLASS, "[color-scheme:dark]")}
              aria-label="Scheduled time"
            />
          </Field>
          <Field label="Account">
            <select
              value={settings.account}
              onChange={(event) => setSetting("account", event.target.value)}
              className={SELECT_CLASS}
              aria-label="Account"
            >
              {ACCOUNT_OPTIONS.map((account) => (
                <option key={account} value={account}>
                  {account}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Risk %">
            <select
              value={settings.risk}
              onChange={(event) => setSetting("risk", Number(event.target.value))}
              className={SELECT_CLASS}
              aria-label="Risk percent"
            >
              {RISK_OPTIONS.map((risk) => (
                <option key={risk} value={risk}>
                  {risk}
                </option>
              ))}
            </select>
          </Field>
          <Field label="R:R">
            <select
              value={settings.rr}
              onChange={(event) => setSetting("rr", Number(event.target.value))}
              className={SELECT_CLASS}
              aria-label="Reward to risk"
            >
              {RR_OPTIONS.map((rr) => (
                <option key={rr} value={rr}>
                  {rr}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Field label="Band low" required>
            <input
              type="number"
              step="0.01"
              inputMode="decimal"
              value={fields.bandLow}
              onChange={(event) => setField("bandLow", event.target.value)}
              placeholder="e.g. 4330.00"
              aria-label="Band low"
              className={INPUT_CLASS}
            />
          </Field>
          <Field label="Band high" required>
            <input
              type="number"
              step="0.01"
              inputMode="decimal"
              value={fields.bandHigh}
              onChange={(event) => setField("bandHigh", event.target.value)}
              placeholder="e.g. 4350.00"
              aria-label="Band high"
              className={INPUT_CLASS}
            />
          </Field>
          <Field label="Entry" required>
            <input
              type="number"
              step="0.01"
              inputMode="decimal"
              value={fields.entry}
              onChange={(event) => setField("entry", event.target.value)}
              placeholder="4336.00"
              aria-label="Entry price"
              className={INPUT_CLASS}
            />
          </Field>
          <Field label="Stop loss" required>
            <input
              type="number"
              step="0.01"
              inputMode="decimal"
              value={fields.stopLoss}
              onChange={(event) => setField("stopLoss", event.target.value)}
              placeholder="4330.00"
              aria-label="Stop loss"
              className={INPUT_CLASS}
            />
          </Field>
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_76px] gap-2">
          <Field label="Smart SL">
            <input
              type="number"
              step="0.01"
              inputMode="decimal"
              value={fields.smartStop}
              onChange={(event) => setField("smartStop", event.target.value)}
              placeholder="optional"
              aria-label="Smart stop loss"
              className={INPUT_CLASS}
            />
          </Field>
          <Field label="Candle TF">
            <select
              value={fields.smartTimeframe}
              onChange={(event) => setField("smartTimeframe", event.target.value as SmartTimeframe)}
              className={SELECT_CLASS}
              aria-label="Smart stop timeframe"
            >
              {SMART_TIMEFRAMES.map((timeframe) => (
                <option key={timeframe} value={timeframe}>
                  {timeframe}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Field label="Cancel if hits">
            <input
              type="number"
              step="0.01"
              inputMode="decimal"
              value={fields.cancelPrice}
              onChange={(event) => setField("cancelPrice", event.target.value)}
              placeholder="optional"
              aria-label="Cancel price"
              className={INPUT_CLASS}
            />
          </Field>
          <Field label="Widen">
            <select
              value={settings.widen ? "y" : "n"}
              onChange={(event) => setSetting("widen", event.target.value === "y")}
              className={SELECT_CLASS}
              aria-label="Widen stop"
            >
              <option value="n">No</option>
              <option value="y">Yes</option>
            </select>
          </Field>
        </div>

        <ReadoutNote readout={readout} />
      </div>

      <CommandDock
        command={command}
        hint="Scheduled pending"
        accent="later"
        testId="ca-command-later"
        empty="Time, band and entry/stop are required."
      />
    </>
  );
}

function AlertsTab({
  symbol,
  mode,
  onModeChange,
  cancelCondition,
  onCancelConditionChange,
}: {
  symbol: string;
  mode: AlertMode;
  onModeChange: (mode: AlertMode) => void;
  cancelCondition: CancelConditionFields;
  onCancelConditionChange: (next: CancelConditionFields) => void;
}) {
  const [price, setPrice] = useState<PriceAlertFields>({
    price: "",
    notes: "",
    broadcast: false,
  });
  const [candle, setCandle] = useState<Omit<CandleAlertFields, "symbol">>({
    timeframe: "M5",
    price: "",
    direction: "above",
    notes: "",
    broadcast: false,
  });
  // The candle alert follows the chart symbol until the user types their own.
  const [symbolOverride, setSymbolOverride] = useState<string | null>(null);
  const candleSymbol = symbolOverride ?? (symbol || "XAUUSD");

  const command = useMemo(() => {
    if (mode === "price") return buildPriceAlertCommand(price);
    if (mode === "candle") return buildCandleAlertCommand({ ...candle, symbol: candleSymbol });
    return buildCancelConditionCommand(cancelCondition);
  }, [mode, price, candle, candleSymbol, cancelCondition]);

  const hint =
    mode === "price" ? "Bot default symbol" : mode === "candle" ? "Candle close" : "Existing order";

  return (
    <>
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-2.5">
        <Segmented
          accent="alerts"
          value={mode}
          onChange={onModeChange}
          options={[
            { value: "price", label: "Price" },
            { value: "candle", label: "Candle" },
            { value: "ocancel", label: "Order" },
          ]}
        />

        {mode === "price" && (
          <>
            <Field label="Price" required>
              <input
                type="number"
                step="0.01"
                inputMode="decimal"
                value={price.price}
                onChange={(event) => setPrice({ ...price, price: event.target.value })}
                placeholder="2450.00"
                aria-label="Alert price"
                className={INPUT_CLASS}
              />
            </Field>
            <Field label="Notes">
              <input
                type="text"
                value={price.notes}
                onChange={(event) => setPrice({ ...price, notes: event.target.value })}
                list="ca-note-presets"
                placeholder="ChoCh, BoS, LTF ChoCh, LTF BoS…"
                aria-label="Alert notes"
                className={cn(INPUT_CLASS, "font-sans")}
              />
            </Field>
            <BroadcastCheckbox
              checked={price.broadcast}
              onChange={(broadcast) => setPrice({ ...price, broadcast })}
            />
            <p className="text-[13px] leading-relaxed text-muted-foreground/70">
              Price alerts watch the bot&rsquo;s configured symbol.
            </p>
          </>
        )}

        {mode === "candle" && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Timeframe">
                <select
                  value={candle.timeframe}
                  onChange={(event) =>
                    setCandle({ ...candle, timeframe: event.target.value as AlertTimeframe })
                  }
                  className={SELECT_CLASS}
                  aria-label="Candle timeframe"
                >
                  {ALERT_TIMEFRAMES.map((timeframe) => (
                    <option key={timeframe} value={timeframe}>
                      {timeframe}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Direction">
                <select
                  value={candle.direction}
                  onChange={(event) =>
                    setCandle({ ...candle, direction: event.target.value as AlertDirection })
                  }
                  className={SELECT_CLASS}
                  aria-label="Candle close direction"
                >
                  <option value="above">Above</option>
                  <option value="below">Below</option>
                </select>
              </Field>
            </div>
            <Field label="Symbol">
              <input
                type="text"
                value={candleSymbol}
                onChange={(event) => setSymbolOverride(event.target.value)}
                placeholder="XAUUSD"
                aria-label="Candle alert symbol"
                className={cn(INPUT_CLASS, "font-sans uppercase")}
              />
            </Field>
            <Field label="Price" required>
              <input
                type="number"
                step="0.01"
                inputMode="decimal"
                value={candle.price}
                onChange={(event) => setCandle({ ...candle, price: event.target.value })}
                placeholder="2450.00"
                aria-label="Candle alert price"
                className={INPUT_CLASS}
              />
            </Field>
            <Field label="Notes">
              <input
                type="text"
                value={candle.notes}
                onChange={(event) => setCandle({ ...candle, notes: event.target.value })}
                list="ca-note-presets"
                placeholder="ChoCh, BoS, LTF ChoCh, LTF BoS…"
                aria-label="Candle alert notes"
                className={cn(INPUT_CLASS, "font-sans")}
              />
            </Field>
            <BroadcastCheckbox
              checked={candle.broadcast}
              onChange={(broadcast) => setCandle({ ...candle, broadcast })}
            />
            <p className="text-[13px] leading-relaxed text-muted-foreground/70">
              Fires when the candle closes {candle.direction} the price, not when it trades through.
            </p>
          </>
        )}

        {mode === "ocancel" && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Order id" required>
                <input
                  type="text"
                  inputMode="numeric"
                  value={cancelCondition.orderId}
                  onChange={(event) =>
                    onCancelConditionChange({ ...cancelCondition, orderId: event.target.value })
                  }
                  placeholder="4467051"
                  aria-label="Order id"
                  className={INPUT_CLASS}
                />
              </Field>
              <Field label="Cancel price" required>
                <input
                  type="number"
                  step="0.01"
                  inputMode="decimal"
                  value={cancelCondition.price}
                  onChange={(event) =>
                    onCancelConditionChange({ ...cancelCondition, price: event.target.value })
                  }
                  placeholder="2490.00"
                  aria-label="Cancel condition price"
                  className={INPUT_CLASS}
                />
              </Field>
            </div>
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              Sets or amends the cancel condition on an existing unfilled order. If price touches
              the level before the fill, the bot cancels it. Re-running on the same id replaces the
              previous level.
            </p>
            <p className="text-[13px] leading-relaxed text-muted-foreground/70">
              Grab ids from the Orders tab, or use <span className="font-mono">Amend</span> on an
              order that already has a cancel condition.
            </p>
          </>
        )}
      </div>

      <CommandDock
        command={command}
        hint={hint}
        accent="alerts"
        testId="ca-command-alerts"
        empty={
          mode === "ocancel"
            ? "Order id and cancel price are required."
            : "Add a price to build the command."
        }
      />
    </>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-[13px] font-medium text-muted-foreground">
        {label}
        {required && <span className="ml-0.5 text-sell">*</span>}
      </span>
      {children}
    </label>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  accent,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
  accent: PanelTab;
}) {
  return (
    <div className="flex rounded-md border border-border bg-input p-0.5" role="group">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex-1 rounded px-2 py-1 text-[13px] font-semibold transition-colors",
              selected
                ? ACCENT[accent].active
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function BroadcastCheckbox({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-3 w-3 accent-[#1e4bd2]"
      />
      Alert all subscribers
    </label>
  );
}

function ReadoutNote({ readout }: { readout: Readout | null }) {
  if (!readout) return null;
  return (
    <div
      className={cn(
        "rounded-md border px-2 py-1.5 text-[13px] leading-relaxed",
        readout.tone === "warn"
          ? "border-warning/30 bg-warning/10 text-warning"
          : "border-border bg-secondary/40 text-muted-foreground",
      )}
    >
      {readout.text}
    </div>
  );
}

function CommandDock({
  command,
  hint,
  accent,
  testId,
  empty,
}: {
  command: string | null;
  hint: string;
  accent: PanelTab;
  testId: string;
  empty: string;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = () => {
    if (!command) return;
    void copyText(command).then((ok) => {
      if (ok) setCopied(true);
    });
  };

  return (
    <div className="shrink-0 space-y-1.5 border-t border-border bg-secondary px-2.5 py-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-medium text-muted-foreground">Command</span>
        <span className="truncate text-[13px] text-muted-foreground/60">{hint}</span>
      </div>

      <div
        className="max-h-24 select-all overflow-auto whitespace-pre-wrap break-normal rounded border border-border bg-input px-2 py-1.5 font-mono text-[13px] leading-snug text-foreground"
        data-testid={testId}
      >
        {command ?? <span className="text-muted-foreground/50">{empty}</span>}
      </div>

      <button
        type="button"
        onClick={copy}
        disabled={!command}
        className={cn(
          "flex h-7 w-full items-center justify-center gap-1.5 rounded-md text-[13px] font-semibold transition-opacity disabled:cursor-not-allowed disabled:opacity-35",
          ACCENT[accent].active,
        )}
      >
        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
        {copied ? "Copied" : "Copy command"}
      </button>
    </div>
  );
}

function readTradeSettings(): TradeSettings {
  const saved = safeStorage.getJSON<Partial<TradeSettings>>(SETTINGS_KEY, {});
  const risk = typeof saved.risk === "number" ? saved.risk : DEFAULT_TRADE_SETTINGS.risk;
  const rr = typeof saved.rr === "number" ? saved.rr : DEFAULT_TRADE_SETTINGS.rr;

  return {
    orderType: saved.orderType === "pending" ? "pending" : "market",
    account:
      typeof saved.account === "string" && saved.account.trim()
        ? saved.account
        : DEFAULT_TRADE_SETTINGS.account,
    risk: (RISK_OPTIONS as readonly number[]).includes(risk) ? risk : DEFAULT_TRADE_SETTINGS.risk,
    rr: (RR_OPTIONS as readonly number[]).includes(rr) ? rr : DEFAULT_TRADE_SETTINGS.rr,
    widen: saved.widen === true,
  };
}

/** `4,321.5` — enough precision for FX and gold without trailing zero noise. */
function compactPrice(value: number): string {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 5 }).format(value);
}
