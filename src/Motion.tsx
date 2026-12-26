import { useEffect, useRef } from "react";
import { setupScroll } from "./scroll";
import { flushSync } from "react-dom";

export function switchTheme(
  e: React.MouseEvent<HTMLButtonElement>,
  apply: () => void,
) {
  if (
    !document.startViewTransition ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    apply();
    return;
  }
  const rect = e.currentTarget.getBoundingClientRect();
  const x = rect.left + rect.width / 2,
    y = rect.top + rect.height / 2;
  const radius = Math.hypot(
    Math.max(x, innerWidth - x),
    Math.max(y, innerHeight - y),
  );
  const root = document.documentElement;
  root.style.setProperty("--theme-x", x + "px");
  root.style.setProperty("--theme-y", y + "px");
  root.style.setProperty("--radius", radius + "px");
  document.startViewTransition(() => flushSync(apply));
}

export function Motion() {
  const halo = useRef<HTMLDivElement>(null),
    line = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dispose = setupScroll();
    const nativeTimeline = CSS.supports("animation-timeline: scroll()");
    const dot = halo.current!,
      progress = line.current!;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0,
      scrollFrame = 0,
      x = innerWidth / 2,
      y = innerHeight / 2,
      tx = x,
      ty = y,
      fade = 0;
    function ease() {
      x += (tx - x) * 0.16;
      y += (ty - y) * 0.16;
      dot.style.transform = "translate3d(" + x + "px," + y + "px,0)";
      raf =
        Math.abs(tx - x) + Math.abs(ty - y) > 0.35
          ? requestAnimationFrame(ease)
          : 0;
    }
    function point(e: PointerEvent) {
      if (motion.matches) return;
      tx = e.clientX;
      ty = e.clientY;
      if (!raf) raf = requestAnimationFrame(ease);
      dot.classList.add("lit");
      clearTimeout(fade);
      fade = window.setTimeout(() => dot.classList.remove("lit"), 2200);
    }
    function tap(e: PointerEvent) {
      if (motion.matches || !e.isPrimary || e.button !== 0) return;
      point(e);
      const btn = (e.target as Element)?.closest<HTMLElement>(
        "button:not(:disabled),a,summary",
      );
      if (!btn) return;
      const b = btn.getBoundingClientRect();
      btn.style.setProperty("--tap-x", e.clientX - b.left + "px");
      btn.style.setProperty("--tap-y", e.clientY - b.top + "px");
      btn.classList.remove("tapped");
      requestAnimationFrame(() => {
        if (btn.isConnected) btn.classList.add("tapped");
      });
    }
    function done(e: AnimationEvent) {
      if (e.animationName === "ink")
        (e.target as HTMLElement).classList.remove("tapped");
    }
    function measure() {
      scrollFrame = 0;
      if (nativeTimeline) return;
      const max = document.documentElement.scrollHeight - innerHeight;
      const fraction = max > 0 ? Math.max(0, Math.min(1, scrollY / max)) : 0;
      progress.style.transform = "scaleX(" + fraction + ")";
      const hero = document.querySelector<HTMLElement>(".hero");
      if (hero && !nativeTimeline) {
        const n = motion.matches
          ? 0
          : Math.min(1, Math.max(0, scrollY / innerHeight));
        hero.style.setProperty("--offset", (n * 88).toFixed(2) + "px");
        hero.style.setProperty(
          "--fade",
          String(1 - Math.max(0, n - 0.28) * 1.45),
        );
      }
    }
    function scroll() {
      if (!scrollFrame) scrollFrame = requestAnimationFrame(measure);
    }
    const observer = new ResizeObserver(scroll);
    if (!nativeTimeline) observer.observe(document.body);
    if (!nativeTimeline)
      window.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("pointermove", point, { passive: true });
    window.addEventListener("pointerdown", tap, { passive: true });
    window.addEventListener("animationend", done);
    motion.addEventListener("change", scroll);
    return () => {
      dispose();
      observer.disconnect();
      cancelAnimationFrame(raf);
      cancelAnimationFrame(scrollFrame);
      clearTimeout(fade);
      window.removeEventListener("scroll", scroll);
      window.removeEventListener("pointermove", point);
      window.removeEventListener("pointerdown", tap);
      window.removeEventListener("animationend", done);
      motion.removeEventListener("change", scroll);
    };
  }, []);
  return (
    <>
      <div className="aura" ref={halo} aria-hidden="true" />
      <div ref={line} className="scroll-progress" aria-hidden="true" />
    </>
  );
}
