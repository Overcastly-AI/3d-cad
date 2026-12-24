/**
 * SheetIssueStrip — does the strip say what the composer measured, and is its
 * action real?
 *
 * Two rendering questions no pure test can reach. (1) The strip must print the
 * COMPOSER's sentence, not a client paraphrase — that sentence is the same one
 * stamped on the PDF, and a second phrase table here is exactly how the screen
 * and the print start disagreeing (the defect this whole item exists to fix).
 * (2) "Auto-place" must be offered only for views the write can actually move: a
 * pair the composer placed itself cannot be fixed by another auto-layout pass, so
 * a button there would be chrome that only decorates (design mandate 3c).
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type {
  ComposedLayoutIssue,
  OmittedPart,
  ViewProjection,
} from "../api/drawings";
import { SheetIssueStrip } from "./SheetIssueStrip";

function overlap(
  views: [ViewProjection, ViewProjection] = ["front", "top"],
): ComposedLayoutIssue {
  return {
    code: "views_overlap",
    severity: "error",
    views,
    overlap_x_mm: 6.33,
    overlap_y_mm: 60,
    clearance_mm: 0,
    message:
      "FRONT / TOP VIEWS OVERLAP BY 6.33 x 60.00 MM - REPOSITION BEFORE RELEASE",
    at: { x_mm: 13, y_mm: 15 },
  };
}

function crowded(): ComposedLayoutIssue {
  return {
    code: "views_crowded",
    severity: "warning",
    views: ["top", "iso"],
    overlap_x_mm: -0.7,
    overlap_y_mm: -20,
    clearance_mm: 0.7,
    message:
      "TOP / ISOMETRIC VIEWS CLEAR BY ONLY 0.70 MM (MINIMUM 4.00 MM) - CROWDED SHEET",
    at: { x_mm: 13, y_mm: 19.2 },
  };
}

/** One view whose ink leaves the drafting border: a single view, no partner. */
function offSheet(view: ViewProjection = "front"): ComposedLayoutIssue {
  return {
    code: "off_sheet",
    severity: "error",
    views: [view],
    overlap_x_mm: 13,
    overlap_y_mm: -45,
    clearance_mm: 0,
    message:
      "FRONT VIEW RUNS 13.00 MM PAST THE RIGHT BORDER AND 3.00 MM PAST THE PAPER EDGE - REPOSITION OR USE A LARGER SHEET BEFORE RELEASE",
    at: { x_mm: 13, y_mm: 15 },
  };
}

const NONE: ReadonlySet<ViewProjection> = new Set();

