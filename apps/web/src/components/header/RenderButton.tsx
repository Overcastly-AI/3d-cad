import { RenderIcon, ToolButton } from "@loft/design";

import { openRender, useRenderOpen } from "../../viewport/render/renderOpen";

/** Render, beside Export: both make a file of the model as it is on screen. */
export function RenderButton() {
  const { offered, open } = useRenderOpen();
  return (
    <ToolButton
      icon={<RenderIcon />}
      label="Render"
      showLabel
      caption={
        offered
          ? "Make a picture of this view, lit as in a studio"
          : "Finish the sketch first"
      }
      disabled={!offered}
      active={open}
      data-testid="render-open"
      onClick={openRender}
    />
  );
}
