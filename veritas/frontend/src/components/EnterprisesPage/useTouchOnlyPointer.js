import { useEffect, useState } from "react";

// Écran tactile sans souris (tablette, téléphone). Un PC tactile utilisé à la souris
// n'est pas concerné : il garde le comportement de bureau.
const TOUCH_ONLY_QUERY = "(hover: none) and (pointer: coarse)";

function matchesTouchOnly() {
  return typeof window !== "undefined" && !!window.matchMedia?.(TOUCH_ONLY_QUERY).matches;
}

export default function useTouchOnlyPointer() {
  const [touchOnly, setTouchOnly] = useState(matchesTouchOnly);
  useEffect(() => {
    const media = window.matchMedia?.(TOUCH_ONLY_QUERY);
    if (!media) return undefined;
    const sync = () => setTouchOnly(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  return touchOnly;
}
