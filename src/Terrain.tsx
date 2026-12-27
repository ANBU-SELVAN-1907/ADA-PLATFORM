import { useEffect, useRef } from "react";

type Impulse = { x: number; time: number };
const bell = (x: number, width: number) => Math.exp(-(x * x) / (width * width));

// Sample a parametric surface once per resize. Each frame only animates its
// column and row envelopes, so pointer events never cause React renders.
function heightAt(x: number, t: number) {
  const left = bell(x - 0.102 + 0.19 * t, 0.155 + 0.075 * t);
  const right = bell(x - 0.935 - 0.11 * t, 0.173 + 0.035 * t);
  const detail =
    0.028 * Math.sin(x * 23 + t * 5) +
    0.017 * Math.cos(x * 38 - t * 9) +
    0.012 * Math.sin(x * 54 + 7 * t);
  const ridge =
    0.66 * left +
    0.62 * right +
    0.13 * bell(x - 0.5 - 0.23 * Math.sin(t * 4), 0.21) +
    detail;
  const fold =
    0.21 * bell(x - 0.24 + 0.15 * t, 0.11) * Math.sin(7 * t + 1) +
    0.17 * bell(x - 0.82 - 0.17 * t, 0.12) * Math.cos(t * 7);
  return (
    0.81 +
    t * 0.49 -
    ridge * (1 - 0.42 * t) -
    fold * (1 - t) -
    0.13 * bell(x - 0.34 - t * 0.54, 0.13) * Math.sin(4 * t)
  );
}

