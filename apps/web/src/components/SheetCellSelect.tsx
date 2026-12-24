/** Choosing the sheet's size or scale where the title block prints it. */
import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import type { ComposedSheet } from "../api/drawings";
import { type CellBox, cellBox } from "./SheetCellEditor";

export function SheetCellSelect({
  svgRef,
  composed,
  cellKey,
  label,
  value,
  onChoose,
  onClose,
  children,
}: {
  svgRef: RefObject<SVGSVGElement | null>;
  composed: ComposedSheet;
  cellKey: string;
  label: string;
  value: string;
  onChoose: (value: string) => void;
  onClose: () => void;
  /** The options. */
  children: ReactNode;
}) {
  const [box, setBox] = useState<CellBox | null>(null);
  const field = useRef<HTMLSelectElement>(null);
  useLayoutEffect(() => {
    const place = () => setBox(cellBox(svgRef.current, cellKey));
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [svgRef, cellKey, composed]);
  const placed = box !== null;
  useLayoutEffect(() => {
    if (!placed) return;
    field.current?.focus();
    try {
      field.current?.showPicker();
    } catch {
      // Not every browser opens a list from code; the field has the focus.
    }
  }, [placed]);
  if (box === null) return null;
  return (
    <select
      ref={field}
      data-testid="sheet-cell-select"
      aria-label={label}
      value={value}
      style={box}
      className="absolute z-10 rounded-sm border border-brass bg-carbide px-1 font-data text-sm text-mist shadow-float outline-none"
      onChange={(event) => {
        onChoose(event.currentTarget.value);
        onClose();
      }}
      onBlur={onClose}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") onClose();
      }}
    >
      {children}
    </select>
  );
}
