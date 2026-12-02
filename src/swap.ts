// Swap (modo PAPER). No existe una ruta que cree un swap directo: el backend lo
// arma el agente y lo valida el gate. Este panel pide la propuesta con un mensaje
// fijo, muestra sus efectos antes de decidir y sólo acepta confirmaciones paper:
// una propuesta real se rechaza y nunca se firma desde acá.

export type SwapSide = "buy" | "sell";
export type SwapAsset = { symbol: string; name: string };
export type SwapLoad = {
  assets: SwapAsset[];
  cashUsd: number | null;
  range: { minUsd: number; maxUsd: number } | null;
};
export type SwapPreview = {
  id: string;
  side: SwapSide;
  symbol: string;
  amountUsd: number;
  quotedOut: string;
  quoteIn: string | null;
  minOut: string;
  slippageBps: number;
  priceImpactPct: number;
  referencePrice?: { priceUsd: number; source: string } | null;
  mode: string;
  expiresAt: string | null;
  cashAfterUsd: number | null;
  policy: { verdict: string; deltas: { symbol: string; amount: string }[]; reasons: string[] } | null;
};
export type SwapResult = { status: string; errorCode?: string; message?: string };

export type SwapGateway = {
  load: () => Promise<SwapLoad>;
  prepare: (input: { side: SwapSide; symbol: string; amountUsd: number }) => Promise<SwapPreview>;
  present: (id: string) => Promise<{ status: string; expiresAt: string }>;
  confirm: (id: string) => Promise<SwapResult>;
  cancel: (id: string) => Promise<void>;
};

export type SwapStrings = {
  loading: string;
  loadError: string;
  expired: string;
  empty: string;
  actionFailed: string;
  invalidAmount: string;
  outOfRange: (min: string, max: string) => string;
  paperBadge: string;
  limitNotice: string;
  limitExceeded: (used: string, daily: string) => string;
  errors: Record<string, string>;
  sideLabel: (side: SwapSide) => string;
  pay: string;
  receive: string;
  guaranteedMin: string;
  slippage: string;
  priceImpact: string;
  highImpact: string;
  referencePrice: string;
  referenceFixed: string;
  referenceUsed: (price: string, source: string) => string;
  cashAfter: string;
  policyOk: string;
  policyMissing: string;
  providerDown: string;
  policyViolation: string;
  expiresIn: (remaining: string) => string;
  previewExpired: string;
  notPaper: string;
  signing: string;
  executed: string;
  processing: string;
  failed: (code: string) => string;
  usd: (value: number) => string;
};

const HIGH_IMPACT_PCT = 1;

// El backend manda en la cotización paper el precio de referencia que usó y su
// origen. Mientras ese campo no esté publicado, este es el único punto a tocar:
// con el payload sin el campo, el panel cae al texto genérico del modo simulado.
export const referencePriceOf = (payload: any): { priceUsd: number; source: string } | null => {
  const priceUsd = Number(payload?.referencePrice?.priceUsd);
  const source = payload?.referencePrice?.source;
  return Number.isFinite(priceUsd) && priceUsd > 0 && typeof source === "string" && source
    ? { priceUsd, source }
    : null;
};

const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