export function Terrain({
  dark,
  ambient = false,
  green = false,
}: {
  dark: boolean;
  ambient?: boolean;
  green?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let lastScroll = 0;
    const scrolling = () => {
      lastScroll = performance.now();
    };
    let frame = 0,
      visible = true,
      last = 0,
      previousInput = 0;
    let w = 0,
      h = 0,
      columns = 0,
      rows = 0,
      depth = 0;
    let profile = new Float32Array(0),
      wave = new Float32Array(0),
      wake = new Float32Array(0);
    let tx = 0.5,
      x = 0.5,
      ty = 0.5,
      y = 0.5,
      pressure = 0,
      tilt = 0,
      phase = 0;
    const impulses: Impulse[] = [];
    function resize() {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      if (!w || !h) return;
      const ratio = Math.min(
        1.75,
        devicePixelRatio,
        Math.sqrt(3200000 / (w * h)),
      );
      canvas.width = w * ratio;
      canvas.height = h * ratio;
      ctx!.setTransform(ratio, 0, 0, ratio, 0, 0);
      const small = w < 690;
      columns = Math.min(280, Math.max(100, Math.round(w / 6)));
      rows = ambient ? 50 : small ? 65 : 96;
      depth = small ? 0.65 : 1;
      profile = new Float32Array((columns + 1) * rows);
      wave = new Float32Array(columns + 1);
      wake = new Float32Array(columns + 1);
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col <= columns; col++) {
          profile[row * (columns + 1) + col] =
            heightAt(col / columns, row / (rows - 1)) * h;
        }
      }
      const grad = ctx!.createLinearGradient(0, h * 0.35, w, h * 0.75);
      const palette = green
        ? ["#83c525", "#ade448", "#86bc25", "#6baf4b", "#9cca44"]
        : dark
          ? ["#ffb155", "#ff642d", "#f07b40", "#f95941", "#ffa54a"]
          : ["#ef6713", "#f04a19", "#ff7623", "#e94c27", "#f68922"];
      palette.forEach((color, index) => grad.addColorStop(index / 4, color));
      ctx!.strokeStyle = grad;
      ctx!.lineWidth = small ? 0.71 : 0.85;
      draw(performance.now(), 0);
      schedule();
    }
    function draw(now: number, delta: number) {
      if (!w || !h || !ctx) return;
      const reduced = motion.matches;
      const damping = 1 - Math.exp(-delta / 105);
      x += (tx - x) * damping;
      y += (ty - y) * damping;
      const intensity = now - previousInput < 1400 && previousInput ? 1 : 0;
      pressure +=
        (intensity - pressure) *
        (1 - Math.exp(-delta / (intensity ? 120 : 460)));
      tilt +=
        (Math.min(1, Math.max(0, scrollY / innerHeight)) - tilt) * damping;
      phase += delta * 0.00072;
      const time = reduced ? 0 : phase;
      while (impulses.length && now - impulses[0].time > 1800) impulses.shift();
      const spread = Math.min(0.22, 175 / w);
      for (let col = 0; col <= columns; col++) {
        const u = col / columns;
        wave[col] =
          h *
          (0.031 * Math.sin(u * 10 + time) +
            0.021 * Math.sin(u * 17 - time * 1.26) +
            0.012 * Math.sin(u * 27 + time * 1.4));
        let ripple = 0;
        if (!reduced) {
          for (const drop of impulses) {
            const age = (now - drop.time) * 0.001;
            const d = Math.abs(u - drop.x) - age * 0.33;
            ripple +=
              Math.cos(d * 42) *
              bell(d, 0.125) *
              Math.sin(Math.min(1, age * 5) * Math.PI * 0.5) *
              Math.pow(Math.max(0, 1 - age / 1.8), 2);
          }
          wake[col] =
            h *
            (0.086 * ripple -
              pressure * (0.046 + 0.094 * y) * bell(u - x, spread) +
              0.064 * tilt * Math.sin(u * 12 + tilt * 5));
        } else wake[col] = 0;
      }
      ctx.clearRect(0, 0, w, h);
      const dx = w / columns;
      for (let row = 0; row < rows; row++) {
        const t = row / (rows - 1);
        const offset = row * (columns + 1);
        const scale = (0.53 + 0.47 * Math.cos(t * 4 + time * 0.6)) * depth;
        const reach = 1 - 0.75 * t;
        const lift = h * 0.023 * Math.sin(time - t * 7);
        ctx.globalAlpha =
          (dark ? 0.28 : 0.21) +
          (dark ? 0.59 : 0.66) * Math.pow(Math.sin(Math.PI * t), 0.72);
        const base = ctx.strokeStyle;
        if (!green && row % 19 < 2)
          ctx.strokeStyle = dark ? "#a3d64e" : "#76ac23";
        ctx.beginPath();
        for (let col = 0; col <= columns; col++) {
          const z =
            profile[offset + col] +
            wave[col] * scale +
            wake[col] * reach +
            lift;
          ctx.lineTo(col * dx, z);
        }
        ctx.stroke();
        ctx.strokeStyle = base;
      }
    }
    function tick(now: number) {
      frame = 0;
      if (!visible || document.hidden || motion.matches) return;
      const elapsed = now - last;
      // Full refresh during interaction. Idle contours update less often.
      if (
        elapsed >=
        (now - lastScroll < 140
          ? ambient
            ? 95
            : 40
          : now - previousInput < 1800
            ? 14
            : ambient
              ? 64
              : 31)
      ) {
        draw(now, Math.min(50, elapsed));
        last = now;
      }
      schedule();
    }
    function schedule() {
      if (!frame && visible && !document.hidden && !motion.matches)
        frame = requestAnimationFrame(tick);
    }
    function input(e: PointerEvent) {
      if (motion.matches || !visible) return;
      tx = (e.clientX - innerWidth / 2) / w + 0.5;
      ty = e.clientY / innerHeight;
      previousInput = performance.now();
      if (e.type === "pointerdown") {
        if (impulses.length >= 3) impulses.shift();
        impulses.push({ x: tx, time: previousInput });
      }
    }
    function reset() {
      cancelAnimationFrame(frame);
      frame = 0;
      last = performance.now();
      if (motion.matches) {
        impulses.length = 0;
        draw(last, 0);
      } else schedule();
    }
    const viewport = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      reset();
    });
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    window.addEventListener("scroll", scrolling, { passive: true });
    viewport.observe(canvas);
    document.addEventListener("visibilitychange", reset);
    motion.addEventListener("change", reset);
    window.addEventListener("pointermove", input, { passive: true });
    window.addEventListener("pointerdown", input, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", scrolling);
      viewport.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", input);
      window.removeEventListener("pointerdown", input);
      document.removeEventListener("visibilitychange", reset);
      motion.removeEventListener("change", reset);
    };
  }, [ambient, dark, green]);
  return (
    <div aria-hidden="true" className={"terrain" + (ambient ? " ambient" : "")}>
      <canvas ref={ref} />
    </div>
  );
}
