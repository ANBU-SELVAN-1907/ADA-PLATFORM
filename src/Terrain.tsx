import { useEffect, useRef } from "react";

// Parametric elevation lines. Cache the landscape between resizes and animate the layer in CSS.
export function Terrain() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!,
      ctx = c.getContext("2d")!;
    let frame = 0;
    function render() {
      const w = c.clientWidth,
        h = c.clientHeight,
        ratio = Math.min(2, devicePixelRatio);
      if (!w || !h) return;
      c.width = w * ratio;
      c.height = h * ratio;
      ctx.scale(ratio, ratio);
      const narrow = w < 650;
      const bell = (x: number, center: number, width: number) =>
        Math.exp(-Math.pow((x - center) / width, 2));
      function point(x: number, t: number) {
        const side = bell(x, 0.102 - 0.19 * t, 0.155 + 0.075 * t),
          right = bell(x, 0.935 + 0.11 * t, 0.173 + 0.035 * t);
        const ripple =
          0.028 * Math.sin(x * 23 + t * 5) +
          0.017 * Math.cos(x * 38 - t * 9) +
          0.012 * Math.sin(x * 54 + 7 * t);
        const ridge =
          0.69 * side +
          0.65 * right +
          0.13 * bell(x, 0.5 + 0.23 * Math.sin(t * 4), 0.21) +
          ripple;
        const fold =
          0.21 * bell(x, 0.24 - 0.15 * t, 0.11) * Math.sin(7 * t + 1) +
          0.17 * bell(x, 0.82 + 0.17 * t, 0.12) * Math.cos(t * 7);
        return (
          h *
          (0.81 +
            t * 0.49 -
            ridge * (1 - 0.42 * t) -
            fold * (1 - t) -
            0.13 * bell(x, 0.34 + t * 0.54, 0.13) * Math.sin(4 * t))
        );
      }
      const count = narrow ? 68 : 108;
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        ctx.beginPath();
        for (let px = 0; px <= w + 3; px += 2) {
          const x = px / w,
            y = point(x, t);
          if (!px) ctx.moveTo(px, y);
          else ctx.lineTo(px, y);
        }
        ctx.strokeStyle =
          "rgba(244,82,21," +
          (0.21 + 0.63 * Math.pow(Math.sin(Math.PI * t), 0.72)) +
          ")";
        ctx.lineWidth = narrow ? 0.68 : 0.83;
        ctx.stroke();
      }
    }
    const resize = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(render);
    });
    resize.observe(c);
    return () => {
      resize.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  return (
    <div className="terrain" aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}
