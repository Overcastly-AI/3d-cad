/**
 * A long build scrolls: which ends have more past them, and the selected step
 * brought into view. (The stop is pinned to the edge, so it never leaves.)
 */
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";

export function useWayScroll(
  way: RefObject<HTMLElement | null>,
  markOf: (id: string) => HTMLElement | undefined,
  selectedId: string | undefined,
  count: number,
) {
  useEffect(() => {
    if (selectedId === undefined) return;
    markOf(selectedId)?.scrollIntoView?.({
      block: "nearest",
      inline: "nearest",
    });
  }, [selectedId, markOf]);

  const [more, setMore] = useState({ left: false, right: false });
  const readMore = useCallback(() => {
    const element = way.current;
    if (element === null) return;
    const left = element.scrollLeft > 1;
    const right =
      element.scrollLeft + element.clientWidth < element.scrollWidth - 1;
    setMore((was) =>
      was.left === left && was.right === right ? was : { left, right },
    );
  }, [way]);
  useLayoutEffect(readMore, [readMore, count]);
  useEffect(() => {
    if (way.current === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(readMore);
    observer.observe(way.current);
    return () => observer.disconnect();
  }, [way, readMore]);
  return { more, readMore };
}
