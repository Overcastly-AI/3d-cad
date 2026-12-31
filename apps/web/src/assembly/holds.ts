/** What an assembly holds, in the words its row and its delete question use. */
import type {
  AssemblyGraphResponse,
  AssemblyListItem,
} from "../api/assemblies";

/** "2 components, 1 linked"; null while it holds none. */
export function assemblyHolds({
  component_count: components,
  linked_count: linked,
}: Pick<AssemblyListItem, "component_count" | "linked_count">): string | null {
  if (components === 0) return null;
  const count = `${components} ${components === 1 ? "component" : "components"}`;
  if (linked === 0) return count;
  // One that is linked needs no "all".
  return `${count}, ${linked === components && linked > 1 ? "all" : linked} linked`;
}

const NAMED_AT_MOST = 5;

/** The parts that go with it, named; null when it has none of its own. */
export function takesAlong(
  parts: AssemblyGraphResponse["own_parts"],
): string | null {
  const names = (parts ?? []).map((part) => part.name);
  if (names.length === 0) return null;
  const shown = names.slice(0, NAMED_AT_MOST);
  const more = names.length - shown.length;
  const last = more > 0 ? `${more} more` : shown.pop();
  const list = shown.length === 0 ? last : `${shown.join(", ")} and ${last}`;
  return names.length === 1
    ? `Its part ${list} goes with it.`
    : `Its parts go with it: ${list}.`;
}
