export type TourStep = { target: () => Element | null; title: string; body: string };
export type TourLabels = { next: string; back: string; skip: string; done: string; aria: string; step: (i: number, n: number) => string };
const KEY = "onda-tour-v1";

export const tourSeen = (storage: Pick<Storage, "getItem">) => { try { return storage.getItem(KEY) === "1"; } catch { return false; } };

// Tour guiado sin dependencias: una tarjeta fija con foco en su botón primario, el objetivo resaltado por clase,
// Esc o "Saltar" lo cierran y marcan el tour como visto; "Ver tour" lo vuelve a abrir.
export function createTour(o: { doc: Document; steps: TourStep[]; labels: TourLabels; storage: Pick<Storage, "setItem"> }) {
  const { doc, steps, labels } = o;
  let el: HTMLElement | null = null; let i = 0; let lit: Element | null = null; let opener: Element | null = null;
  const finish = () => { try { o.storage.setItem(KEY, "1"); } catch { /* ignore */ } stop(); };
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") finish(); };
  function stop() {
    lit?.classList.remove("tour-target"); lit = null; el?.remove(); el = null; doc.removeEventListener("keydown", onKey);
    (opener as HTMLElement | null)?.focus?.(); opener = null;
  }
  function paint() {
    const s = steps[i]; const last = i === steps.length - 1;
    lit?.classList.remove("tour-target"); lit = s.target();
    lit?.classList.add("tour-target"); (lit as HTMLElement | null)?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    const r = (lit as HTMLElement | null)?.getBoundingClientRect?.(); const win = doc.defaultView;
    el!.classList.toggle("tour-top", !!r && !!win && r.top + r.height / 2 > win.innerHeight / 2);
    el!.replaceChildren();
    const meta = doc.createElement("div"); meta.className = "tour-meta"; meta.textContent = labels.step(i + 1, steps.length);
    const h = doc.createElement("h2"); h.id = "tourTitle"; h.textContent = s.title;
    const p = doc.createElement("p"); p.textContent = s.body;
    const row = doc.createElement("div"); row.className = "tour-actions";
    const skip = doc.createElement("button"); skip.type = "button"; skip.className = "linklike"; skip.dataset.tour = "skip"; skip.textContent = labels.skip; skip.addEventListener("click", finish);
    const back = doc.createElement("button"); back.type = "button"; back.className = "btn-ghost"; back.dataset.tour = "back"; back.textContent = labels.back; back.hidden = i === 0; back.addEventListener("click", () => { i--; paint(); });
    const next = doc.createElement("button"); next.type = "button"; next.className = "btn-light"; next.dataset.tour = "next"; next.textContent = last ? labels.done : labels.next;
    next.addEventListener("click", () => { if (last) finish(); else { i++; paint(); } });
    row.append(skip, back, next); el!.append(meta, h, p, row);
    next.focus();
  }
  function start() {
    if (el) return;
    opener = doc.activeElement; i = 0;
    el = doc.createElement("div"); el.id = "tour"; el.className = "tour"; el.setAttribute("role", "dialog"); el.setAttribute("aria-labelledby", "tourTitle"); el.setAttribute("aria-label", labels.aria);
    doc.body.append(el); doc.addEventListener("keydown", onKey); paint();
  }
  return { start, stop, isOpen: () => !!el, get index() { return i; } };
}
