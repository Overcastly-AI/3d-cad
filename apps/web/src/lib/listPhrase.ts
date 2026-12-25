/** "Cabinets", "Cabinets and Deck", "Cabinets, Deck and Wall". */
export function listPhrase(items: readonly string[]): string {
  if (items.length < 2) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
