/** A screw that does not reach through its nut, said where it is listed. */
import { formatLength } from "@loft/design";

import { useDocumentLengthUnit } from "../units/documentUnit";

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
  const edit =
    where === "tree" ? "Click Edit" : "Click Edit in the component list";
  return (
    <p
      role="note"
      data-testid={testId}
      className={`font-body text-xs text-flag ${where === "tree" ? "px-2 pb-1.5 pl-8" : "mt-0.5"}`}
    >
      <span aria-hidden>⚠ </span>
      Too short: it ends{" "}
      {formatLength(missing, unit, {
        maxFractionDigits: 2,
      })}{" "}
      before the nut&apos;s outer face. {edit} and set Length to From the parts.
    </p>
  );
}
