"use client";

import { motion, useScroll, useTransform } from "framer-motion";

export default function V0SynthMoon() {
  const { scrollYProgress } = useScroll();
  const x = useTransform(scrollYProgress, [0, 1], ["71vw", "20vw"]);
  const y = useTransform(scrollYProgress, [0, 0.5, 1], ["21vh", "5vh", "18vh"]);
  const scale = useTransform(scrollYProgress, [0, 0.5, 1], [1, 1.2, 0.8]);

  return (
    <motion.div
      style={{ x, y, scale }}
      className="pointer-events-none fixed left-0 top-0 z-10"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/v0/moon-overlay.png"
        alt="Synth Moon"
        className="h-55 w-55 opacity-50 drop-shadow-[0_0_15px_rgba(100,200,255,0.4)]"
      />
    </motion.div>
  );
}
