export type AlertCaptureStep = "stopLoss" | "entry" | "done";
export type AlertCaptureField = "stopLoss" | "entry";
export type AlertCaptureSide = "LONG" | "SHORT";

export interface AlertCaptureState {
  step: AlertCaptureStep;
  stopLoss: number | null;
  entry: number | null;
  side: AlertCaptureSide | null;
  visible: boolean;
}

export const INITIAL_ALERT_CAPTURE: AlertCaptureState = {
  step: "stopLoss",
  stopLoss: null,
  entry: null,
  side: null,
  visible: false,
};

/** Pending orders are long when entry sits above the stop, short below it. */
export function alertCaptureSide(
  entry: number | null,
  stopLoss: number | null,
): AlertCaptureSide | null {
  if (entry == null || stopLoss == null || entry === stopLoss) return null;
  return entry > stopLoss ? "LONG" : "SHORT";
}
