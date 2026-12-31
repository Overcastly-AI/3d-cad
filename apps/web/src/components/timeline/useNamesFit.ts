import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

/**
 * Whether the marks can carry their names. They are laid out with them once per
 * *key* (anything that changes how wide they are), before the browser paints,
 * and that width is compared with the room there is; so the answer never flips
 * back and forth on its own.
 */
export function useNamesFit(key: string): {
  fit: boolean;
  way: RefObject<HTMLDivElement | null>;
  marks: RefObject<HTMLDivElement | null>;
} {
  const way = useRef<HTMLDivElement | null>(null);
  const marks = useRef<HTMLDivElement | null>(null);
  const [room, setRoom] = useState(Number.POSITIVE_INFINITY);
  const [needed, setNeeded] = useState<{ key: string; width: number } | null>(
    null,
  );
  const measured = needed?.key === key;
  useLayoutEffect(() => {
    if (measured || marks.current === null) return;
    setNeeded({ key, width: marks.current.offsetWidth });
  }, [measured, key]);
  useLayoutEffect(() => {
    const element = way.current;
    if (element === null) return;
    const read = () => setRoom(element.clientWidth);
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // The names are wider or narrower once their own font has loaded.
  useEffect(() => {
    let live = true;
    const fonts = document.fonts as FontFaceSet | undefined;
    if (fonts === undefined || fonts.status === "loaded") return;
    void fonts.ready.then(() => {
      if (live) setNeeded(null);
    });
    return () => {
      live = false;
    };
  }, []);
  return { fit: !measured || needed.width <= room, way, marks };
}
