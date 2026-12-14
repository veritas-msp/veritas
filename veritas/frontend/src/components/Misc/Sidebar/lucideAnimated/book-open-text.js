import { motion, useAnimation } from "framer-motion";
import { forwardRef, useCallback, useImperativeHandle, useRef } from "react";

/** Livre ouvert (lucide « book-open-text ») : les lignes des pages se réécrivent au survol. */
const BookOpenTextIcon = forwardRef(
  ({ onMouseEnter, onMouseLeave, className, size = 28, ...props }, ref) => {
    const controls = useAnimation();
    const isControlledRef = useRef(false);

    useImperativeHandle(ref, () => {
      isControlledRef.current = true;

      return {
        startAnimation: () => controls.start("animate"),
        stopAnimation: () => controls.start("normal"),
      };
    });

    const handleMouseEnter = useCallback(
      (e) => {
        if (isControlledRef.current) {
          onMouseEnter?.(e);
        } else {
          controls.start("animate");
        }
      },
      [controls, onMouseEnter],
    );

    const handleMouseLeave = useCallback(
      (e) => {
        if (isControlledRef.current) {
          onMouseLeave?.(e);
        } else {
          controls.start("normal");
        }
      },
      [controls, onMouseLeave],
    );

    const line = (d, delay) => (
      <motion.path
        d={d}
        variants={{
          normal: { pathLength: 1, opacity: 1 },
          animate: {
            pathLength: [1, 0, 1],
            opacity: [1, 0.4, 1],
            transition: { duration: 0.6, delay },
          },
        }}
      />
    );

    return (
      <div
        className={className}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        {...props}
      >
        <motion.svg
          animate={controls}
          fill="none"
          height={size}
          initial="normal"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
          variants={{
            normal: { scale: 1, y: 0 },
            animate: {
              scale: [1, 1.06, 1],
              y: [0, -1.5, 0],
              transition: { duration: 0.5, ease: "easeInOut" },
            },
          }}
          viewBox="0 0 24 24"
          width={size}
          xmlns="http://www.w3.org/2000/svg"
        >
          <path d="M12 7v14" />
          <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
          {line("M6 8h2", 0.1)}
          {line("M6 12h2", 0.25)}
          {line("M16 8h2", 0.4)}
          {line("M16 12h2", 0.55)}
        </motion.svg>
      </div>
    );
  },
);

BookOpenTextIcon.displayName = "BookOpenTextIcon";
BookOpenTextIcon.lucideAnimated = true;

export { BookOpenTextIcon };
