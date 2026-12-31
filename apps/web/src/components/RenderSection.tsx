/**
 * Render, in the Output drawer: what the picture is to be, and the button that
 * makes it of the view as it is. While there is one, `RenderStage` puts its
 * progress and its buttons here.
 */
import { Button, RenderIcon, SegmentedControl } from "@loft/design";
import { useEffect, useRef } from "react";

import { openRender, useRenderOpen } from "../viewport/render/renderOpen";

const SIZES = [
  { value: "screen", label: "Screen", "data-testid": "render-size-screen" },
  { value: "hd", label: "1920 × 1080", "data-testid": "render-size-hd" },
  { value: "uhd", label: "4K", "data-testid": "render-size-uhd" },
] as const;
const QUALITIES = [
  { value: "draft", label: "Draft", "data-testid": "render-quality-draft" },
  { value: "good", label: "Good", "data-testid": "render-quality-good" },
  { value: "best", label: "Best", "data-testid": "render-quality-best" },
] as const;
const BACKGROUNDS = [
  {
    value: "studio",
    label: "Studio",
    "data-testid": "render-background-studio",
  },
  { value: "white", label: "White", "data-testid": "render-background-white" },
  {
    value: "transparent",
    label: "Transparent",
    "data-testid": "render-background-transparent",
  },
] as const;

/** Not inline: React calls a new ref on every render, and this one makes one. */
const toSlot = (slot: HTMLDivElement | null) =>
  useRenderOpen.setState({ slot });

const NOT_NOW = "Finish the sketch first";

export function RenderSection() {
  const { offered, open, size, quality, background } = useRenderOpen();
  const set = useRenderOpen.setState;
  const start = useRef<HTMLButtonElement>(null);
  // The button gives way to the picture's own controls and comes back after
  // them; the focus goes with it.
  const was = useRef(open);
  useEffect(() => {
    if (was.current === open) return;
    was.current = open;
    (open ? useRenderOpen.getState().slot : start.current)?.focus();
  }, [open]);
  return (
    <section
      aria-label="Render"
      className="shrink-0 border-b border-hairline px-3 pb-3 pt-2.5"
    >
      <h3 className="font-body text-xs font-semibold text-mist">Render</h3>
      <div className="mt-2 flex flex-col gap-2">
        <SegmentedControl
          label="Size"
          size="dense"
          options={SIZES}
          value={size}
          onChange={(next) => set({ size: next })}
        />
        <SegmentedControl
          label="Quality"
          size="dense"
          options={QUALITIES}
          value={quality}
          onChange={(next) => set({ quality: next })}
        />
        <SegmentedControl
          label="Background"
          size="dense"
          options={BACKGROUNDS}
          value={background}
          onChange={(next) => set({ background: next })}
        />
      </div>
      {open ? (
        <div
          ref={toSlot}
          role="group"
          aria-label="Picture"
          tabIndex={-1}
          className="mt-3 outline-none"
        />
      ) : (
        <>
          <Button
            ref={start}
            data-render-start
            // Not `disabled`: the reason has to be readable by pointer and key.
            aria-disabled={!offered}
            title={
              offered
                ? "Make a picture of this view, lit as in a studio"
                : NOT_NOW
            }
            data-testid="render-open"
            className={`mt-3 min-h-target w-full ${offered ? "text-mist" : "cursor-not-allowed opacity-50 hover:border-etch"}`}
            onClick={() => {
              if (offered) openRender();
            }}
          >
            <RenderIcon size={16} />
            Render this view
          </Button>
          {offered ? null : (
            <p className="mt-1.5 font-body text-xs text-gauge">{NOT_NOW}</p>
          )}
        </>
      )}
    </section>
  );
}
