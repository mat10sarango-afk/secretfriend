import { useEffect, useRef } from "react";

type P = { x: number; y: number; vx: number; vy: number; w: number; h: number; c: string; r: number; vr: number; l: number };
let lanzar: (() => void) | null = null;
export const confeti = () => lanzar?.();

export default function Fx() {
  const snow = useRef<HTMLCanvasElement>(null), conf = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cs = snow.current!, cc = conf.current!, xs = cs.getContext("2d")!, xc = cc.getContext("2d")!;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const medir = () => { cs.width = cc.width = innerWidth; cs.height = cc.height = innerHeight; };
    medir(); addEventListener("resize", medir);
    const copos = Array.from({ length: reduce ? 0 : 70 }, () => ({ x: Math.random() * innerWidth, y: Math.random() * innerHeight, r: 1 + Math.random() * 2.6, v: 0.3 + Math.random() * 0.9, o: Math.random() * 6 }));
    let parts: P[] = [], raf = 0;
    lanzar = () => {
      if (reduce) return;
      const cols = ["#e0b455", "#f3d78b", "#9b2342", "#f7edd9", "#2f8f6b", "#fff"];
      for (let i = 0; i < 170; i++) {
        const a = Math.random() * Math.PI * 2, s = 5 + Math.random() * 11;
        parts.push({ x: innerWidth / 2, y: innerHeight * 0.42, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 6, w: 5 + Math.random() * 7, h: 3 + Math.random() * 5, c: cols[i % cols.length], r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, l: 1 });
      }
    };
    const bucle = (t: number) => {
      xs.clearRect(0, 0, cs.width, cs.height); xs.fillStyle = "rgba(255,253,248,.8)";
      for (const c of copos) { c.y += c.v; c.x += Math.sin(t / 1500 + c.o) * 0.4; if (c.y > cs.height + 5) { c.y = -5; c.x = Math.random() * cs.width; } xs.beginPath(); xs.arc(c.x, c.y, c.r, 0, 6.3); xs.fill(); }
      xc.clearRect(0, 0, cc.width, cc.height);
      parts = parts.filter(p => p.l > 0 && p.y < cc.height + 20);
      for (const p of parts) { p.vy += 0.28; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.l -= 0.004; xc.save(); xc.globalAlpha = Math.max(p.l, 0); xc.translate(p.x, p.y); xc.rotate(p.r); xc.fillStyle = p.c; xc.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); xc.restore(); }
      raf = requestAnimationFrame(bucle);
    };
    raf = requestAnimationFrame(bucle);
    return () => { cancelAnimationFrame(raf); removeEventListener("resize", medir); lanzar = null; };
  }, []);
  return (<><canvas id="snow" ref={snow} aria-hidden="true" /><canvas id="conf" ref={conf} aria-hidden="true" /></>);
}
