/** A screw that does not reach through its nut, said where it is listed. */
import { formatLength, type LengthUnit } from "@loft/design";

import { BROWSER_NOTE } from "./partBrowser/browserNote";
import { useDocumentLengthUnit } from "../units/documentUnit";

/** To two decimals, or as many as it takes not to read as zero. */
export function shortBy(missing: number, unit: LengthUnit): string {
  for (let digits = 2; digits < 8; digits += 1) {
    const text = formatLength(missing, unit, { maxFractionDigits: digits });
    if (parseFloat(text) !== 0) return text;
  }
  return formatLength(missing, unit, { maxFractionDigits: 8 });
}

export function ShortScrewNote({
  missing,
  where,
  testId,
}: {
  /** How far it ends before the nut's outer face (mm); undefined: it reaches. */
  missing: number | undefined;
  where: "tree" | "parts-list";
  testId: string;
}) {
  const unit = useDocumentLengthUnit();
  if (missing === undefined) return null;
  return (
    <p
      role="note"
      data-testid={testId}
      className={`font-body text-xs ${where === "tree" ? BROWSER_NOTE : "mt-0.5 text-flag"}`}
    >
      {where === "tree" ? null : <span aria-hidden>⚠ </span>}
      Too short: it ends {shortBy(missing, unit)} before the nut&apos;s outer
      face. Edit the fastener and set Length to From the parts.
    </p>
  );
}
