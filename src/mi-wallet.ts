// Mi Wallet (devnet) y Recibir. Construido contra el contrato C0: las rutas de
// vinculación, saldos y recibo son `unstable`, así que el panel se degrada sola
// cuando el backend todavía no las sirve, y nunca inventa una dirección.
import qrcode from "qrcode-generator";

export type WalletInfo = { id: string; address: string; network: string | null; provider?: string; custody?: string };
export type WalletBalance = { symbol: string; uiAmount: number; mint?: string };
export type ReceiveInfo = {
  address: string;
  network: string;
  mints: { symbol: string; decimals: number }[];
  guide: { title: string; steps: string[]; warning: string };
  faucet?: { available: boolean; instructions: string; url: string | null } | null;
};
export type WalletState = { wallet: WalletInfo | null; network: string | null; balances: WalletBalance[] | null; balancesSimulated?: boolean; receive: ReceiveInfo | null };

export type WalletGateway = {
  load: () => Promise<WalletState>;
  bind: () => Promise<WalletInfo>;
  unbind: (id: string) => Promise<void>;
};

export type WalletStrings = {
  loading: string;
  error: string;
  expired: string;
  bind: string;
  binding: string;
  bindUnavailable: string;
  copy: string;
  copied: string;
  noBalances: string;
  balancesSimulated: string;
  noGas: string;
  actionFailed: string;
  needDevnetWallet: string;
  networkLabel: (network: string) => string;
};

// Una dirección de Solana es base58 de 32 a 44 caracteres. Cualquier otra cosa
// no se pinta: un QR con basura manda el depósito a cualquier lado.
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const isAddress = (value: unknown): value is string => typeof value === "string" && SOLANA_ADDRESS.test(value);

