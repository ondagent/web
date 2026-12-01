// Mi Wallet (devnet) y Recibir. Construido contra el contrato C0: las rutas de
// vinculación, saldos y recibo son `unstable`, así que el panel se degrada sola
// cuando el backend todavía no las sirve, y nunca inventa una dirección.
import qrcode from "qrcode-generator";

export type WalletInfo = { id: string; address: string; network: string; provider?: string; custody?: string };
export type WalletBalance = { symbol: string; uiAmount: number; mint?: string };
export type ReceiveInfo = {
  address: string;
  network: string;
  mints: { symbol: string; decimals: number }[];
  guide: { title: string; steps: string[]; warning: string };
  faucet?: { available: boolean; instructions: string; url: string | null } | null;
};
export type WalletState = { wallet: WalletInfo | null; network: string; balances: WalletBalance[] | null; receive: ReceiveInfo | null };

export type WalletGateway = {
  load: () => Promise<WalletState>;
  bind: () => Promise<WalletInfo>;
  unbind: (id: string) => Promise<void>;
  refresh: (id: string) => Promise<WalletBalance[] | null>;
  receive: (id: string) => Promise<ReceiveInfo | null>;
};

export type WalletStrings = {
  loading: string;
  error: string;
  expired: string;
  retry: string;
  emptyTitle: string;
  emptyBody: string;
  bind: string;
  binding: string;
  bindUnavailable: string;
  addressLabel: string;
  copy: string;
  copied: string;
  balancesTitle: string;
  noBalances: string;
  noGas: string;
  unbind: string;
  unbindHint: string;
  receiveTab: string;
  walletTab: string;
  faucetTitle: string;
  faucetOnlyDevnet: string;
  actionFailed: string;
  networkLabel: (network: string) => string;
};

const svgFor = (text: string, doc: Document) => {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", text);
  const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
  let d = "";
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) if (qr.isDark(row, col)) d += `M${col} ${row}h1v1h-1z`;
  }
  path.setAttribute("d", d);
  path.setAttribute("fill", "currentColor");
  svg.append(path);
  return svg;
};

