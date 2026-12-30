import { Button, RenderIcon } from "@loft/design";

import { openRender, useRenderOpen } from "../../viewport/render/renderOpen";

/** Render, beside Export: both make a file of the model as it is on screen. */
export function RenderButton() {
  const offered = useRenderOpen((state) => state.offered);
  return (
    <Button
      // Not `disabled`: the reason has to be readable by pointer and by key.
      aria-disabled={!offered}
      title={
        offered
          ? "Make a picture of this view, lit as in a studio"
          : "Finish the sketch first"
      }
      data-testid="render-open"
      className={`min-h-target shrink-0 bg-carbide font-normal ${offered ? "text-mist" : "cursor-not-allowed opacity-50 hover:border-etch"}`}
      onClick={() => {
        if (offered) openRender();
      }}
    >
      <RenderIcon size={16} />
      Render
    </Button>
  );
}
