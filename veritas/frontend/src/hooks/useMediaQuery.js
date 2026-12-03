import { useEffect, useState } from "react";

function matches(query) {
  return typeof window !== "undefined" && !!window.matchMedia?.(query).matches;
}

/** Suit une media query CSS (« (pointer: coarse) », « (max-width: 900px) »…). */
export default function useMediaQuery(query) {
  const [value, setValue] = useState(() => matches(query));
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return undefined;
    const sync = () => setValue(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [query]);
  return value;
}
