import { useEffect, useRef } from "react";

/**
 * Back, on Android or in a browser, returns to the first screen instead of leaving
 * the app. The history holds at most one step: "inside" means not on the first screen.
 */
const INSIDE = "inside";

// A reload starts on the first screen again.
if (history.state === INSIDE) history.replaceState(null, "");

export function goInside(): void {
  if (history.state !== INSIDE) history.pushState(INSIDE, "");
}

export function goFirst(): void {
  if (history.state === INSIDE) history.back();
}

export function useBack(showFirst: () => void): void {
  const show = useRef(showFirst);
  useEffect(() => void (show.current = showFirst));
  useEffect(() => {
    const moved = () => history.state !== INSIDE && show.current();
    addEventListener("popstate", moved);
    return () => removeEventListener("popstate", moved);
  }, []);
}
