"use client";

import { useId, useState } from "react";
import {
  NOTICE_TEXT,
  STEPS,
  UNAVAILABLE_EXTRA,
  detectBrowser,
  rememberNoticeDismissed,
  type NoticeKind,
} from "./accelNotice";
import type { RevealGate } from "./controller";

/**
 * The one dismissible line (D9). Loaded only when the notice applies. Text
 * buttons: "How to turn it on" opens the steps for the visitor's browser;
 * "Dismiss" hides the line and remembers it. While the steps are open the
 * reveal waits (decision O3). Fades with the label when the expansion starts
 * (`data-loader-fade`).
 */
export default function LoaderNotice({
  kind,
  gate,
  onDismiss,
}: {
  kind: NoticeKind;
  gate: RevealGate;
  onDismiss: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [browser] = useState(() => detectBrowser());
  const stepsId = useId();

  const toggle = () => {
    const next = !open;
    setOpen(next);
    gate.setStepsOpen(next);
  };
  const dismiss = () => {
    gate.setStepsOpen(false);
    rememberNoticeDismissed();
    onDismiss();
  };
  const steps = STEPS[browser];

  return (
    <div role="note" className="studio-loader-notice" data-loader-fade="" data-loader-notice={kind}>
      <p>{NOTICE_TEXT[kind]}</p>
      <div className="studio-loader-notice-actions">
        <button type="button" aria-expanded={open} aria-controls={stepsId} onClick={toggle}>
          How to turn it on
        </button>
        {" · "}
        <button type="button" onClick={dismiss}>
          Dismiss
        </button>
      </div>
      {open ? (
        <ol id={stepsId}>
          {steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
          {kind === "accel-unavailable" ? <li>{UNAVAILABLE_EXTRA}</li> : null}
        </ol>
      ) : null}
    </div>
  );
}