const svgFor = (text: string, doc: Document) => {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `QR de la dirección ${text}`);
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
  const faucetLink = find<HTMLAnchorElement>("receiveFaucetLink");
  const page = root.querySelector<HTMLElement>(".main");
  let open = false;
  let seq = 0;
  let activeTab = 0;
  let lastFocus: HTMLElement | null = null;
  let current: WalletState | null = null;

  const shown = (el: Element) => !el.classList.contains("hidden") && !el.closest("[hidden]");
  const focusables = () => [...panel.querySelectorAll<HTMLElement>("button:not([disabled]):not([tabindex=\"-1\"])")].filter(shown);
  const setMsg = (text: string) => { msg.textContent = text; };

  function select(index: number) {
    const next = index === 1 && tabs[1].getAttribute("aria-disabled") === "true" ? 0 : index;
    activeTab = next;
    tabs.forEach((tab, i) => {
      tab.setAttribute("aria-selected", String(i === next));
      tab.tabIndex = i === next ? 0 : -1;
      views[i].hidden = i !== next;
    });
  }

  function setReceiveEnabled(enabled: boolean) {
    tabs[1].setAttribute("aria-disabled", String(!enabled));
    if (!enabled) select(0);
  }

  function clearReceive() {
    receiveAddress.textContent = "";
    receiveQr.replaceChildren();
    receiveGuide.replaceChildren();
    receiveMints.replaceChildren();
    faucet.hidden = true;
    faucetLink.hidden = true;
    faucetLink.removeAttribute("href");
  }

  function reset() {
    empty.hidden = true;
    bound.hidden = true;
    msg.textContent = "";
    retry.classList.add("hidden");
    networkChip.textContent = "";
    state.textContent = strings.loading;
    addressText.textContent = "";
    addressQr.replaceChildren();
    clearReceive();
  }

  function fillWalletAddress(address: string) {
    addressText.textContent = address;
    addressQr.replaceChildren(svgFor(address, doc));
  }

  function fillReceiveAddress(info: ReceiveInfo | null) {
    const own = current?.wallet?.address;
    const address = isAddress(info?.address) ? info!.address : isAddress(own) ? own : "";
    receiveAddress.textContent = address;
    receiveQr.replaceChildren(address ? svgFor(address, doc) : doc.createTextNode(""));
  }

  function renderBalances(rows: WalletBalance[] | null, simulated = false) {
    balances.replaceChildren();
    if (!rows || !rows.length) {
      balances.append(Object.assign(doc.createElement("p"), { className: "rail-note", textContent: simulated ? strings.balancesSimulated : strings.noBalances }));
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
    faucetLink.hidden = true;
    faucetLink.removeAttribute("href");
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
    if (info?.faucet?.available && info.network === "devnet") {
      faucet.hidden = false;
      faucetText.textContent = info.faucet.instructions;
      const href = info.faucet.url;
      if (typeof href === "string" && /^https:\/\//.test(href)) {
        faucetLink.href = href;
        faucetLink.hidden = false;
      }
    }
    fillReceiveAddress(info);
  }

  function paint(data: WalletState) {
    current = data;
    state.textContent = "";
    networkChip.textContent = data.network ? strings.networkLabel(data.network) : "";
    if (!isAddress(data.wallet?.address)) {
      empty.hidden = false;
      bound.hidden = true;
      setReceiveEnabled(false);
      setMsg(strings.needDevnetWallet);
      select(0);
      return;
    }
    empty.hidden = true;
    bound.hidden = false;
    fillWalletAddress(data.wallet!.address);
    renderBalances(data.balances, data.balancesSimulated);
    renderReceive(data.receive);
    setReceiveEnabled(true);
    select(activeTab);
  }

  async function refresh(focusOnLoad = false) {
    const mine = ++seq;
    reset();
    panel.setAttribute("aria-busy", "true");
    try {
      const data = await gateway.load();
      if (!open || mine !== seq) return;
      paint(data);
      if (focusOnLoad) closeBtn.focus({ preventScroll: true });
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

  const siblings = () => [...root.children].filter((el) => el !== panel && !el.classList.contains("hidden"));

  function show() {
    if (open) return;
    open = true;
    lastFocus = doc.activeElement as HTMLElement | null;
    panel.classList.remove("hidden");
    trigger.setAttribute("aria-expanded", "true");
    page?.setAttribute("inert", "");
    siblings().forEach((el) => el.setAttribute("inert", ""));
    doc.addEventListener("keydown", onKey);
    void refresh(true);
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
    siblings().forEach((el) => el.removeAttribute("inert"));
    current = null;
    bound.hidden = true;
    empty.hidden = true;
    state.textContent = "";
    msg.textContent = "";
    networkChip.textContent = "";
    addressText.textContent = "";
    addressQr.replaceChildren();
    balances.replaceChildren();
    gasNote.hidden = true;
    clearReceive();
    tabs[1].setAttribute("aria-disabled", "true");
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
      if (open && !isAddress(current?.wallet?.address)) {
        setMsg("");
        paint({ wallet: info, network: info.network, balances: null, receive: null });
      }
    } catch (e: any) {
      const text = e?.code === "PROOF_EXPIRED" ? strings.expired : e?.status === 404 ? strings.bindUnavailable : e?.message || strings.actionFailed;
      setMsg(text);
    } finally {
      bindBtn.disabled = false;
      bindBtn.textContent = strings.bind;
    }
  });
  unbindBtn.addEventListener("click", async () => {
    if (!current?.wallet) return;
    unbindBtn.disabled = true;
    try { await gateway.unbind(current.wallet.id); await refresh(); }
    catch { setMsg(strings.actionFailed); }
    finally { unbindBtn.disabled = false; }
  });
  copyBtn.addEventListener("click", () => { if (current?.wallet) void copy(current.wallet.address); });
  receiveCopy.addEventListener("click", () => {
    const address = receiveAddress.textContent;
    if (address) void copy(address);
  });
  retry.addEventListener("click", () => { void refresh(); });
  closeBtn.addEventListener("click", close);
  tabs.forEach((tab, index) => tab.addEventListener("click", () => select(index)));
  tabs.forEach((tab, index) => tab.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next = (index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
    if (tabs[next].getAttribute("aria-disabled") === "true") return;
    select(next);
    tabs[next].focus();
  }));
  trigger.addEventListener("click", show);
  trigger.setAttribute("aria-expanded", "false");
  setReceiveEnabled(false);
  select(0);

  return { show, close, showTrigger: () => trigger.classList.remove("hidden") };
}
