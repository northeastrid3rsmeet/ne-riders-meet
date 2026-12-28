import { useEffect, useRef } from "react";

export default function HilikCursor() {
  const ref = useRef(null);
  useEffect(() => {
    const fine = window.matchMedia("(pointer: fine)").matches;
    if (!fine) return undefined;
    const el = ref.current;
    if (!el) return undefined;
    document.documentElement.classList.add("hilik-cursor-on");
    let x = window.innerWidth / 2;
    let y = window.innerHeight / 2;
    let lastX = x;
    let tilt = 0;
    let shown = false;
    let raf = 0;
    const place = () => {
      el.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(${tilt.toFixed(2)}deg)`;
    };
    const move = (e) => {
      x = e.clientX;
      y = e.clientY;
      if (!shown) {
        shown = true;
        lastX = x;
        place();
        el.style.opacity = "1";
      } else {
        place();
      }
    };
    const leave = () => {
      shown = false;
      el.style.opacity = "0";
    };
    const down = () => el.classList.add("hilik-cursor-press");
    const up = () => el.classList.remove("hilik-cursor-press");
    const tick = () => {
      const dx = x - lastX;
      lastX = x;
      const target = Math.max(-9, Math.min(9, dx * 1.1));
      tilt += (target - tilt) * 0.18;
      place();
      raf = requestAnimationFrame(tick);
    };
    window.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerleave", leave);
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      document.removeEventListener("pointerleave", leave);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      document.documentElement.classList.remove("hilik-cursor-on");
    };
  }, []);
  return (
    <div ref={ref} aria-hidden="true" data-testid="hilik-cursor" className="hilik-cursor">
      <img src="/hilik-cursor.png" alt="" width="52" height="56" draggable="false" className="hilik-cursor-img" />
    </div>
  );
}
