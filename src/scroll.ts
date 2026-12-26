import Lenis from "lenis";
import "lenis/dist/lenis.css";

let controller: Lenis | undefined;
export function setupScroll() {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  function configure() {
    controller?.destroy();
    controller = undefined;
    if (reduced.matches) return;
    controller = new Lenis({
      autoRaf: true,
      lerp: 0.128,
      smoothWheel: true,
      syncTouch: false,
      wheelMultiplier: 0.94,
      anchors: { lerp: 0.115 },
      prevent: (el) =>
        el.matches("dialog,select,textarea,[data-native-scroll]"),
      virtualScroll: () => !document.querySelector("dialog[open]"),
    });
  }
  configure();
  reduced.addEventListener("change", configure);
  return () => {
    reduced.removeEventListener("change", configure);
    controller?.destroy();
    controller = undefined;
  };
}
export function scrollPage(
  target: number | HTMLElement = 0,
  immediate = false,
) {
  if (controller) {
    controller.resize();
    controller.scrollTo(target, {
      immediate,
      force: true,
      offset: typeof target === "number" ? 0 : -20,
    });
  } else if (typeof target === "number")
    window.scrollTo({ top: target, behavior: "instant" });
  else target.scrollIntoView({ block: "start", behavior: "instant" });
}
