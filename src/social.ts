// Social (paper): visibilidad, perfiles, amigos, seguir y copy como propuestas.
// Todo es paper. Una propuesta de copy nunca se ejecuta sola: cada una pide su
// propia confirmación y sólo se confirma si es paper. El panel no muestra
// direcciones on-chain ajenas ni montos cuando el perfil oculta importes.

export type Visibility = "private" | "friends" | "public";
export type Profile = {
  handle: string;
  displayName: string;
  visibility: string;
  relationship: string;
  hideAmounts: boolean;
  friendsCount: number;
  followersCount: number;
};
export type PortfolioView = {
  visibility: string;
  hideAmounts: boolean;
  totalUsd: number | null;
  totalPct: number | null;
  positions: { symbol: string; weightPct: number; valueUsd?: number }[];
};
export type Proposal = {
  id: string;
  confirmationId: string;
  leaderHandle: string;
  symbol: string;
  side: string;
  amountUsd: number;
  expiresAt: string;
  state: string;
};
export type FriendRequest = { id: string; handle: string; displayName: string };
export type MyVisibility = { portfolio: string; hideAmounts: boolean };
export type DecideResult = { status: string };

export type SocialGateway = {
  setVisibility: (input: { portfolio: Visibility; hideAmounts: boolean }) => Promise<{ portfolio: Visibility; hideAmounts: boolean }>;
  lookup: (handle: string) => Promise<Profile>;
  portfolio: (handle: string) => Promise<PortfolioView>;
  friendRequest: (handle: string) => Promise<void>;
  follow: (handle: string, on: boolean) => Promise<void>;
  copy: (handle: string, capUsd: number | null) => Promise<void>;
  account?: () => Promise<{ handle: string | null; demo: boolean }>;
  proposals: () => Promise<Proposal[]>;
  visibility: () => Promise<MyVisibility>;
  requests: () => Promise<FriendRequest[]>;
  decideRequest: (id: string, action: "accept" | "decline") => Promise<void>;
  decide: (proposal: Proposal, action: "confirm" | "reject") => Promise<DecideResult>;
};

export type SocialStrings = {
  loading: string;
  loadError: string;
  expired: string;
  actionFailed: string;
  notFound: string;
  unavailable: string;
  paperBadge: string;
  limitNotice: string;
  needHandleAccount: string;
  errors: Record<string, string>;
  visibilitySaved: string;
  relationship: (value: string) => string;
  counts: (friends: number, followers: number) => string;
  profileLine: (name: string, handle: string, visibility: string) => string;
  portfolioHidden: string;
  portfolioTotal: (usd: string) => string;
  portfolioPct: (pct: string) => string;
  noPositions: string;
  friendSent: string;
  followed: string;
  unfollowed: string;
  copyStarted: string;
  copyStopped: string;
  invalidHandle: string;
  invalidCap: string;
  requestLine: (name: string, handle: string) => string;
  requestsEmpty: string;
  accept: string;
  decline: string;
  requestAccepted: string;
  proposalLine: (leader: string, side: string, symbol: string, usd: string) => string;
  proposalExpires: (remaining: string) => string;
  proposalExpired: string;
  proposalsEmpty: string;
  proposalDone: string;
  proposalRejected: string;
  proposalNotPaper: string;
  proposalFailed: string;
  confirm: string;
  reject: string;
};

const HANDLE = /^[a-z0-9_]{3,32}$/;
const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

