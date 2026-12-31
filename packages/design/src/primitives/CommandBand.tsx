/**
 * CommandBand — the document's tools, in the one row above the model.
 *
 * 1. **What fits is MEASURED, never breakpoint arithmetic.** The band reads the
 *    natural width of its row and keeps the widest set of words that fits, one
 *    `labelPriority` level at a time, highest first. Levels go together, so
 *    the result is a prefix of the declared order and never depends on which
 *    word happens to be short. It measures again when its width or its
 *    content changes, so a new group cannot make the rule stale.
 *
 * 2. **No tool is ever out of reach.** With no word left and still no room,
 *    tools go into their group's menu, lowest priority first. A group with
 *    tools of its own priority keeps those (Fillet, Hole) and gives up the
 *    rest; only when that is not enough does it fold away under its name.
 *
 * 3. **It is one Tab stop** (`useRovingTabStop`): a `role="toolbar"` whose
 *    buttons are walked with the arrows. Anything hung below the band with
 *    controls of its own carries `data-band-overlay`.
 *
 * `data-band-tier` reports the outcome (`labeled`, `mixed`, `icon`, `folded`);
 * each group, or tool with a priority of its own, carries `data-labels`, and a
 * folded group `data-folded` (`rare`: all but its own-priority tools; `on`). The CSS in `ToolButton` and `ToolGroup` reads
 * those.
 *
 * The row it sits in (`Toolbar`) owns the frame: the stacking layer and the
 * sideways clip. The band is not positioned, so what it hangs into the view
 * hangs from the row.
 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { HTMLAttributes } from "react";

import { cx } from "../cx";
import { useRovingTabStop } from "./useRovingTabStop";

/** What fitted: every word, some, none, or not even every tool. */
export type CommandBandTier = "labeled" | "mixed" | "icon" | "folded";

/** Sub-pixel slack: rect widths are fractional, clientWidth is an integer. */
const FIT_SLACK_PX = 0.5;

/**
 * Groups opt into the graduated tier by carrying this attribute — `ToolGroup`
 * always emits it, so every group on every band participates automatically and
 * a new one cannot silently escape the fit probe.
 */
const PRIORITY_ATTR = "data-label-priority";

export type CommandBandProps = HTMLAttributes<HTMLDivElement>;

export function CommandBand({
  className,
  children,
  onKeyDown,
  ...rest
}: CommandBandProps) {
  const bandRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const [tier, setTier] = useState<CommandBandTier>("labeled");
  const roving = useRovingTabStop(bandRef);

  const measure = useCallback(() => {
    const band = bandRef.current;
    const row = rowRef.current;
    if (band === null || row === null) return;

    // Flipping these attributes is a pure CSS reflow (labels are hidden/shown
    // by ancestor-attribute selectors) and the browser never paints mid-task,
    // so the whole probe is invisible. The row is `w-max` (max-content), so
    // its rect width IS the natural width of whatever is currently shown.
    const groups = Array.from(
      band.querySelectorAll<HTMLElement>(`[${PRIORITY_ATTR}]`),
    );
    const fits = (): boolean =>
      row.getBoundingClientRect().width <= band.clientWidth + FIT_SLACK_PX;
    const show = (only: readonly HTMLElement[], state: "on" | "off"): void => {
      for (const group of only) {
        group.dataset.labels = state;
        if (group.dataset.foldable !== "without-words") continue;
        if (state === "off") group.dataset.folded = "on";
        else delete group.dataset.folded;
      }
    };

    const foldable = groups.filter((group) => "foldable" in group.dataset);
    for (const group of foldable) delete group.dataset.folded;

    // Widest configuration first — if every label fits, nothing else to decide.
    show(groups, "on");
    if (fits()) {
      band.dataset.bandTier = "labeled";
      setTier("labeled");
      return;
    }

    // Otherwise strip the band bare and buy labels back a priority level at a
    // time, stopping at the first level that does not fit. Stopping (rather
    // than skipping ahead to a cheaper level) is what makes the outcome a
    // prefix of the declared order instead of a knapsack result nobody can
    // predict from the source.
    //
    // `data-band-tier` is deliberately NOT written until the probe is over: it
    // reports the outcome and must never be an input to it. Writing "icon"
    // here — while any rule keyed on it can still hide a label — is what made
    // the first version of this measure every tranche as fitting.
    show(groups, "off");
    const priorityOf = (group: HTMLElement): number =>
      Number(group.dataset.labelPriority) || 0;
    const levels = [...new Set(groups.map(priorityOf))].sort((a, b) => b - a);
    let labeled = 0;
    for (const level of levels) {
      const tranche = groups.filter((group) => priorityOf(group) === level);
      show(tranche, "on");
      if (!fits()) {
        show(tranche, "off");
        break;
      }
      labeled += tranche.length;
    }

    let next: CommandBandTier = labeled === 0 ? "icon" : "mixed";
    if (labeled === 0) {
      const order = foldable
        .filter((group) => group.dataset.folded !== "on")
        .sort((a, b) => priorityOf(a) - priorityOf(b));
      const keeping = order.filter((group) => "keeps" in group.dataset);
      for (const group of [...order, ...keeping]) {
        if (fits()) break;
        // First time round a keeping group gives up only its rarer tools.
        group.dataset.folded =
          "keeps" in group.dataset && group.dataset.folded === undefined
            ? "rare"
            : "on";
        next = "folded";
      }
    }
    band.dataset.bandTier = next;
    setTier(next);
  }, []);

  useLayoutEffect(() => {
    measure();
    const band = bandRef.current;
    if (band === null) return;
    const teardowns: Array<() => void> = [];
    // Re-measure when the band's own width changes (window resize) …
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(measure);
      ro.observe(band);
      teardowns.push(() => ro.disconnect());
    }
    // … and when its CONTENT changes (mode swap, a group mounting, a label
    // text change) — attribute churn (hover/pressed states) never moves
    // widths, so it is deliberately not observed.
    if (typeof MutationObserver !== "undefined") {
      const mo = new MutationObserver(measure);
      mo.observe(band, { childList: true, characterData: true, subtree: true });
      teardowns.push(() => mo.disconnect());
    }
    return () => {
      for (const teardown of teardowns) teardown();
    };
  }, [measure]);

  return (
    <div
      ref={bandRef}
      role="toolbar"
      aria-label="Tools"
      data-band-tier={tier}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        roving.onKeyDown(event);
      }}
      className={cx("flex min-w-0 grow basis-0 self-stretch", className)}
      {...rest}
    >
      {/* The measured row: max-content wide (so the probe reads the natural
          width), stretched to the band when content is narrower (min-w-full,
          so right-anchored cells like the in-command OK/Cancel still reach
          the edge), and never flex-shrunk under it (shrink-0 — shrinking
          would hide the very overflow the probe must see). */}
      <div
        ref={rowRef}
        // What says it takes only the room there is (`data-band-yields`: an open
        // command, which cuts its own names) is held to the band's width.
        className="flex w-max min-w-full shrink-0 items-stretch [&:has([data-band-yields])]:w-full"
      >
        {children}
      </div>
    </div>
  );
}
