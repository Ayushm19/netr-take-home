"use client";
// Types each question out, holds it, erases it, moves on. Static text when motion is reduced.
import { useEffect, useState } from "react";

export default function TypeLoop({ lines }) {
  const [text, setText] = useState(lines[0]);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let line = 0, i = 0, dir = 1, timer;
    const tick = () => {
      const full = lines[line];
      i += dir;
      setText(full.slice(0, i));
      let wait = dir > 0 ? 45 + Math.random() * 40 : 18;
      if (dir > 0 && i >= full.length) { dir = -1; wait = 2200; }
      else if (dir < 0 && i <= 0) { dir = 1; line = (line + 1) % lines.length; wait = 350; }
      timer = setTimeout(tick, wait);
    };
    setText(""); timer = setTimeout(tick, 1600);
    return () => clearTimeout(timer);
  }, [lines]);
  return <span>{text}</span>;
}
