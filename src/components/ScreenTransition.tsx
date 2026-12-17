import { motion as m } from 'motion/react';
import type { ReactNode } from 'react';
import { useGame } from '../app/Store';
export default function ScreenTransition({ children }: { children: ReactNode }) {
  const { motion } = useGame();
  return (
    <m.div
      className="screen-transition"
      initial={motion ? { opacity: 0, scale: 1.02 } : false}
      animate={{ opacity: 1, scale: 1 }}
      exit={
        motion
          ? { opacity: 0, scale: 0.99, transition: { duration: 0.18 } }
          : { opacity: 0, transition: { duration: 0 } }
      }
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </m.div>
  );
}