export function mountWalletPanel(root: HTMLElement, strings: WalletStrings, gateway: WalletGateway) {
  const find = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
  const doc = root.ownerDocument;
  const trigger = find<HTMLButtonElement>("walletBtn");
  const panel = find("walletPanel");
  const tabs = [find("walletTabWallet"), find("walletTabReceive")];
  const views = [find("walletViewWallet"), find("walletViewReceive")];
  const state = find("walletState");
  const msg = find("walletMsg");
  const retry = find<HTMLButtonElement>("walletRetry");
  const closeBtn = find<HTMLButtonElement>("walletClose");
  const empty = find("walletEmpty");
  const bindBtn = find<HTMLButtonElement>("walletBind");
  const bound = find("walletBound");
  const addressText = find("walletAddressText");
  const addressQr = find("walletAddressQr");
  const copyBtn = find<HTMLButtonElement>("walletCopy");
  const networkChip = find("miWalletNet");
  const balances = find("miWalletBalances");
  const gasNote = find("walletGasNote");
  const unbindBtn = find<HTMLButtonElement>("walletUnbind");
  const receiveQr = find("receiveQr");
  const receiveAddress = find("receiveAddress");
  const receiveCopy = find<HTMLButtonElement>("receiveCopy");
  const receiveGuide = find("receiveGuide");
  const receiveMints = find("receiveMints");
  const faucet = find("receiveFaucet");
  const faucetText = find("receiveFaucetText");
  const page = root.querySelector<HTMLElement>(".main");
  let open = false;
  let seq = 0;
  let lastFocus: HTMLElement | null = null;
  let current: WalletState | null = null;

  const shown = (el: Element) => !el.classList.contains("hidden") && !el.closest("[hidden]");
  const focusables = () => [...panel.querySelectorAll<HTMLElement>("button:not([disabled]):not([tabindex=\"-1\"])")].filter(shown);
  const setMsg = (text: string) => { msg.textContent = text; };

  function select(index: number) {
    tabs.forEach((tab, i) => {
      tab.setAttribute("aria-selected", String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
      views[i].hidden = i !== index;
    });
  }

  function reset() {
    empty.hidden = true;
    bound.hidden = true;
    msg.textContent = "";
    retry.classList.add("hidden");
    networkChip.textContent = "";
    state.textContent = strings.loading;
  }

  function fillAddress(text: string) {
    addressText.textContent = text;
    addressQr.replaceChildren(svgFor(text, doc));
    receiveAddress.textContent = text;
    receiveQr.replaceChildren(svgFor(text, doc));
  }

  function renderBalances(rows: WalletBalance[] | null) {
    balances.replaceChildren();
    if (!rows || !rows.length) {
      balances.append(Object.assign(doc.createElement("p"), { className: "rail-note", textContent: strings.noBalances }));
      gasNote.hidden = true;
      return;
    }
    for (const row of rows) {
      const line = doc.createElement("div");
      line.className = "drow";
      line.append(
        Object.assign(doc.createElement("span"), { className: "k", textContent: row.symbol }),
        Object.assign(doc.createElement("span"), { className: "v num", textContent: String(row.uiAmount) }),
      );
      balances.append(line);
    }
    const sol = rows.find((r) => r.symbol === "SOL");
    gasNote.hidden = !(sol && Number(sol.uiAmount) === 0);
  }

  function renderReceive(info: ReceiveInfo | null) {
    receiveGuide.replaceChildren();
    receiveMints.replaceChildren();
    faucet.hidden = true;
    const devnet = info?.network === "devnet";
    if (info?.guide) {
      receiveGuide.append(Object.assign(doc.createElement("p"), { className: "wallet-guide-title", textContent: info.guide.title }));
      const list = doc.createElement("ol");
      for (const step of info.guide.steps) list.append(Object.assign(doc.createElement("li"), { textContent: step }));
      receiveGuide.append(list);
      receiveGuide.append(Object.assign(doc.createElement("p"), { className: "wallet-warning", textContent: info.guide.warning }));
    }
    for (const mint of info?.mints ?? []) {
      receiveMints.append(Object.assign(doc.createElement("span"), { className: "mint-chip", textContent: mint.symbol }));
    }
    if (info?.faucet?.available && devnet) {
      faucet.hidden = false;
      faucetText.textContent = info.faucet.instructions;
    }
  }

  async function refresh() {
    const mine = ++seq;
    reset();
    panel.setAttribute("aria-busy", "true");
    try {
      const data = await gateway.load();
      if (!open || mine !== seq) return;
      current = data;
      state.textContent = "";
      networkChip.textContent = strings.networkLabel(data.wallet?.network ?? data.network);
      if (!data.wallet?.address) {
        empty.hidden = false;
        bound.hidden = true;
        select(0);
        return;
      }
      empty.hidden = true;
      bound.hidden = false;
      fillAddress(data.wallet.address);
      renderBalances(data.balances);
      renderReceive(data.receive);
      select(0);
      closeBtn.focus({ preventScroll: true });
    } catch (e: any) {
      if (!open || mine !== seq) return;
      const expired = e?.code === "UNAUTHORIZED";
      state.textContent = "";
      msg.textContent = expired ? strings.expired : strings.error;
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
    bound.hidden = true;
    empty.hidden = true;
    state.textContent = "";
    msg.textContent = "";
    current = null;
    addressText.textContent = "";
    addressQr.replaceChildren();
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

  const copy = async (text: string) => {
    try { await doc.defaultView!.navigator.clipboard.writeText(text); setMsg(strings.copied); }
    catch { setMsg(strings.actionFailed); }
  };

  bindBtn.addEventListener("click", async () => {
    bindBtn.disabled = true;
    bindBtn.textContent = strings.binding;
    try {
      const info = await gateway.bind();
      await refresh();
      if (open && !current?.wallet?.address) {
        current = { wallet: info, network: info.network, balances: null, receive: null };
        networkChip.textContent = strings.networkLabel(info.network);
        empty.hidden = true;
        bound.hidden = false;
        fillAddress(info.address);
        renderBalances(null);
        renderReceive(null);
        select(0);
      }
    }
    catch (e: any) { setMsg(e?.code === "PROOF_EXPIRED" ? strings.expired : e?.message || strings.actionFailed); }
    finally { bindBtn.disabled = false; bindBtn.textContent = strings.bind; }
  });
  unbindBtn.addEventListener("click", async () => {
    if (!current?.wallet) return;
    unbindBtn.disabled = true;
    try { await gateway.unbind(current.wallet.id); await refresh(); }
    catch { setMsg(strings.actionFailed); }
    finally { unbindBtn.disabled = false; }
  });
  copyBtn.addEventListener("click", () => { if (current?.wallet) void copy(current.wallet.address); });
  receiveCopy.addEventListener("click", () => { if (current?.wallet) void copy(current.wallet.address); });
  retry.addEventListener("click", () => { void refresh(); });
  closeBtn.addEventListener("click", close);
  tabs.forEach((tab, index) => tab.addEventListener("click", () => select(index)));
  tabs.forEach((tab, index) => tab.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next = (index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
    select(next);
    tabs[next].focus();
  }));
  trigger.addEventListener("click", show);
  trigger.setAttribute("aria-expanded", "false");
  select(0);

  return { show, close, showTrigger: () => trigger.classList.remove("hidden"), refresh };
}
