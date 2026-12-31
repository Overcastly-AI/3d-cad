/** What an assembly holds: a part made in it, and one linked to it. */
import { Icon, type IconProps } from "./iconFrame";

/** Link = it lives in a file of its own. */
export const LinkIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M10 14 A4 4 0 0 0 15.7 14 L19 10.7 A4 4 0 0 0 13.3 5 L12 6.3" />
    <path d="M14 10 A4 4 0 0 0 8.3 10 L5 13.3 A4 4 0 0 0 10.7 19 L12 17.7" />
  </Icon>
);

/** New component = a body, and a plus where the next one goes. */
export const NewComponentIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 9 L9 6 L15 9 V16 L9 19 L3 16 Z" />
    <path d="M3 9 L9 12 L15 9" />
    <path d="M9 12 V19" />
    <path d="M19 3 V9" />
    <path d="M16 6 H22" />
  </Icon>
);
