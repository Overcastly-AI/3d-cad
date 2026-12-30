import { DisplayStyleWatch } from "./looks/displayStyle";
import { PictureSource } from "./render/pictureSource";
import { BodyMenuProbe } from "./bodyProbe";
import { RenderProbe } from "./RenderProbe";
import { SteadySize } from "./SteadySize";

/**
 * What every demand-driven canvas of the viewport mounts first: the guard that
 * keeps a page re-render from drawing, and the probe that counts what is drawn.
 */
export function RenderDemand() {
  return (
    <>
      <SteadySize />
      <RenderProbe />
      <DisplayStyleWatch />
      <PictureSource />
      <BodyMenuProbe />
    </>
  );
}
