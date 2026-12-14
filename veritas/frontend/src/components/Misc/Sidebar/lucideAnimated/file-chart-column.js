import { motion, useAnimation } from "framer-motion";
import { forwardRef, useCallback, useImperativeHandle, useRef } from "react";

/** Rapport (lucide « file-chart-column-increasing ») : les barres remontent au survol. */
const FileChartColumnIcon = forwardRef(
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

    const bar = (d, delay) => (
      <motion.path
        d={d}
        variants={{
          normal: { pathLength: 1, opacity: 1 },
          animate: {
            pathLength: [0, 1],
            opacity: [0, 1],
            transition: { duration: 0.4, delay, ease: "easeOut" },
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
            normal: { scale: 1 },
            animate: { scale: 1.05, transition: { duration: 0.3, ease: "easeOut" } },
          }}
          viewBox="0 0 24 24"
          width={size}
          xmlns="http://www.w3.org/2000/svg"
        >
          <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
          <path d="M14 2v4a2 2 0 0 0 2 2h4" />
          {bar("M8 18v-2", 0.1)}
          {bar("M12 18v-4", 0.25)}
          {bar("M16 18v-6", 0.4)}
        </motion.svg>
      </div>
    );
  },
);

FileChartColumnIcon.displayName = "FileChartColumnIcon";
FileChartColumnIcon.lucideAnimated = true;

export { FileChartColumnIcon };
