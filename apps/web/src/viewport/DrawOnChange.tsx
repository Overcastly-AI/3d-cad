import { useThree } from "@react-three/fiber";
import { type ReactNode, useEffect } from "react";

/**
 * Draws a frame when what stands in the view changes. With
 * `frameloop="demand"`, r3f asks for one when an object is added or changed
 * but not when it is removed (`removeChild` unlinks the child before
 * `invalidateInstance`, which then returns): a cancelled command's preview
 * stayed on screen until the view was turned.
 */
export function DrawOnChange({ children }: { children?: ReactNode }) {
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => invalidate(), [children, invalidate]);
  return children;
}
