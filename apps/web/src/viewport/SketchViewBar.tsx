import { ToolButton, ViewFitIcon } from "@loft/design";

import { UnitWord } from "../components/UnitWord";
import { FIT_KEY } from "./useSketchFraming";

/**
 * The sketcher's view rail: Fit (F-11), and the unit its sizes are typed in.
 *
 * The part rail's frame, icon and key, SEATED BESIDE THE REFERENCE CUBE — not
 * on the part rail's bottom-centre seat, and that is measured, not taste. In
 * the part workspace a click on the canvas orbits or selects; in the sketcher
 * every click on the canvas DRAWS, so opaque chrome in the drawing field
 * steals drawing clicks. Bottom-centre is the worst place in that field: the
 * sketch rig parks the plane origin at the centre of the frame, so the plane's
 * -Y axis runs straight down into that seat. Measured at 1280x800: plane
 * (0, -55) mm projected to (640, 716) and `elementFromPoint` there returned
 * THIS button, so a line started on the axis became a Fit instead
 * (`constraints.spec` "laptop: the new glyphs stay usable" went red). The
 * cube's corner is already chrome and is off both axes, and the pair reads as
 * one instrument: orientation, and framing, side by side.
 *
 * It is not the part rail with buttons hidden: the named
 * snaps and the projection toggle are absent because the sketch rig holds the
 * view normal-on to the plane and in parallel (see `ProjectionRig`), and a
 * control that cannot do what it says is chrome that lies (mandate 3a-c). The
 * reference cube already carries orientation here (`AuthoringViewCube`).
 *
 * The label says "Fit sketch" because that is what it frames — the drawn
 * profile, not the model — and a verb must name what it does.
 */
export function SketchViewBar({ onFit }: { onFit: () => void }) {
  return (
    // The cube's own seat box (the tokens `ViewCube` is placed with), inert,
    // so the bar can hang off its LEFT edge centred on the cube without a
    // single new number. `!pointer-events-none` beats the HUD layer's
    // `[&>*]:pointer-events-auto`: this box overlaps the cube and must never
    // take a click meant for it.
    <div className="!pointer-events-none absolute bottom-view-cube right-view-cube h-view-cube w-view-cube">
      <div
        data-testid="sketch-view-bar"
        role="toolbar"
        aria-label="Sketch view"
        // Charged as chrome, so a fit frames the sketch clear of it
        // (`fitFraming.ts`).
        data-viewport-chrome="view-bar"
        className="pointer-events-auto absolute right-full top-1/2 mr-2 flex -translate-y-1/2 items-stretch border border-hairline bg-anvil shadow-float"
      >
        <ToolButton
          icon={<ViewFitIcon />}
          label="Fit sketch"
          caption="Frame everything drawn on this plane"
          {...(FIT_KEY === null ? {} : { shortcut: FIT_KEY })}
          tooltipSide="top"
          data-testid="sketch-view-fit"
          onClick={onFit}
        />
        <UnitWord />
      </div>
    </div>
  );
}
