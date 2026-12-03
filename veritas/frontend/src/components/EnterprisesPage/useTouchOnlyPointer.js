import useMediaQuery from "../../hooks/useMediaQuery";

// Écran tactile sans souris (tablette, téléphone). Un PC tactile utilisé à la souris
// n'est pas concerné : il garde le comportement de bureau.
export default function useTouchOnlyPointer() {
  return useMediaQuery("(hover: none) and (pointer: coarse)");
}
