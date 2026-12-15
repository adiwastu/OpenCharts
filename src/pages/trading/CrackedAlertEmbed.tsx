import { useCallback, useEffect, useRef } from "react";

export const CRACKED_ALERT_ORIGIN = "https://alert.hotland3x3.my.id";
export const CRACKED_ALERT_UI_URL = `${CRACKED_ALERT_ORIGIN}/ui.html`;
export const CRACKED_ALERT_PREFILL_MESSAGE = "opencharts:cracked-alert-prefill";

/**
 * Stable bridge shape for a future "use this drawing's values in the alert"
 * action. The native alert page will read this via postMessage; keeping the
 * shape here means the chart side does not need to change when that lands.
 */
export interface CrackedAlertPrefill {
  source?: "drawing" | "chart";
  symbol?: string;
  side?: "BUY" | "SELL" | "buy" | "sell";
  entry?: number;
  stopLoss?: number;
  takeProfit?: number;
  price?: number;
  timeframe?: string;
  notes?: string;
}

interface CrackedAlertEmbedProps {
  /** Optional values to prefill in the native bot UI (future bridge). */
  prefill?: CrackedAlertPrefill;
}

/**
 * The bot's own page, embedded verbatim. This intentionally avoids a copied
 * React implementation so the panel always follows crackedalert's latest UI.
 */
export function CrackedAlertEmbed({ prefill }: CrackedAlertEmbedProps) {
  const frameRef = useRef<HTMLIFrameElement>(null);

  const sendPrefill = useCallback(() => {
    if (!prefill) return;
    frameRef.current?.contentWindow?.postMessage(
      {
        type: CRACKED_ALERT_PREFILL_MESSAGE,
        version: 1,
        prefill,
      },
      CRACKED_ALERT_ORIGIN,
    );
  }, [prefill]);

  useEffect(() => {
    sendPrefill();
  }, [sendPrefill]);

  return (
    <div className="h-full w-full bg-white">
      <iframe
        ref={frameRef}
        src={CRACKED_ALERT_UI_URL}
        title="Cracked Alert"
        className="h-full w-full border-0"
        allow="clipboard-read; clipboard-write"
        referrerPolicy="no-referrer"
        onLoad={sendPrefill}
      />
    </div>
  );
}