export function mountSwapPanel(root: HTMLElement, strings: SwapStrings, gateway: SwapGateway, now: () => number = Date.now) {
  const find = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
  const doc = root.ownerDocument;
  const trigger = find<HTMLButtonElement>("swapBtn");
  const panel = find("swapPanel");
  const closeBtn = find<HTMLButtonElement>("swapClose");
  const state = find("swapState");
  const msg = find("swapMsg");
  const retry = find<HTMLButtonElement>("swapRetry");
  const badge = find("swapMode");
  const notice = find("swapLimitNotice");
  const empty = find("swapEmpty");
  const form = find<HTMLFormElement>("swapForm");
  const sideSelect = find<HTMLSelectElement>("swapSide");
  const assetSelect = find<HTMLSelectElement>("swapAsset");
  const amountInput = find<HTMLInputElement>("swapAmount");
  const cashLine = find("swapCash");
  const reviewBtn = find<HTMLButtonElement>("swapReview");
  const preview = find("swapPreview");
  const rows = find("swapRows");
  const impact = find("swapImpact");
  const refPrice = find("swapRefPrice");
  const policyNote = find("swapPolicy");
  const countdown = find("swapExpires");
  const confirmBtn = find<HTMLButtonElement>("swapConfirm");
  const cancelBtn = find<HTMLButtonElement>("swapCancel");
  const done = find("swapDone");
  const doneText = find("swapDoneText");
  const doneClose = find<HTMLButtonElement>("swapDoneClose");
  const page = root.querySelector<HTMLElement>(".main");
  let open = false;
  let seq = 0;
  let busy = false;
  let signing = false;
  let data: SwapLoad = { assets: [], cashUsd: null, range: null };
  let current: SwapPreview | null = null;
  let deadline = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  let lastFocus: HTMLElement | null = null;
  let inerted: Element[] = [];

  const shown = (el: Element) => !el.classList.contains("hidden") && !el.closest("[hidden]");
  const focusables = () => [...panel.querySelectorAll<HTMLElement>("button:not([disabled]), input, select")].filter(shown);
  const setMsg = (text: string) => { msg.textContent = text; };
  const stopTimer = () => { if (timer) { clearInterval(timer); timer = null; } };

  function errorText(e: any): string {
    if (e?.code === "UNAUTHORIZED") return strings.expired;
    if (e?.code === "LIMIT_EXCEEDED") {
      const d = e.details ?? {};
      if (typeof d.usedTodayUsd === "number" && typeof d.dailyUsd === "number") return strings.limitExceeded(String(d.usedTodayUsd), String(d.dailyUsd));
    }
    if (e?.code && strings.errors[e.code]) return strings.errors[e.code];
    return strings.actionFailed;
  }

  function showView(view: "form" | "preview" | "done") {
    form.hidden = view !== "form" || data.assets.length === 0;
    empty.hidden = !(view === "form" && data.assets.length === 0);
    preview.hidden = view !== "preview";
    done.hidden = view !== "done";
  }

  function tick() {
    if (!current) return;
    const left = deadline - now();
    const expired = deadline > 0 && left <= 0;
    countdown.textContent = deadline === 0 ? "" : expired ? strings.previewExpired : strings.expiresIn(clock(left));
    confirmBtn.disabled = busy || expired || deadline === 0 || current.mode !== "paper" || current.policy?.verdict !== "ok";
  }

  function renderPreview(p: SwapPreview) {
    current = p;
    rows.replaceChildren();
    const add = (k: string, v: string) => {
      const line = doc.createElement("div");
      line.className = "drow";
      line.append(
        Object.assign(doc.createElement("span"), { className: "k", textContent: k }),
        Object.assign(doc.createElement("span"), { className: "v num", textContent: v }),
      );
      rows.append(line);
    };
    const buy = p.side === "buy";
    add(strings.pay, buy ? `${strings.usd(p.amountUsd)} USDC` : `${p.quoteIn ?? ""} ${p.symbol}`.trim());
    add(strings.receive, buy ? `≈ ${p.quotedOut} ${p.symbol}` : `≈ ${strings.usd(p.amountUsd)} USDC`);
    add(strings.guaranteedMin, `${p.minOut} ${buy ? p.symbol : "USDC"}`);
    add(strings.slippage, `${p.slippageBps} bps`);
    add(strings.priceImpact, `${Math.abs(p.priceImpactPct)}%`);
    if (p.cashAfterUsd !== null) add(strings.cashAfter, strings.usd(p.cashAfterUsd));
    for (const d of p.policy?.deltas ?? []) add(d.symbol, d.amount);
    impact.textContent = Math.abs(p.priceImpactPct) >= HIGH_IMPACT_PCT ? strings.highImpact : "";
    refPrice.textContent = p.referencePrice
      ? strings.referenceUsed(strings.usd(p.referencePrice.priceUsd), p.referencePrice.source)
      : strings.referenceFixed;
    policyNote.textContent = !p.policy ? strings.policyMissing : p.policy.verdict === "ok" ? strings.policyOk : strings.policyViolation;
    if (p.mode !== "paper") setMsg(strings.notPaper);
    showView("preview");
    tick();
    stopTimer();
    timer = setInterval(tick, 1000);
  }

  async function startPresent(p: SwapPreview) {
    const mine = seq;
    try {
      const r = await gateway.present(p.id);
      if (!open || mine !== seq || current?.id !== p.id) return;
      if (r.status !== "pending_confirmation") throw Object.assign(new Error("not pending"), { code: "QUOTE_EXPIRED" });
      deadline = Date.parse(r.expiresAt);
      tick();
      confirmBtn.focus({ preventScroll: true });
    } catch (e: any) {
      if (!open || mine !== seq || current?.id !== p.id) return;
      leavePreview(true);
      setMsg(errorText(e));
    }
  }

  function leavePreview(reject: boolean) {
    stopTimer();
    const p = current;
    current = null;
    deadline = 0;
    if (p && reject) void gateway.cancel(p.id).catch(() => {});
    showView("form");
    amountInput.focus({ preventScroll: true });
  }

  async function refresh() {
    const mine = ++seq;
    stopTimer();
    current = null;
    form.hidden = true;
    empty.hidden = true;
    preview.hidden = true;
    done.hidden = true;
    msg.textContent = "";
    retry.classList.add("hidden");
    state.textContent = strings.loading;
    panel.setAttribute("aria-busy", "true");
    try {
      const loaded = await gateway.load();
      if (!open || mine !== seq) return;
      data = loaded;
      state.textContent = "";
      assetSelect.replaceChildren(...loaded.assets.map((a) => Object.assign(doc.createElement("option"), { value: a.symbol, textContent: `${a.symbol} · ${a.name}` })));
      cashLine.textContent = loaded.cashUsd === null ? "" : strings.usd(loaded.cashUsd);
      showView("form");
      amountInput.focus({ preventScroll: true });
    } catch (e: any) {
      if (!open || mine !== seq) return;
      const expired = e?.code === "UNAUTHORIZED";
      state.textContent = "";
      const down = e?.code === "JUPITER_UNAVAILABLE";
      msg.textContent = expired ? strings.expired : down ? strings.providerDown : strings.loadError;
      if (down) form.hidden = true;
      retry.classList.toggle("hidden", expired);
      (expired ? closeBtn : retry).focus({ preventScroll: true });
    } finally {
      if (mine === seq) panel.removeAttribute("aria-busy");
    }
  }

  function show() {
    if (open) return;
    open = true;
    lastFocus = doc.activeElement as HTMLElement | null;
    panel.classList.remove("hidden");
    badge.textContent = strings.paperBadge;
    notice.textContent = strings.limitNotice;
    trigger.setAttribute("aria-expanded", "true");
    page?.setAttribute("inert", "");
    inerted = [...root.children].filter((el) => el !== panel && !el.classList.contains("hidden"));
    inerted.forEach((el) => el.setAttribute("inert", ""));
    doc.addEventListener("keydown", onKey);
    void refresh();
  }

  function close() {
    if (!open) return;
    open = false;
    busy = false;
    seq++;
    stopTimer();
    const pending = current;
    current = null;
    deadline = 0;
    if (pending) void gateway.cancel(pending.id).catch(() => {});
    doc.removeEventListener("keydown", onKey);
    panel.classList.add("hidden");
    panel.removeAttribute("aria-busy");
    trigger.setAttribute("aria-expanded", "false");
    page?.removeAttribute("inert");
    inerted.forEach((el) => el.removeAttribute("inert"));
    inerted = [];
    amountInput.value = "";
    rows.replaceChildren();
    state.textContent = "";
    msg.textContent = "";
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

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    setMsg("");
    const amountUsd = Number(amountInput.value.trim().replace(",", "."));
    if (!Number.isFinite(amountUsd) || amountUsd <= 0) { setMsg(strings.invalidAmount); amountInput.focus(); return; }
    const range = data.range;
    if (range && (amountUsd < range.minUsd || amountUsd > range.maxUsd)) {
      setMsg(strings.outOfRange(String(range.minUsd), String(range.maxUsd)));
      amountInput.focus();
      return;
    }
    const side = sideSelect.value as SwapSide;
    const symbol = assetSelect.value;
    busy = true;
    reviewBtn.disabled = true;
    const mine = seq;
    let prepared: SwapPreview | null = null;
    try {
      prepared = await gateway.prepare({ side, symbol, amountUsd });
      if (!open || mine !== seq) { void gateway.cancel(prepared.id).catch(() => {}); return; }
      if (prepared.mode !== "paper") {
        void gateway.cancel(prepared.id).catch(() => {});
        throw Object.assign(new Error("not paper"), { code: "NOT_PAPER" });
      }
      if (prepared.side !== side || prepared.symbol !== symbol || Math.abs(prepared.amountUsd - amountUsd) > 1e-9) {
        void gateway.cancel(prepared.id).catch(() => {});
        throw Object.assign(new Error("proposal mismatch"), { code: "PROPOSAL_MISMATCH" });
      }
      renderPreview(prepared);
      void startPresent(prepared);
    } catch (e: any) {
      if (open) { setMsg(errorText(e)); showView("form"); }
    } finally {
      if (mine === seq) { busy = false; reviewBtn.disabled = false; tick(); }
    }
  });

  confirmBtn.addEventListener("click", async () => {
    if (!current || busy || current.mode !== "paper") return;
    const p = current;
    const mine = seq;
    busy = true;
    signing = true;
    cancelBtn.disabled = true;
    confirmBtn.disabled = true;
    setMsg("");
    state.textContent = strings.signing;
    try {
      const result = await gateway.confirm(p.id);
      if (!open || mine !== seq) return;
      stopTimer();
      current = null;
      deadline = 0;
      const reasonKey = result.errorCode === "SIMULATION_FAILED" ? "PROVIDER_DOWN" : (result.errorCode ?? result.status);
      doneText.textContent = result.status === "executed" ? strings.executed
        : result.status === "confirmed" || result.status === "executing" ? strings.processing
        : strings.failed(strings.errors[reasonKey] ?? strings.actionFailed);
      showView("done");
      doneClose.focus({ preventScroll: true });
    } catch (e: any) {
      if (!open || mine !== seq) return;
      stopTimer();
      current = null;
      deadline = 0;
      showView("form");
      setMsg(errorText(e));
      amountInput.focus({ preventScroll: true });
    } finally {
      if (mine === seq) {
        state.textContent = "";
        busy = false;
        signing = false;
        cancelBtn.disabled = false;
        tick();
      }
    }
  });

  cancelBtn.addEventListener("click", () => {
    if (busy || !current) return;
    leavePreview(true);
    setMsg("");
  });
  doneClose.addEventListener("click", close);
  retry.addEventListener("click", () => { void refresh(); });
  closeBtn.addEventListener("click", close);
  trigger.addEventListener("click", show);
  trigger.setAttribute("aria-expanded", "false");

  return { show, close, showTrigger: () => trigger.classList.remove("hidden") };
}
