import { useEffect, useRef } from "react";
const tau = 2 * Math.PI,
  { sin, cos } = Math;
type Point = { x: number; y: number; z: number; scale: number };
const rings = Array.from({ length: 39 }, (_, i) => {
  const lat = ((i - 19) * Math.PI) / 40;
  return Array.from({ length: 97 }, (_, j) => {
    const lon = (j * tau) / 96;
    return [
      cos(lat) * cos(lon),
      sin(lat),
      cos(lat) * sin(lon),
      sin(lon * 3 + lat * 5),
      cos(lon * 3 + lat * 5),
    ];
  });
});
export function Orbit({
  states,
  highlight,
}: {
  states: string[];
  highlight: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const current = useRef({ states, highlight }),
    refresh = useRef(() => {});
  useEffect(() => {
    current.current = { states, highlight };
    refresh.current();
  }, [states, highlight]);
  useEffect(() => {
    const canvas = ref.current!,
      ctx = canvas.getContext("2d");
    if (!ctx) return;
    const c = ctx,
      reduce = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0,
      last = 0,
      t = 0,
      dx = 0,
      dy = 0,
      tx = 0,
      ty = 0,
      small = false;
    const energies = Array(10).fill(0);
    function ball(
      x: number,
      y: number,
      r: number,
      paint: string | CanvasGradient,
    ) {
      c.beginPath();
      c.arc(x, y, r, 0, tau);
      c.fillStyle = paint;
      c.fill();
    }
    function glow(x: number, y: number, r: number, tint: string) {
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, tint);
      g.addColorStop(1, "#96ff3500");
      ball(x, y, r, g);
    }
    function render(now: number) {
      frame = 0;
      if (document.hidden) return;
      const dt = reduce.matches ? 0 : Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      const ease = 1 - Math.exp(-dt * 5);
      dx += (tx - dx) * ease;
      dy += (ty - dy) * ease;
      const { states, highlight } = current.current;
      const tilt = 0.785 + 0.036 * sin(t * 0.52) + dy * 0.04,
        roll = -0.137 + 0.05 * cos(t * 0.35) + dx * 0.15;
      const ct = cos(tilt),
        st = sin(tilt),
        cr = cos(roll),
        sr = sin(roll);
      function point(a: number, r: number): Point {
        const x = r * cos(a),
          y = r * sin(a) * ct,
          z = r * sin(a) * st,
          scale = 1050 / (1050 - z);
        return {
          x: (x * cr - y * sr) * scale,
          y: (y * cr + x * sr) * scale - 12,
          z,
          scale,
        };
      }
      c.clearRect(-280, -190, 560, 380);
      glow(0, 0, 185, "#70cf3448");
      for (const r of [187, 204, 220]) {
        c.beginPath();
        for (let i = 0; i <= 160; i++) {
          const p = point((i * tau) / 160, r);
          c.lineTo(p.x, p.y);
        }
        c.lineWidth = r === 204 ? 1.35 : 0.8;
        c.strokeStyle = r === 204 ? "#b9ed8970" : "#c0fc9127";
        c.stroke();
      }
      for (let i = 0; i < 120; i++) {
        const a = (i * tau) / 120 + t * 0.05,
          p = point(a, 220),
          q = point(a, i % 6 ? 223 : 227);
        c.beginPath();
        c.moveTo(p.x, p.y);
        c.lineTo(q.x, q.y);
        c.strokeStyle = i % 6 ? "#bbf78a38" : "#bcf89991";
        c.stroke();
      }
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 35; j++) {
          const p = point(
            i * 1.64 + t * (0.41 + i * 0.03) - j * 0.009,
            i % 2 ? 187 : 220,
          );
          c.globalAlpha = 1 - j / 35;
          ball(p.x, p.y, j ? 1 : 2.4, "#dffa90");
        }
      }
      c.globalAlpha = 1;
      const nodes = states
        .map((state, i) => {
          const a =
            (i * tau) / 10 - Math.PI / 2 + 0.095 * sin(t * 0.29) + dx * 0.12;
          const active = state === "active",
            lit = active,
            done = state === "done" || state === "read",
            fallback = state === "fallback";
          const power = (energies[i] +=
            ((lit ? 1 : done || fallback ? 0.5 : 0) - energies[i]) *
            (reduce.matches ? 1 : ease));
          const p = point(a, 204);
          const color = fallback
            ? "#ffc275"
            : lit
              ? "#ceff70"
              : done
                ? "#9cdf54"
                : "#90b8a1";
          c.beginPath();
          c.moveTo(p.x, p.y);
          c.lineTo(0, 0);
          c.strokeStyle = color + (lit ? "bc" : done ? "66" : "34");
          c.stroke();
          if (active) {
            for (let j = 0; j < 16; j++) {
              const f = 1 - ((t * 0.67 + i * 0.23) % 1) * 0.58 + j * 0.007;
              if (f > 1) continue;
              c.globalAlpha = 1 - j / 16;
              ball(p.x * f, p.y * f, j ? 1.3 : 3, "#efffb3");
            }
            c.globalAlpha = 1;
          }
          return { ...p, i, color, power, lit };
        })
        .sort((a, b) => a.z - b.z);
      function node({
        x,
        y,
        scale,
        i,
        color,
        power,
        lit,
      }: (typeof nodes)[number]) {
        c.save();
        c.translate(x, y);
        const k = scale * (1 + 0.18 * power) * (small ? 1.2 : 1);
        c.scale(k, k);
        if (highlight === i) {
          c.beginPath();
          c.arc(0, 2, 23, 0, tau);
          c.strokeStyle = "#ffffff";
          c.lineWidth = 1.4;
          c.stroke();
        }
        if (power > 0.01) glow(0, 0, 38, color + (lit ? "ab" : "49"));
        // A hexagonal glass prism with illuminated bevels.
        const twist = 0.18 * sin(t * 0.74 + i),
          h = 7 + power * 3;
        function face(j: number, depth: number, r = 17) {
          const a = (j * tau) / 6 + twist;
          return [cos(a) * r, sin(a) * r * 0.8 + depth];
        }
        for (let j = 0; j < 3; j++) {
          c.beginPath();
          for (const [u, v] of [
            face(j, 0),
            face(j, h),
            face(j + 1, h),
            face(j + 1, 0),
          ])
            c.lineTo(u, v);
          c.closePath();
          c.fillStyle =
            power > 0.1
              ? color + (j === 0 ? "61" : j === 1 ? "38" : "af")
              : "#27352e";
          c.fill();
          c.strokeStyle = color + "98";
          c.stroke();
        }
        c.beginPath();
        for (let j = 0; j < 6; j++) {
          const [u, v] = face(j, 0);
          c.lineTo(u, v);
        }
        c.closePath();
        c.fillStyle = lit ? color : "#12251e";
        c.fill();
        c.strokeStyle = color;
        c.lineWidth = 1.4;
        c.stroke();
        if (!small) {
          c.font = "bold 12px monospace";
          c.textAlign = "center";
          c.textBaseline = "middle";
          c.fillStyle = lit ? "#142111" : color;
          c.fillText(String(i + 1).padStart(2, "0"), 0, 0);
        } else ball(0, 0, 6, lit ? "#163d20" : color);
        c.restore();
      }
      nodes.filter((p) => p.z < 0).forEach(node);
      const glass = c.createRadialGradient(-25, -45, 9, 0, 0, 102);
      glass.addColorStop(0, "#33582a");
      glass.addColorStop(0.77, "#0e2018");
      glass.addColorStop(1, "#497837");
      ball(0, 0, 99, glass);
      const yaw = t * 0.27 + dx * 0.5,
        s = sin(yaw),
        b = cos(yaw),
        w = sin(t * 1.5),
        v = cos(t * 1.5);
      const axis = 0.26 + dy * 0.27 + 0.1 * sin(t * 0.4),
        u = cos(axis),
        l = sin(axis);
      for (let i = 0; i < rings.length; i += small ? 2 : 1) {
        const ring = rings[i];
        c.beginPath();
        for (let j = 0; j < ring.length; j++) {
          const [x, y, z, m, n] = ring[j],
            a = x * b + z * s,
            d = z * b - x * s;
          const radius = ((98 + 4 * (m * w + n * v)) * 740) / (740 - d * 98);
          const X = (a * u + y * l) * radius,
            Y = (y * u - a * l) * radius;
          if (d > 0) c.lineTo(X, Y);
          else c.moveTo(X, Y);
          if (d > 0 && j % 4 === 0) {
            c.fillStyle = "#e2ffafbb";
            c.fillRect(X - 1, Y - 1, 1.8, 1.8);
          }
        }
        c.strokeStyle = i % 4 === 0 ? "#c6ff82cf" : "#95ed5888";
        c.lineWidth = i % 4 === 0 ? 1.05 : 0.7;
        c.stroke();
      }
      const shade = c.createRadialGradient(0, 0, 20, 0, 0, 101);
      shade.addColorStop(0, "#0b1813");
      shade.addColorStop(0.56, "#0b1813df");
      shade.addColorStop(1, "#0b181300");
      ball(0, 0, 101, shade);
      nodes.filter((p) => p.z >= 0).forEach(node);
      if (!reduce.matches) frame = requestAnimationFrame(render);
    }
    function wake() {
      if (!frame) frame = requestAnimationFrame(render);
    }
    function resize() {
      const ratio = Math.min(window.devicePixelRatio, 2);
      small = canvas.clientWidth < 280;
      canvas.width = Math.round(canvas.clientWidth * ratio);
      canvas.height = Math.round(canvas.clientHeight * ratio);
      c.setTransform(
        canvas.width / 560,
        0,
        0,
        canvas.height / 380,
        canvas.width / 2,
        canvas.height / 2,
      );
      wake();
    }
    function pointer(e: PointerEvent) {
      tx = (e.clientX / innerWidth) * 2 - 1;
      ty = (e.clientY / innerHeight) * 2 - 1;
    }
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    refresh.current = wake;
    window.addEventListener("pointermove", pointer, { passive: true });
    document.addEventListener("visibilitychange", wake);
    reduce.addEventListener("change", wake);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("pointermove", pointer);
      document.removeEventListener("visibilitychange", wake);
      reduce.removeEventListener("change", wake);
    };
  }, []);
  return <canvas ref={ref} aria-hidden="true" />;
}
