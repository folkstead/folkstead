import type { ReactNode } from "react";

/** Keep short phrases together when they fit, with dividers only between phrases on the same line. */
export function SummaryPhrases({ parts }: { parts: readonly ReactNode[] }) {
  return <span className="summary-phrases">{parts.filter(Boolean).map((part, index) =>
    <span className="summary-phrase" key={index}>
      {index > 0 && <span className="summary-divider" aria-hidden="true">{" · "}</span>}{part}
    </span>,
  )}</span>;
}
