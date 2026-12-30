/** What lies over the model's 3D view: the cube, the view bar, the navigation
 * cue, and the picture being made of it. */
import { useEffect } from "react";

import { closeRender, useRenderOpen } from "../viewport/render/renderOpen";
import { ViewCube } from "../viewport/ViewCube";
import { NavCue } from "./NavCue";
import { RenderLoader } from "./RenderLoader";
import { ViewBar } from "./ViewBar";

export function ViewTools() {
  const open = useRenderOpen((state) => state.open);
  useEffect(() => {
    useRenderOpen.setState({ offered: true });
    return () => useRenderOpen.setState({ offered: false, open: false });
  }, []);
  return (
    <>
      <ViewCube />
      <ViewBar />
      <NavCue />
      {open ? <RenderLoader onClose={closeRender} /> : null}
    </>
  );
}
