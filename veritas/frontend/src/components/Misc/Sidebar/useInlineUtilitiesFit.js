import { useLayoutEffect, useState } from "react";

/**
 * Place à trouver au bout des icônes de navigation pour sortir Recherche et Aide du menu « … » :
 * un bouton de 36 px de plus, son écart, et une petite marge pour ne pas basculer sans arrêt.
 */
export const INLINE_UTILITIES_EXTRA_PX = 48;

/**
 * Barre horizontale : dit si Recherche et Aide tiennent en boutons à droite, au lieu du menu « … ».
 * `navRef` est la zone des icônes de navigation (elle défile quand elle déborde) ;
 * `endRef` est un repère vide placé après sa dernière icône.
 */
export function useInlineUtilitiesFit(enabled, navRef, endRef) {
  const [fits, setFits] = useState(false);

  useLayoutEffect(() => {
    if (!enabled) return undefined;
    const nav = navRef.current;
    const end = endRef.current;
    if (!nav || !end || typeof ResizeObserver === "undefined") return undefined;

    let frame = 0;
    const measure = () => {
      frame = 0;
      const contentEnd = end.getBoundingClientRect().left - nav.getBoundingClientRect().left;
      const free = nav.clientWidth - (contentEnd + nav.scrollLeft);
      // Boutons affichés : on les garde tant que rien ne déborde.
      // Menu « … » : on ne les sort que s'il reste la place d'un bouton de plus.
      setFits((shown) => (shown ? free >= 0 : free >= INLINE_UTILITIES_EXTRA_PX));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };

    measure();
    // La zone change de taille avec la fenêtre ; son contenu, quand des entrées apparaissent ou disparaissent.
    const resizeObserver = new ResizeObserver(schedule);
    resizeObserver.observe(nav);
    const mutationObserver = new MutationObserver(schedule);
    mutationObserver.observe(nav, { childList: true, subtree: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
    };
  }, [enabled, navRef, endRef]);

  return enabled && fits;
}