describe("SheetIssueStrip", () => {
  it("renders nothing for a clean sheet", () => {
    const { container } = render(
      <SheetIssueStrip issues={[]} handPlaced={NONE} onAutoPlace={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("prints the composer's own sentence, verbatim", () => {
    render(
      <SheetIssueStrip
        issues={[overlap()]}
        handPlaced={NONE}
        onAutoPlace={vi.fn()}
      />,
    );
    expect(screen.getByTestId("sheet-issue-message")).toHaveTextContent(
      "FRONT / TOP VIEWS OVERLAP BY 6.33 x 60.00 MM - REPOSITION BEFORE RELEASE",
    );
  });

  it("interrupts for a collision and merely reports a crowded pair", () => {
    const { unmount } = render(
      <SheetIssueStrip
        issues={[overlap()]}
        handPlaced={NONE}
        onAutoPlace={vi.fn()}
      />,
    );
    expect(screen.getByTestId("sheet-issue-strip")).toHaveAttribute(
      "role",
      "alert",
    );
    unmount();

    render(
      <SheetIssueStrip
        issues={[crowded()]}
        handPlaced={NONE}
        onAutoPlace={vi.fn()}
      />,
    );
    expect(screen.getByTestId("sheet-issue-strip")).toHaveAttribute(
      "role",
      "status",
    );
  });

  it("counts every issue and stamps each row's severity", () => {
    render(
      <SheetIssueStrip
        issues={[overlap(), crowded()]}
        handPlaced={NONE}
        onAutoPlace={vi.fn()}
      />,
    );
    expect(screen.getByTestId("sheet-issue-count")).toHaveTextContent("2");
    const rows = screen.getAllByTestId("sheet-issue-row");
    expect(rows).toHaveLength(2);
    expect(
      within(rows[0] as HTMLElement).getByTestId("sheet-issue-severity"),
    ).toHaveTextContent("ERROR");
    expect(
      within(rows[1] as HTMLElement).getByTestId("sheet-issue-severity"),
    ).toHaveTextContent("WARNING");
  });

  it("offers auto-place ONLY for the hand-placed views of the pair", () => {
    const onAutoPlace = vi.fn();
    render(
      <SheetIssueStrip
        issues={[overlap(["front", "top"])]}
        handPlaced={new Set<ViewProjection>(["top"])}
        onAutoPlace={onAutoPlace}
      />,
    );
    const action = screen.getByTestId("sheet-issue-autoplace");
    expect(action).toHaveAccessibleName("Return the Top view to auto-layout");
    fireEvent.click(action);
    expect(onAutoPlace).toHaveBeenCalledWith(["top"]);
  });

  it("names both views when both were hand-placed", () => {
    render(
      <SheetIssueStrip
        issues={[overlap(["front", "top"])]}
        handPlaced={new Set<ViewProjection>(["front", "top"])}
        onAutoPlace={vi.fn()}
      />,
    );
    expect(screen.getByTestId("sheet-issue-autoplace")).toHaveAccessibleName(
      "Return the Front and Top views to auto-layout",
    );
  });

  it("advises instead of offering a no-op reset when nothing was hand-placed", () => {
    render(
      <SheetIssueStrip
        issues={[overlap()]}
        handPlaced={NONE}
        onAutoPlace={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("sheet-issue-autoplace")).toBeNull();
    expect(screen.getByTestId("sheet-issue-advice")).toHaveTextContent(
      "Choose a larger sheet or a smaller scale",
    );
  });

  it("shows a view that runs off the sheet as an error row", () => {
    render(
      <SheetIssueStrip
        issues={[offSheet()]}
        handPlaced={NONE}
        onAutoPlace={vi.fn()}
      />,
    );
    expect(screen.getByTestId("sheet-issue-strip")).toHaveAttribute(
      "role",
      "alert",
    );
    const row = screen.getByTestId("sheet-issue-row");
    expect(row).toHaveAttribute("data-issue-code", "off_sheet");
    expect(within(row).getByTestId("sheet-issue-severity")).toHaveTextContent(
      "ERROR",
    );
    expect(within(row).getByTestId("sheet-issue-message")).toHaveTextContent(
      "FRONT VIEW RUNS 13.00 MM PAST THE RIGHT BORDER",
    );
    expect(within(row).getByTestId("sheet-issue-advice")).toHaveTextContent(
      "Choose a larger sheet or a smaller scale",
    );
  });

  it("offers auto-place for a hand-placed view that runs off the sheet", () => {
    const onAutoPlace = vi.fn();
    render(
      <SheetIssueStrip
        issues={[offSheet("front")]}
        handPlaced={new Set<ViewProjection>(["front"])}
        onAutoPlace={onAutoPlace}
      />,
    );
    const action = screen.getByTestId("sheet-issue-autoplace");
    expect(action).toHaveAccessibleName("Return the Front view to auto-layout");
    fireEvent.click(action);
    expect(onAutoPlace).toHaveBeenCalledWith(["front"]);
  });

  it("rests its actions while a placement write is in flight", () => {
    const onAutoPlace = vi.fn();
    render(
      <SheetIssueStrip
        issues={[overlap()]}
        handPlaced={new Set<ViewProjection>(["front"])}
        onAutoPlace={onAutoPlace}
        busy
      />,
    );
    const action = screen.getByTestId("sheet-issue-autoplace");
    expect(action).toBeDisabled();
    fireEvent.click(action);
    expect(onAutoPlace).not.toHaveBeenCalled();
  });
});

describe("SheetIssueStrip — parts that failed to build (ASM-FAILED-PART-API)", () => {
  it("lists a part drawn without the features that failed", () => {
    render(
      <SheetIssueStrip
        issues={[]}
        handPlaced={new Set()}
        onAutoPlace={() => {}}
        incompleteParts={[
          {
            name: "Bracket",
            part_document_id: "p1",
            code: "part_incomplete",
            message: "1 feature was not built, so the part is not complete.",
            occurrences: 1,
          },
        ]}
        onOpenPart={() => {}}
      />,
    );
    const row = screen.getByTestId("sheet-issue-row");
    expect(row).toHaveAttribute("data-issue-code", "part_incomplete");
    expect(row).toHaveTextContent(
      "Bracket: 1 feature was not built, so the part is not complete.",
    );
    expect(screen.getByTestId("sheet-issue-open-part")).toBeVisible();
  });

  const arm: OmittedPart = {
    name: "Crank arm",
    part_document_id: "7a0c2a52-0000-4000-8000-00000000c0a7",
    code: "profile_unsupported",
    message: "The sketch has no closed profile.",
    occurrences: 2,
  };

  it("shows a warning row naming the part on an otherwise clean sheet", () => {
    const onOpenPart = vi.fn();
    render(
      <SheetIssueStrip
        issues={[]}
        handPlaced={new Set()}
        onAutoPlace={() => {}}
        failedParts={[arm]}
        onOpenPart={onOpenPart}
      />,
    );
    const strip = screen.getByTestId("sheet-issue-strip");
    expect(strip).toHaveAttribute("data-severity", "warning");
    expect(screen.getByTestId("sheet-issue-count")).toHaveTextContent("1");
    const row = screen.getByTestId("sheet-issue-row");
    expect(row).toHaveAttribute("data-issue-code", "part_failed");
    expect(within(row).getByTestId("sheet-issue-message")).toHaveTextContent(
      "Crank arm failed to build, so these views leave out 2 bodies: The sketch has no closed profile.",
    );
    fireEvent.click(within(row).getByTestId("sheet-issue-open-part"));
    expect(onOpenPart).toHaveBeenCalledWith(arm.part_document_id);
  });

  it("stays hidden for a clean sheet of a healthy assembly", () => {
    render(
      <SheetIssueStrip
        issues={[]}
        handPlaced={new Set()}
        onAutoPlace={() => {}}
        failedParts={[]}
      />,
    );
    expect(screen.queryByTestId("sheet-issue-strip")).toBeNull();
  });

  it("lists a note off the sheet, which belongs to no view", () => {
    const message =
      'NOTE "HEAT TREAT 58-62 HRC" RUNS 14.00 MM PAST THE RIGHT BORDER - REPOSITION OR USE A LARGER SHEET BEFORE RELEASE';
    render(
      <SheetIssueStrip
        issues={[{ ...offSheet(), views: [], message }]}
        handPlaced={new Set<ViewProjection>(["front"])}
        onAutoPlace={vi.fn()}
      />,
    );
    expect(screen.getByTestId("sheet-issue-message").textContent).toBe(message);
    expect(screen.queryByTestId("sheet-issue-autoplace")).toBeNull();
  });
});
