import { useEffect } from "react";

/**
 * Page-wide pointer behaviour, from one set of listeners:
 *  - a soft light on a card follows the cursor (CSS reads --mx / --my);
 *  - any title text shows at once beside the cursor, and on tap, instead of after the browser's delay.
 */
export function usePointerEffects() {
  useEffect(() => {
    const tip = document.createElement("div");
    tip.className = "tip";
    tip.setAttribute("aria-hidden", "true");
    document.body.append(tip);
    let owner: Element | null = null;
    let text = "";

    const release = () => {
      if (owner && !owner.hasAttribute("title")) owner.setAttribute("title", text);
      owner = null;
      tip.classList.remove("on");
    };
    const place = (x: number, y: number) => {
      const w = tip.offsetWidth, h = tip.offsetHeight;
      const left = Math.max(8, Math.min(x + 14, window.innerWidth - w - 8));
      const top = y + 18 + h > window.innerHeight ? Math.max(8, y - h - 12) : y + 18;
      tip.style.transform = `translate(${left}px, ${top}px)`;
    };
    const over = (e: PointerEvent) => {
      const el = e.target instanceof Element ? e.target.closest("[title]") : null;
      if (owner && e.target instanceof Node && owner.contains(e.target) && (!el || el === owner)) return;
      release();
      const t = el?.getAttribute("title");
      if (!el || !t) return;
      owner = el; text = t;
      el.removeAttribute("title"); // stops the browser's own delayed tooltip; put back on leaving
      tip.textContent = t;
      place(e.clientX, e.clientY);
      tip.classList.add("on");
    };
    const move = (e: PointerEvent) => {
      const card = e.target instanceof Element ? e.target.closest<HTMLElement>(".panel, .hero, .inputs > fieldset") : null;
      if (card) {
        const r = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${e.clientX - r.left}px`);
        card.style.setProperty("--my", `${e.clientY - r.top}px`);
      }
      if (owner) place(e.clientX, e.clientY);
    };
    document.addEventListener("pointerover", over);
    document.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", release);
    window.addEventListener("scroll", release, { passive: true });
    window.addEventListener("hashchange", release);
    return () => {
      release(); tip.remove();
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", release);
      window.removeEventListener("scroll", release);
      window.removeEventListener("hashchange", release);
    };
  }, []);
}