export function mountSocialPanel(root: HTMLElement, strings: SocialStrings, gateway: SocialGateway, now: () => number = Date.now) {
  const find = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
  const doc = root.ownerDocument;
  const trigger = find<HTMLButtonElement>("socialBtn");
  const panel = find("socialPanel");
  const closeBtn = find<HTMLButtonElement>("socialClose");
  const msg = find("socialMsg");
  const state = find("socialState");
  const badge = find("socialMode");
  const tabs = [find("socialTabVis"), find("socialTabPeople"), find("socialTabCopy")];
  const views = [find("socialViewVis"), find("socialViewPeople"), find("socialViewCopy")];
  const visForm = find<HTMLFormElement>("socialVisForm");
  const visSelect = find<HTMLSelectElement>("socialVisibility");
  const hideBox = find<HTMLInputElement>("socialHideAmounts");
  const lookupForm = find<HTMLFormElement>("socialLookupForm");
  const handleInput = find<HTMLInputElement>("socialHandle");
  const card = find("socialProfile");
  const cardLine = find("socialProfileLine");
  const cardMeta = find("socialProfileMeta");
  const folio = find("socialPortfolio");
  const friendBtn = find<HTMLButtonElement>("socialFriend");
  const followBtn = find<HTMLButtonElement>("socialFollow");
  const unfollowBtn = find<HTMLButtonElement>("socialUnfollow");
  const portfolioBtn = find<HTMLButtonElement>("socialShowPortfolio");
  const capInput = find<HTMLInputElement>("socialCap");
  const copyBtn = find<HTMLButtonElement>("socialCopyStart");
  const stopBtn = find<HTMLButtonElement>("socialCopyStop");
  const copyNotice = find("socialCopyNotice");
  const list = find("socialProposals");
  const empty = find("socialProposalsEmpty");
  const refreshBtn = find<HTMLButtonElement>("socialRefresh");
  const requestList = find("socialRequests");
  const requestsEmpty = find("socialRequestsEmpty");
  const page = root.querySelector<HTMLElement>(".main");
  let open = false;
  let seq = 0;
  let pseq = 0;
  const resolved = new Set<string>();
  const ticks = new Map<string, () => void>();
  let active = 0;
  let profile: Profile | null = null;
  let proposals: Proposal[] = [];
  let requests: FriendRequest[] = [];
  let rseq = 0;
  let vseq = 0;
  const busy = new Set<string>();
  let timer: ReturnType<typeof setInterval> | null = null;
  let lastFocus: HTMLElement | null = null;
  let inerted: Element[] = [];

  const shown = (el: Element) => !el.classList.contains("hidden") && !el.closest("[hidden]");
  const focusables = () => [...panel.querySelectorAll<HTMLElement>("button:not([disabled]), input, select")].filter(shown);
  const setMsg = (text: string) => { msg.textContent = text; };

  function errorText(e: any, on404: string = strings.unavailable): string {
    if (e?.status === 401 || e?.code === "UNAUTHORIZED") return strings.expired;
    if (e?.code === "PROFILE_NOT_FOUND") return strings.errors[e.code] ?? strings.notFound;
    if (e?.status === 404) return strings.errors[e?.code] ?? on404;
    if (e?.code && strings.errors[e.code]) return strings.errors[e.code];
    return strings.actionFailed;
  }

  function select(index: number) {
    active = index;
    tabs.forEach((tab, i) => {
      tab.setAttribute("aria-selected", String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
      views[i].hidden = i !== index;
    });
    if (index === 1 && open) void loadRequests();
    if (index === 2 && open) void loadProposals();
  }

  function renderProposals() {
    list.replaceChildren();
    ticks.clear();
    empty.hidden = proposals.length > 0;
    for (const p of proposals) {
      const row = doc.createElement("li");
      row.className = "social-proposal";
      row.dataset.id = p.id;
      const left = Date.parse(p.expiresAt) - now();
      const expired = !(left > 0);
      const actionable = (p.state === "pending" || p.state === "pending_confirmation") && !!p.confirmationId;
      const text = doc.createElement("div");
      const note = Object.assign(doc.createElement("p"), { className: "rail-note", textContent: expired ? strings.proposalExpired : strings.proposalExpires(clock(left)) });
      text.append(
        Object.assign(doc.createElement("p"), { className: "wallet-guide-title", textContent: strings.proposalLine(p.leaderHandle, p.side, p.symbol, String(p.amountUsd)) }),
        note,
      );
      const actions = doc.createElement("div");
      actions.className = "account-actions";
      const ok = Object.assign(doc.createElement("button"), { type: "button", className: "btn-ghost", textContent: strings.confirm });
      const no = Object.assign(doc.createElement("button"), { type: "button", className: "btn-ghost", textContent: strings.reject });
      ok.disabled = expired || !actionable || busy.has(p.id);
      no.disabled = busy.has(p.id);
      ok.dataset.action = "confirm";
      no.dataset.action = "reject";
      ok.addEventListener("click", () => void decide(p, "confirm"));
      no.addEventListener("click", () => void decide(p, "reject"));
      ticks.set(p.id, () => {
        const remaining = Date.parse(p.expiresAt) - now();
        if (!(remaining > 0)) { note.textContent = strings.proposalExpired; ok.disabled = true; return; }
        note.textContent = strings.proposalExpires(clock(remaining));
      });
      actions.append(ok, no);
      row.append(text, actions);
      list.append(row);
    }
  }

  async function decide(p: Proposal, action: "confirm" | "reject") {
    if (busy.has(p.id)) return;
    busy.add(p.id);
    renderProposals();
    setMsg("");
    try {
      const r = await gateway.decide(p, action);
      resolved.add(p.id);
      proposals = proposals.filter((x) => x.id !== p.id);
      if (open) setMsg(action === "reject" ? strings.proposalRejected : r.status === "executed" ? strings.proposalDone : strings.proposalFailed);
    } catch (e: any) {
      if (open) setMsg(e?.code === "NOT_PAPER" ? strings.proposalNotPaper : errorText(e));
      if (e?.status === 404 || e?.status === 409) { resolved.add(p.id); proposals = proposals.filter((x) => x.id !== p.id); }
    } finally {
      busy.delete(p.id);
      if (open) { renderProposals(); (list.querySelector("button:not([disabled])") as HTMLElement | null ?? closeBtn).focus({ preventScroll: true }); }
    }
  }

  async function loadProposals() {
    const mine = ++seq;
    state.textContent = strings.loading;
    try {
      const items = await gateway.proposals();
      if (!open || mine !== seq) return;
      proposals = items.filter((x) => !resolved.has(x.id));
      state.textContent = "";
      renderProposals();
    } catch (e: any) {
      if (!open || mine !== seq) return;
      state.textContent = "";
      setMsg(e?.status === 401 || e?.code === "UNAUTHORIZED" ? strings.expired : e?.status === 404 ? strings.unavailable : strings.loadError);
      proposals = [];
      renderProposals();
      empty.hidden = true;
    }
  }

  function showProfile(p: Profile) {
    profile = p;
    card.hidden = false;
    folio.replaceChildren();
    cardLine.textContent = strings.profileLine(p.displayName, p.handle, p.visibility);
    cardMeta.textContent = `${strings.relationship(p.relationship)} · ${strings.counts(p.friendsCount, p.followersCount)}`;
    followBtn.disabled = p.visibility !== "public";
  }

  function renderPortfolio(view: PortfolioView) {
    folio.replaceChildren();
    const hidden = view.hideAmounts !== false || profile?.hideAmounts !== false;
    if (hidden) folio.append(Object.assign(doc.createElement("p"), { className: "rail-note", textContent: strings.portfolioHidden }));
    if (!hidden && view.totalUsd !== null) folio.append(Object.assign(doc.createElement("p"), { className: "rail-note", textContent: strings.portfolioTotal(String(view.totalUsd)) }));
    if (view.totalPct !== null) folio.append(Object.assign(doc.createElement("p"), { className: "rail-note", textContent: strings.portfolioPct(String(view.totalPct)) }));
    if (!view.positions.length) { folio.append(Object.assign(doc.createElement("p"), { className: "rail-note", textContent: strings.noPositions })); return; }
    for (const pos of view.positions) {
      const line = doc.createElement("div");
      line.className = "drow";
      const value = hidden || pos.valueUsd === undefined ? `${pos.weightPct}%` : `${pos.weightPct}% · US$ ${pos.valueUsd}`;
      line.append(
        Object.assign(doc.createElement("span"), { className: "k", textContent: pos.symbol }),
        Object.assign(doc.createElement("span"), { className: "v num", textContent: value }),
      );
      folio.append(line);
    }
  }

  function renderRequests() {
    requestList.replaceChildren();
    requestsEmpty.hidden = requests.length > 0 || !!state.textContent;
    for (const r of requests) {
      const row = doc.createElement("li");
      row.className = "social-proposal";
      row.dataset.id = r.id;
      const line = Object.assign(doc.createElement("p"), { className: "wallet-guide-title", textContent: strings.requestLine(r.displayName, r.handle) });
      const actions = doc.createElement("div");
      actions.className = "account-actions";
      const yes = Object.assign(doc.createElement("button"), { type: "button", className: "btn-ghost", textContent: strings.accept });
      const no = Object.assign(doc.createElement("button"), { type: "button", className: "btn-ghost", textContent: strings.decline });
      yes.disabled = busy.has(r.id);
      no.disabled = busy.has(r.id);
      yes.dataset.action = "accept";
      no.dataset.action = "decline";
      yes.addEventListener("click", () => void decideRequest(r, "accept"));
      no.addEventListener("click", () => void decideRequest(r, "decline"));
      actions.append(yes, no);
      row.append(line, actions);
      requestList.append(row);
    }
  }

  async function decideRequest(r: FriendRequest, action: "accept" | "decline") {
    if (busy.has(r.id)) return;
    busy.add(r.id);
    renderRequests();
    try {
      await gateway.decideRequest(r.id, action);
      requests = requests.filter((x) => x.id !== r.id);
      if (open) setMsg(action === "accept" ? strings.requestAccepted : "");
    } catch (e: any) {
      if (open) setMsg(errorText(e));
      if (e?.status === 404 || e?.status === 409) requests = requests.filter((x) => x.id !== r.id);
    } finally {
      busy.delete(r.id);
      if (open) {
        renderRequests();
        const next = requestList.querySelector<HTMLElement>("button:not([disabled])") ?? closeBtn;
        next.focus({ preventScroll: true });
      }
    }
  }

  async function loadRequests() {
    const mine = ++rseq;
    try {
      const items = await gateway.requests();
      if (!open || mine !== rseq) return;
      requests = items;
    } catch (e: any) {
      if (!open || mine !== rseq) return;
      requests = [];
      setMsg(errorText(e));
    }
    renderRequests();
  }

  // Sin handle no hay a quién buscar ni quién te encuentre: la demo lo dice en
  // vez de dejar el formulario muerto.
  async function loadAccount() {
    if (!gateway.account) return;
    const me = await gateway.account().catch(() => null);
    if (!open || !me) return;
    if (!me.handle) {
      setMsg(strings.needHandleAccount);
      handleInput.disabled = true;
      handleInput.setAttribute("aria-disabled", "true");
    }
  }

  async function loadVisibility() {
    const mine = ++vseq;
    const v = await gateway.visibility().catch(() => null);
    if (!open || mine !== vseq || !v) return;
    visSelect.value = ["private", "friends", "public"].includes(v.portfolio) ? v.portfolio : visSelect.value;
    hideBox.checked = v.hideAmounts !== false;
  }

  const tickAll = () => {
    if (active === 2) ticks.forEach((fn) => fn());
  };

  const siblings = () => [...root.children].filter((el) => el !== panel && !el.classList.contains("hidden"));

  function show() {
    if (open) return;
    open = true;
    lastFocus = doc.activeElement as HTMLElement | null;
    panel.classList.remove("hidden");
    badge.textContent = strings.paperBadge;
    copyNotice.textContent = strings.limitNotice;
    trigger.setAttribute("aria-expanded", "true");
    page?.setAttribute("inert", "");
    inerted = siblings();
    inerted.forEach((el) => el.setAttribute("inert", ""));
    doc.addEventListener("keydown", onKey);
    timer = setInterval(tickAll, 1000);
    select(0);
    void loadVisibility();
    void loadAccount();
    closeBtn.focus({ preventScroll: true });
  }

  function close() {
    if (!open) return;
    open = false;
    seq++;
    pseq++;
    resolved.clear();
    ticks.clear();
    if (timer) { clearInterval(timer); timer = null; }
    doc.removeEventListener("keydown", onKey);
    panel.classList.add("hidden");
    trigger.setAttribute("aria-expanded", "false");
    page?.removeAttribute("inert");
    inerted.forEach((el) => el.removeAttribute("inert"));
    inerted = [];
    profile = null;
    card.hidden = true;
    folio.replaceChildren();
    list.replaceChildren();
    proposals = [];
    requests = [];
    rseq++;
    requestList.replaceChildren();
    handleInput.value = "";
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

  const run = async (button: HTMLButtonElement, work: () => Promise<void>, map: (e: any) => string = (e) => errorText(e)) => {
    if (button.disabled) return;
    button.disabled = true;
    setMsg("");
    try { await work(); }
    catch (e: any) { setMsg(map(e)); }
    finally { button.disabled = false; }
  };

  visForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const submit = visForm.querySelector<HTMLButtonElement>("button[type=submit]")!;
    void run(submit, async () => {
      const r = await gateway.setVisibility({ portfolio: visSelect.value as Visibility, hideAmounts: hideBox.checked });
      visSelect.value = ["private", "friends", "public"].includes(r.portfolio) ? r.portfolio : "private";
      hideBox.checked = r.hideAmounts !== false;
      setMsg(strings.visibilitySaved);
    });
  });

  lookupForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const submit = lookupForm.querySelector<HTMLButtonElement>("button[type=submit]")!;
    const handle = handleInput.value.trim().replace(/^@/, "").toLowerCase();
    if (!HANDLE.test(handle)) { setMsg(strings.invalidHandle); return; }
    card.hidden = true;
    profile = null;
    const mine = ++pseq;
    void run(submit, async () => {
      const found = await gateway.lookup(handle);
      if (!open || mine !== pseq) return;
      showProfile(found);
    });
  });

  friendBtn.addEventListener("click", () => void run(friendBtn, async () => { if (profile) { await gateway.friendRequest(profile.handle); setMsg(strings.friendSent); } }));
  followBtn.addEventListener("click", () => void run(followBtn, async () => { if (profile) { await gateway.follow(profile.handle, true); setMsg(strings.followed); } }));
  unfollowBtn.addEventListener("click", () => void run(unfollowBtn, async () => { if (profile) { await gateway.follow(profile.handle, false); setMsg(strings.unfollowed); } }));
  portfolioBtn.addEventListener("click", () => void run(portfolioBtn, async () => {
    if (!profile) return;
    const mine = pseq;
    const handle = profile.handle;
    const view = await gateway.portfolio(handle);
    if (!open || mine !== pseq || profile?.handle !== handle) return;
    renderPortfolio(view);
  }));
  copyBtn.addEventListener("click", () => void run(copyBtn, async () => {
    if (!profile) return;
    const raw = capInput.value.trim().replace(",", ".");
    const cap = Number(raw);
    if (!/^\d+(\.\d{1,2})?$/.test(raw) || !(cap > 0)) { setMsg(strings.invalidCap); return; }
    await gateway.copy(profile.handle, cap);
    setMsg(strings.copyStarted);
  }));
  stopBtn.addEventListener("click", () => void run(stopBtn, async () => { if (profile) { await gateway.copy(profile.handle, null); setMsg(strings.copyStopped); } }));
  refreshBtn.addEventListener("click", () => void loadProposals());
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

  return { show, close, showTrigger: () => trigger.classList.remove("hidden") };
}
