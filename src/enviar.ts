// Enviar (devnet). Construido contra el contrato C0: POST /transfers y el gate
// de confirmaciones son `unstable`, así que el panel se degrada cuando el
// backend no los sirve. El panel nunca firma: pide la firma al gateway, que la
// delega al puente de Privy (modal visible, gesto del usuario).

export type SendMint = "SOL" | "USDC";
export type SendBalance = { symbol: string; amountAtomic?: string; uiAmount: number };
export type SendState = { address: string | null; network: string | null; balances: SendBalance[] | null };
export type SendPreview = {
  id: string;
  to: string;
  toLabel?: string | null;
  mint: SendMint;
  amountAtomic: string;
  amountUsd: number;
  fee: { lamports: number; sol: number };
  destination: { known: boolean; coolingDown: boolean; availableAt: string | null };
  limits: { dailyUsd: number; usedTodayUsd: number; remainingTodayUsd: number };
  expiresAt: string;
};
export type SendResult = {
  status: string;
  message?: string;
  receipt?: { signature?: string; explorerUrl?: string; finality?: string };
};

export type SendGateway = {
  load: () => Promise<SendState>;
  prepare: (input: { mint: SendMint; amountAtomic: string; to: string; transferId: string }) => Promise<SendPreview>;
  confirm: (id: string) => Promise<SendResult>;
  cancel: (id: string) => Promise<void>;
};

export type SendStrings = {
  loading: string;
  loadError: string;
  expired: string;
  unavailable: string;
  actionFailed: string;
  invalidAddress: string;
  invalidAmount: string;
  limitNotice: string;
  needDevnetWallet: string;
  limitExceeded: (used: string, daily: string) => string;
  errors: Record<string, string>;
  networkLabel: (network: string) => string;
  newAddress: string;
  knownAddress: string;
  cooldown: (remaining: string) => string;
  expiresIn: (remaining: string) => string;
  previewExpired: string;
  amountLabel: string;
  feeLabel: string;
  totalLabel: string;
  afterLabel: (symbol: string) => string;
  insufficient: string;
  noGas: string;
  signing: string;
  uncertain: string;
  done: string;
  explorer: string;
  balanceLabel: (symbol: string, amount: string) => string;
};

const DECIMALS: Record<SendMint, number> = { SOL: 9, USDC: 6 };
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function toAtomic(text: string, decimals: number): string | null {
  const clean = text.trim().replace(",", ".");
  const m = /^(\d+)(?:\.(\d+))?$/.exec(clean);
  if (!m || (m[2] ?? "").length > decimals) return null;
  const atomic = BigInt(m[1] + (m[2] ?? "").padEnd(decimals, "0"));
  return atomic > 0n ? atomic.toString() : null;
}

