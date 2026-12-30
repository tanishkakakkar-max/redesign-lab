import { type ReactNode, useEffect, useRef, useState } from "react";
import { PageShown } from "./visuals";

/** One page per job, in the order a redesign is worked through. The id is the URL hash (#/impact). */
export const PAGES = [
  { id: "product", name: "Product", group: "Set up" },
  { id: "impact", name: "Impact", group: "Results" },
  { id: "recommendation", name: "Recommendation", group: "Results" },
  { id: "levers", name: "Levers", group: "Explore" },
  { id: "what-if", name: "What if", group: "Explore" },
  { id: "critique", name: "Critique", group: "Explore" },
  { id: "sources", name: "Sources", group: "Reference" },
  { id: "designs", name: "Saved designs", group: "Reference" },
] as const;
export type PageId = (typeof PAGES)[number]["id"];

const fromHash = (): PageId => PAGES.find((p) => `#/${p.id}` === window.location.hash)?.id ?? "product";

/** Current page from the URL hash, so Back, Forward, reload and links all work. */
export function usePage(): PageId {
  const [page, setPage] = useState<PageId>(fromHash);
  useEffect(() => {
    const onHash = () => setPage(fromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => { document.title = `${PAGES.find((p) => p.id === page)!.name} | Redesign Lab`; }, [page]);
  return page;
}

export type NavFigures = Partial<Record<PageId, string>>;

export function Nav({ page, figures }: { page: PageId; figures: NavFigures }) {
  const list = useRef<HTMLDivElement>(null);
  // On phones the nav is a sideways strip: keep the current page's link in view.
  useEffect(() => {
    const box = list.current;
    const link = box?.querySelector<HTMLElement>("[aria-current]");
    if (box && link) box.scrollLeft = link.offsetLeft - (box.clientWidth - link.offsetWidth) / 2;
  }, [page]);
  const groups = [...new Set(PAGES.map((p) => p.group))];
  return (
    <nav className="nav" aria-label="Pages" ref={list}>
      {groups.map((g) => (
        <div className="navgroup" key={g}>
          <span className="navlabel">{g}</span>
          {PAGES.filter((p) => p.group === g).map((p) => (
            <a key={p.id} href={`#/${p.id}`} aria-current={p.id === page ? "page" : undefined}>{p.name}{figures[p.id] && <span className="navfig">{figures[p.id]}</span>}</a>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** Pages stay mounted while hidden, so a critique run or a what-if selection survives switching. */
export function Page({ id, page, children }: { id: PageId; page: PageId; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = id === page;
  const wasShown = useRef(shown);
  useEffect(() => {
    if (shown && !wasShown.current) {
      window.scrollTo(0, 0);
      ref.current?.focus({ preventScroll: true });
    }
    wasShown.current = shown;
  }, [shown]);
  const next = PAGES[PAGES.findIndex((p) => p.id === id) + 1];
  return (
    <div className="page" ref={ref} hidden={!shown} tabIndex={-1} role="group" aria-label={PAGES.find((p) => p.id === id)!.name}>
      <PageShown.Provider value={shown}>{children}</PageShown.Provider>
      {next && <a className="next" href={`#/${next.id}`}>Next: {next.name}</a>}
    </div>
  );
}
