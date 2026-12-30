import type { VisibilityMode } from "../../viewport/instanceVisibility";

const option = (value: VisibilityMode, label: string) => ({
  value,
  label,
  "data-testid": `show-as-${value}`,
});

/** How a body or a component is drawn. */
export const SHOW_AS = [
  option("solid", "Solid"),
  option("ghost", "Ghost"),
  option("hidden", "Hidden"),
];
