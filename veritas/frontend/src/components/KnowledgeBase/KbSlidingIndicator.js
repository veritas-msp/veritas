import { useEffect, useState } from "react";
import useFinderNavIndicator from "../UiKit/hooks/useFinderNavIndicator";

/** Suit l'élément `aria-current` du conteneur (nav latérale, onglets). */
export const useKbSlidingIndicator = useFinderNavIndicator;

/**
 * Pastille / soulignement qui glisse vers l'élément actif. Le premier placement
 * est instantané pour ne pas voir l'indicateur partir du coin du conteneur.
 */
export default function KbSlidingIndicator({ indicator, className, instantClassName }) {
  const [placed, setPlaced] = useState(false);
  const ready = indicator.ready;

  useEffect(() => {
    if (!ready) {
      setPlaced(false);
      return undefined;
    }
    // Après le premier rendu positionné ; un timer plutôt que rAF, gelé dans un onglet masqué.
    const timer = window.setTimeout(() => setPlaced(true), 50);
    return () => window.clearTimeout(timer);
  }, [ready]);

  if (!ready) return null;
  return (
    <span
      aria-hidden="true"
      className={`${className} ${placed ? "" : instantClassName}`}
      style={{
        transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
        width: indicator.width,
        height: indicator.height,
      }}
    />
  );
}

/** Barre d'onglets dont le soulignement glisse vers l'onglet actif (`aria-current`). */
export function KbTabBar({ activeKey, className, indicatorClassName, instantClassName, children }) {
  const { trackRef, indicator } = useFinderNavIndicator([activeKey]);
  return (
    <div className={className} ref={trackRef}>
      <KbSlidingIndicator
        indicator={indicator}
        className={indicatorClassName}
        instantClassName={instantClassName}
      />
      {children}
    </div>
  );
}