export function fromAtomic(value: bigint, decimals: number): string {
  const negative = value < 0n;
  const abs = (negative ? -value : value).toString().padStart(decimals + 1, "0");
  const whole = abs.slice(0, abs.length - decimals);
  const frac = abs.slice(abs.length - decimals).replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${frac ? "." + frac : ""}`;
}

const balanceAtomic = (rows: SendBalance[] | null, symbol: string): bigint | null => {
  const row = rows?.find((r) => r.symbol === symbol);
  if (!row) return rows ? 0n : null;
  if (row.amountAtomic !== undefined && /^\d+$/.test(row.amountAtomic)) return BigInt(row.amountAtomic);
  return BigInt(Math.round(row.uiAmount * 10 ** DECIMALS[symbol as SendMint]));
};

const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

export function mountSendPanel(root: HTMLElement, strings: SendStrings, gateway: SendGateway, now: () => number = Date.now) {
  const find = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
  const doc = root.ownerDocument;
  const trigger = find<HTMLButtonElement>("sendBtn");
  const panel = find("sendPanel");
  const closeBtn = find<HTMLButtonElement>("sendClose");
  const state = find("sendState");
  const msg = find("sendMsg");
  const retry = find<HTMLButtonElement>("sendRetry");
  const net = find("sendNet");
  const notice = find("sendLimitNotice");
  const form = find<HTMLFormElement>("sendForm");
  const toInput = find<HTMLInputElement>("sendTo");
  const amountInput = find<HTMLInputElement>("sendAmount");
  const mintSelect = find<HTMLSelectElement>("sendMint");
  const balanceLine = find("sendBalance");
  const reviewBtn = find<HTMLButtonElement>("sendReview");
  const preview = find("sendPreview");
  const rows = find("sendRows");
  const newAddr = find("sendNewAddr");
  const cooldown = find("sendCooldown");
  const countdown = find("sendExpires");
  const warn = find("sendWarn");
  const confirmBtn = find<HTMLButtonElement>("sendConfirm");
  const cancelBtn = find<HTMLButtonElement>("sendCancel");
  const done = find("sendDone");
  const doneText = find("sendDoneText");
  const doneLink = find<HTMLAnchorElement>("sendDoneLink");
  const doneClose = find<HTMLButtonElement>("sendDoneClose");
  const page = root.querySelector<HTMLElement>(".main");
  let open = false;
  let seq = 0;
  let busy = false;
  let signing = false;
  let blocked = false;
  let wallet: SendState = { address: null, network: null, balances: null };
  let current: SendPreview | null = null;
  let transferId = "";
  let timer: ReturnType<typeof setInterval> | null = null;
  let lastFocus: HTMLElement | null = null;

  const shown = (el: Element) => !el.classList.contains("hidden") && !el.closest("[hidden]");
  const focusables = () => [...panel.querySelectorAll<HTMLElement>("button:not([disabled]), input, select")].filter(shown);
  const setMsg = (text: string) => { msg.textContent = text; };
  const stopTimer = () => { if (timer) { clearInterval(timer); timer = null; } };

  function errorText(e: any): string {
    if (e?.code === "UNAUTHORIZED") return strings.expired;
    if (e?.code === "LIMIT_EXCEEDED") {
      const d = e.details ?? {};
      return typeof d.usedTodayUsd === "number" && typeof d.dailyUsd === "number"
        ? strings.limitExceeded(String(d.usedTodayUsd), String(d.dailyUsd))
        : strings.errors.LIMIT_EXCEEDED ?? strings.actionFailed;
    }
    if (e?.code === "DESTINATION_COOLING_DOWN" && typeof e.details?.availableAt === "string") {
      const wait = Date.parse(e.details.availableAt) - now();
      if (wait > 0) return strings.cooldown(clock(wait));
    }
    if (e?.code && strings.errors[e.code]) return strings.errors[e.code];
    if (e?.status === 404) return strings.unavailable;
    return strings.actionFailed;
  }

  function showView(view: "form" | "preview" | "done") {
    form.hidden = view !== "form";
    preview.hidden = view !== "preview";
    done.hidden = view !== "done";
  }

  function tick() {
    if (!current) return;
    const left = Date.parse(current.expiresAt) - now();
    const expired = left <= 0;
    countdown.textContent = expired ? strings.previewExpired : strings.expiresIn(clock(left));
    const at = current.destination.availableAt;
    const wait = current.destination.coolingDown && at ? Date.parse(at) - now() : 0;
    cooldown.hidden = wait <= 0;
    if (wait > 0) cooldown.textContent = strings.cooldown(clock(wait));
    confirmBtn.disabled = busy || expired || wait > 0 || blocked;
  }

  function renderPreview(p: SendPreview) {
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
    const amount = BigInt(p.amountAtomic);
    const fee = BigInt(p.fee.lamports);
    const feeSol = fromAtomic(fee, 9);
    add(strings.amountLabel, `${fromAtomic(amount, DECIMALS[p.mint])} ${p.mint}`);
    add(strings.feeLabel, `${feeSol} SOL`);
    add(strings.totalLabel, p.mint === "SOL" ? `${fromAtomic(amount + fee, 9)} SOL` : `${fromAtomic(amount, 6)} USDC + ${feeSol} SOL`);

    const sol = balanceAtomic(wallet.balances, "SOL");
    const usdc = balanceAtomic(wallet.balances, "USDC");
    const afterSol = sol === null ? null : sol - fee - (p.mint === "SOL" ? amount : 0n);
    const afterUsdc = usdc === null ? null : usdc - (p.mint === "USDC" ? amount : 0n);
    if (afterSol !== null) add(strings.afterLabel("SOL"), `${fromAtomic(afterSol, 9)} SOL`);
    if (p.mint === "USDC" && afterUsdc !== null) add(strings.afterLabel("USDC"), `${fromAtomic(afterUsdc, 6)} USDC`);
    blocked = false;
    warn.textContent = "";
    if ((afterSol !== null && afterSol < 0n && p.mint === "SOL") || (afterUsdc !== null && afterUsdc < 0n)) { blocked = true; warn.textContent = strings.insufficient; }
    else if (sol !== null && sol < fee) { blocked = true; warn.textContent = strings.noGas; }

    find("sendToText").textContent = p.toLabel ? `${p.toLabel} · ${p.to}` : p.to;
    newAddr.textContent = p.destination.known ? strings.knownAddress : strings.newAddress;
    newAddr.classList.toggle("wallet-warning", !p.destination.known);
    showView("preview");
    tick();
    stopTimer();
    timer = setInterval(tick, 1000);
    confirmBtn.focus({ preventScroll: true });
  }

  function updateBalanceLine() {
    const mint = mintSelect.value as SendMint;
    const atomic = balanceAtomic(wallet.balances, mint);
    balanceLine.textContent = atomic === null ? "" : strings.balanceLabel(mint, `${fromAtomic(atomic, DECIMALS[mint])} ${mint}`);
  }

  async function refresh() {
    const mine = ++seq;
    stopTimer();
    current = null;
    showView("form");
    form.hidden = true;
    msg.textContent = "";
    retry.classList.add("hidden");
    state.textContent = strings.loading;
    panel.setAttribute("aria-busy", "true");
    try {
      const data = await gateway.load();
      if (!open || mine !== seq) return;
      wallet = data;
      state.textContent = "";
      net.textContent = data.network ? strings.networkLabel(data.network) : "";
      form.hidden = false;
      reviewBtn.disabled = !data.address;
      if (!data.address) setMsg(strings.needDevnetWallet);
      updateBalanceLine();
      toInput.focus({ preventScroll: true });
    } catch (e: any) {
      if (!open || mine !== seq) return;
      const expired = e?.code === "UNAUTHORIZED";
      state.textContent = "";
      msg.textContent = expired ? strings.expired : strings.loadError;
      retry.classList.toggle("hidden", expired);
      (expired ? closeBtn : retry).focus({ preventScroll: true });
    } finally {
      if (mine === seq) panel.removeAttribute("aria-busy");
    }
  }

  let inerted: Element[] = [];

  function show() {
    if (open) return;
    open = true;
    lastFocus = doc.activeElement as HTMLElement | null;
    panel.classList.remove("hidden");
    notice.textContent = strings.limitNotice;
    trigger.setAttribute("aria-expanded", "true");
    page?.setAttribute("inert", "");
    inerted = [...root.children].filter((el) => el !== panel && !el.classList.contains("hidden"));
    inerted.forEach((el) => el.setAttribute("inert", ""));
    doc.addEventListener("keydown", onKey);
    void refresh();
  }

  function close() {
    if (!open || signing) return;
    open = false;
    busy = false;
    seq++;
    stopTimer();
    const pending = current;
    current = null;
    transferId = "";
    if (pending) void gateway.cancel(pending.id).catch(() => {});
    doc.removeEventListener("keydown", onKey);
    panel.classList.add("hidden");
    panel.removeAttribute("aria-busy");
    trigger.setAttribute("aria-expanded", "false");
    page?.removeAttribute("inert");
    inerted.forEach((el) => el.removeAttribute("inert"));
    inerted = [];
    toInput.value = "";
    amountInput.value = "";
    rows.replaceChildren();
    state.textContent = "";
    msg.textContent = "";
    net.textContent = "";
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
    const to = toInput.value.trim();
    const mint = mintSelect.value as SendMint;
    if (!SOLANA_ADDRESS.test(to)) { setMsg(strings.invalidAddress); toInput.focus(); return; }
    if (to === wallet.address) { setMsg(strings.errors.DESTINATION_NOT_ALLOWED ?? strings.invalidAddress); return; }
    const amountAtomic = toAtomic(amountInput.value, DECIMALS[mint]);
    if (!amountAtomic) { setMsg(strings.invalidAmount); amountInput.focus(); return; }
    transferId = transferId || crypto.randomUUID();
    busy = true;
    reviewBtn.disabled = true;
    const mine = seq;
    let prepared: SendPreview | null = null;
    try {
      prepared = await gateway.prepare({ mint, amountAtomic, to, transferId });
      if (!open || mine !== seq) { void gateway.cancel(prepared.id).catch(() => {}); transferId = ""; return; }
      if (prepared.to !== to || prepared.mint !== mint || prepared.amountAtomic !== amountAtomic) throw new Error("preview mismatch");
      renderPreview(prepared);
    } catch (e: any) {
      if (prepared) { current = null; stopTimer(); void gateway.cancel(prepared.id).catch(() => {}); }
      if (e?.status !== undefined || e?.code || prepared) transferId = "";
      if (open) { setMsg(errorText(e)); showView("form"); }
    } finally {
      busy = false;
      reviewBtn.disabled = !wallet.address;
      tick();
    }
  });

  confirmBtn.addEventListener("click", async () => {
    if (!current || busy) return;
    const p = current;
    busy = true;
    signing = true;
    cancelBtn.disabled = true;
    confirmBtn.disabled = true;
    setMsg("");
    state.textContent = strings.signing;
    try {
      const result = await gateway.confirm(p.id);
      stopTimer();
      current = null;
      transferId = "";
      doneText.textContent = result.status === "executed" ? strings.done : result.message || strings.uncertain;
      const url = result.receipt?.explorerUrl;
      doneLink.hidden = !(typeof url === "string" && /^https:\/\//.test(url));
      if (!doneLink.hidden) { doneLink.href = url!; doneLink.textContent = strings.explorer; }
      showView("done");
      doneClose.focus({ preventScroll: true });
    } catch (e: any) {
      stopTimer();
      current = null;
      transferId = "";
      if (e?.uncertain) {
        doneText.textContent = strings.uncertain;
        doneLink.hidden = true;
        showView("done");
        doneClose.focus({ preventScroll: true });
      } else {
        setMsg(errorText(e));
        showView("form");
        toInput.focus({ preventScroll: true });
      }
    } finally {
      state.textContent = "";
      busy = false;
      signing = false;
      cancelBtn.disabled = false;
      tick();
    }
  });

  cancelBtn.addEventListener("click", () => {
    if (busy || !current) return;
    const id = current.id;
    current = null;
    transferId = "";
    stopTimer();
    void gateway.cancel(id).catch(() => {});
    showView("form");
    setMsg("");
    toInput.focus({ preventScroll: true });
  });
  doneClose.addEventListener("click", close);
  mintSelect.addEventListener("change", updateBalanceLine);
  retry.addEventListener("click", () => { void refresh(); });
  closeBtn.addEventListener("click", close);
  trigger.addEventListener("click", show);
  trigger.setAttribute("aria-expanded", "false");

  return { show, close, showTrigger: () => trigger.classList.remove("hidden") };
}
