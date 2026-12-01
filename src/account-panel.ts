// Cuenta (AGEN-31): lo único que el contrato actual permite mostrar sin inventar
// rutas ni estados. Verificación de email, sesiones revocables, handle y borrado
// llegan con C0; hasta entonces no hay control que las insinúe.
export type AccountSession = { email: string; demo: boolean; expiresAt: string | null };

export type AccountStrings = {
  loading: string;
  error: string;
  expired: string;
  retry: string;
  sessionDemo: (hours: number) => string;
  sessionLive: string;
};

export function mountAccountPanel(
  root: HTMLElement,
  strings: AccountStrings,
  load: () => Promise<AccountSession>,
  onLogout: () => void,
) {
  const find = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
  const doc = root.ownerDocument;
  const trigger = find<HTMLButtonElement>("accountBtn");
  const panel = find("accountPanel");
  const email = find("accountEmail");
  const kind = find("accountSessionKind");
  const body = find("accountBody");
  const state = find("accountState");
  const msg = find("accountMsg");
  const retry = find<HTMLButtonElement>("accountRetry");
  const closeBtn = find<HTMLButtonElement>("accountClose");
  const page = root.querySelector<HTMLElement>(".main");
  const logoutBtn = find<HTMLButtonElement>("accountLogout");
  let open = false;
  let seq = 0;
  let lastFocus: HTMLElement | null = null;

  const focusables = () => [closeBtn, retry, logoutBtn].filter((el) => !el.classList.contains("hidden") && !el.hasAttribute("hidden"));
  const hoursLeft = (iso: string | null) => {
    const ms = iso ? new Date(iso).getTime() - Date.now() : NaN;
    return Number.isFinite(ms) ? Math.max(1, Math.ceil(ms / 3600000)) : 1;
  };

  async function refresh() {
    const mine = ++seq;
    body.hidden = true;
    retry.classList.add("hidden");
    msg.textContent = "";
    state.textContent = strings.loading;
    panel.setAttribute("aria-busy", "true");
    try {
      const session = await load();
      if (!open || mine !== seq) return;
      email.textContent = session.email;
      kind.textContent = session.demo ? strings.sessionDemo(hoursLeft(session.expiresAt)) : strings.sessionLive;
      state.textContent = "";
      body.hidden = false;
      closeBtn.focus({ preventScroll: true });
    } catch (e: any) {
      if (!open || mine !== seq) return;
      const expired = e?.code === "UNAUTHORIZED";
      state.textContent = "";
      msg.textContent = expired ? strings.expired : strings.error;
      retry.classList.toggle("hidden", expired);
      (expired ? logoutBtn : retry).focus({ preventScroll: true });
    } finally {
      if (mine === seq) panel.removeAttribute("aria-busy");
    }
  }

  function show() {
    if (open) return;
    open = true;
    lastFocus = doc.activeElement as HTMLElement | null;
    panel.classList.remove("hidden");
    trigger.setAttribute("aria-expanded", "true");
    page?.setAttribute("inert", "");
    doc.addEventListener("keydown", onKey);
    void refresh();
  }

  function close() {
    if (!open) return;
    open = false;
    seq++;
    doc.removeEventListener("keydown", onKey);
    panel.classList.add("hidden");
    panel.removeAttribute("aria-busy");
    trigger.setAttribute("aria-expanded", "false");
    page?.removeAttribute("inert");
    body.hidden = true;
    retry.classList.add("hidden");
    msg.textContent = "";
    state.textContent = "";
    lastFocus?.focus({ preventScroll: true });
  }

  function onKey(event: KeyboardEvent) {
    if (event.key === "Escape") { event.preventDefault(); close(); return; }
    if (event.key !== "Tab") return;
    const items = focusables();
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && doc.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && doc.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  trigger.addEventListener("click", show);
  closeBtn.addEventListener("click", close);
  retry.addEventListener("click", () => { void refresh(); });
  logoutBtn.addEventListener("click", () => onLogout());

  trigger.setAttribute("aria-expanded", "false");
  return { show, close, showTrigger: () => trigger.classList.remove("hidden") };
}
