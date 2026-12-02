// Cuenta (AGEN-31): la sesión que ya devuelve /me, más las secciones de C0
// cuando el backend las sirve. Cada bloque se dibuja sólo si su request
// responde; con el contrato viejo (404) el panel queda exactamente como antes.
export type AccountData = { email: string; demo: boolean; expiresAt: string | null; accountV2?: boolean; emailVerified?: boolean; handle?: string | null };
export type AccountLimits = {
  dailyUsd: number; perOrderUsd: number; usedTodayUsd: number; remainingTodayUsd: number;
  provisional: boolean; notice: string; window?: { resetsAt?: string };
};
export type AccountSessionRow = { id: string; createdAt: string; userAgent?: string; ip?: string; current?: boolean };

export type AccountGateway = {
  load: () => Promise<AccountData>;
  limits?: () => Promise<AccountLimits | null>;
  sessions?: () => Promise<AccountSessionRow[] | null>;
  revokeSession?: (id: string) => Promise<void>;
  saveHandle?: (handle: string) => Promise<void>;
  resendVerification?: () => Promise<void>;
  exportData?: () => Promise<void>;
  deleteAccount?: (password: string) => Promise<void>;
};

export type AccountStrings = {
  loading: string;
  error: string;
  expired: string;
  retry: string;
  sessionDemo: (hours: number) => string;
  sessionLive: string;
  handleSave: string;
  handleSaved: string;
  verified: string;
  unverified: string;
  resend: string;
  resent: string;
  sessionCurrent: string;
  sessionRevoke: string;
  sessionRevoked: string;
  noSessions: string;
  limitsUsed: (used: string, daily: string) => string;
  limitsPerOrder: (amount: string) => string;
  limitsResets: (when: string) => string;
  limitNotice: string;
  deleteWord: string;
  actionFailed: string;
  needHandleAccount: string;
};

export function mountAccountPanel(
  root: HTMLElement,
  strings: AccountStrings,
  gateway: AccountGateway,
  onLogout: () => void,
  money: (usd: number) => string,
) {
  const find = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
  const doc = root.ownerDocument;
  const trigger = find<HTMLButtonElement>("accountBtn");
  const panel = find("accountPanel");
  const email = find("accountEmail");
  const kind = find("accountSessionKind");
  const body = find("accountBody");
  const verified = find("accountVerified");
  const verifiedRow = find("accountVerifiedRow");
  const handleRow = find("accountHandleRow");
  const demoNote = find("accountDemoNote");
  const handle = find<HTMLInputElement>("accountHandle");
  const handleSave = find<HTMLButtonElement>("accountHandleSave");
  const resend = find<HTMLButtonElement>("accountResend");
  const sessionsSec = find("accountSessions");
  const sessionList = find("accountSessionList");
  const limitsSec = find("accountLimits");
  const limitsBody = find("accountLimitsBody");
  const limitsNotice = find("accountLimitNotice");
  const dataSec = find("accountData");
  const exportBtn = find<HTMLButtonElement>("accountExport");
  const deleteBtn = find<HTMLButtonElement>("accountDelete");
  const deleteInput = find<HTMLInputElement>("accountDeleteWord");
  const deletePassword = find<HTMLInputElement>("accountDeletePassword");
  const deleteForm = find("accountDeleteForm");
  const state = find("accountState");
  const msg = find("accountMsg");
  const retry = find<HTMLButtonElement>("accountRetry");
  const closeBtn = find<HTMLButtonElement>("accountClose");
  const logoutBtn = find<HTMLButtonElement>("accountLogout");
  const page = root.querySelector<HTMLElement>(".main");
  let open = false;
  let seq = 0;
  let lastFocus: HTMLElement | null = null;
  let verifiedNow: boolean | undefined;
  let deleting = false;

  const shown = (el: Element) => !el.classList.contains("hidden") && !el.closest("[hidden]");
  const focusables = () => [...panel.querySelectorAll<HTMLElement>("button, input")].filter((el) => shown(el) && !el.hasAttribute("disabled"));
  const hoursLeft = (iso: string | null) => {
    const ms = iso ? new Date(iso).getTime() - Date.now() : NaN;
    return Number.isFinite(ms) ? Math.max(1, Math.ceil(ms / 3600000)) : 1;
  };
  const setFailed = (text: string) => { msg.textContent = text; };
  const hide = (el: HTMLElement, hidden: boolean) => { el.hidden = hidden; };

  function reset() {
    body.hidden = true;
    hide(sessionsSec, true);
    hide(limitsSec, true);
    hide(dataSec, true);
    hide(handleRow, true);
    demoNote.hidden = true;
    hide(exportBtn, !gateway.exportData);
    hide(deleteForm, !gateway.deleteAccount);
    hide(verifiedRow, true);
    resend.classList.add("hidden");
    resend.disabled = false;
    resend.textContent = strings.resend;
    handleSave.disabled = false;
    exportBtn.disabled = false;
    deleteBtn.disabled = true;
    deleteInput.value = "";
    deletePassword.value = "";
    retry.classList.add("hidden");
    msg.textContent = "";
    state.textContent = strings.loading;
  }

  async function renderLimits(mine: number) {
    if (!gateway.limits) return;
    try {
      const limits = await gateway.limits();
      if (!open || mine !== seq || !limits) return;
      limitsBody.replaceChildren(doc.createTextNode(strings.limitsUsed(money(limits.usedTodayUsd), money(limits.dailyUsd))));
      limitsBody.append(Object.assign(doc.createElement("span"), {
        className: "mut",
        textContent: ` · ${strings.limitsPerOrder(money(limits.perOrderUsd))}`,
      }));
      if (limits.window?.resetsAt) {
        limitsBody.append(Object.assign(doc.createElement("span"), {
          className: "mut",
          textContent: ` · ${strings.limitsResets(new Date(limits.window.resetsAt).toISOString().slice(11, 16) + " UTC")}`,
        }));
      }
      limitsNotice.textContent = limits.notice || strings.limitNotice;
      hide(limitsSec, false);
    } catch {
      if (open && mine === seq) hide(limitsSec, true);
    }
  }

  async function renderSessions(mine: number) {
    if (!gateway.sessions) return;
    try {
      const rows = await gateway.sessions();
      if (!open || mine !== seq || !rows) return;
      sessionList.replaceChildren();
      if (!rows.length) {
        sessionList.append(Object.assign(doc.createElement("p"), { className: "rail-note", textContent: strings.noSessions }));
      }
      for (const row of rows) {
        const item = doc.createElement("div");
        item.className = "account-session";
        item.append(Object.assign(doc.createElement("span"), {
          className: "mut",
          textContent: [row.userAgent, row.ip, row.current ? strings.sessionCurrent : ""].filter(Boolean).join(" · "),
        }));
        if (!row.current && gateway.revokeSession) {
          const revoke = doc.createElement("button");
          revoke.type = "button";
          revoke.className = "linklike";
          revoke.textContent = strings.sessionRevoke;
          revoke.addEventListener("click", async () => {
            revoke.disabled = true;
            try {
              await gateway.revokeSession!(row.id);
              item.replaceChildren(Object.assign(doc.createElement("span"), { className: "mut", textContent: strings.sessionRevoked }));
            } catch {
              revoke.disabled = false;
              setFailed(strings.actionFailed);
            }
          });
          item.append(revoke);
        }
        sessionList.append(item);
      }
      hide(sessionsSec, false);
    } catch {
      if (open && mine === seq) hide(sessionsSec, true);
    }
  }

  async function refresh() {
    const mine = ++seq;
    reset();
    panel.setAttribute("aria-busy", "true");
    try {
      const data = await gateway.load();
      if (!open || mine !== seq) return;
      verifiedNow = data.emailVerified;
      email.textContent = data.email;
      kind.textContent = data.demo ? strings.sessionDemo(hoursLeft(data.expiresAt)) : strings.sessionLive;
      body.hidden = false;
      state.textContent = "";
      closeBtn.focus({ preventScroll: true });
      if (data.accountV2 !== true || data.demo) {
        if (data.demo) {
          demoNote.textContent = strings.needHandleAccount;
          demoNote.hidden = false;
        }
        return;
      }
      verifiedRow.hidden = typeof data.emailVerified !== "boolean";
      verified.textContent = data.emailVerified === false ? strings.unverified : strings.verified;
      verified.classList.toggle("warn", data.emailVerified === false);
      if (data.emailVerified === false && gateway.resendVerification) resend.classList.remove("hidden");
      if (gateway.saveHandle) {
        hide(handleRow, false);
        handle.value = data.handle ?? "";
      }
      if (gateway.exportData || gateway.deleteAccount) hide(dataSec, false);
      await Promise.all([renderLimits(mine), renderSessions(mine)]);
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
    deletePassword.value = "";
    deleteInput.value = "";
    panel.removeAttribute("aria-busy");
    trigger.setAttribute("aria-expanded", "false");
    page?.removeAttribute("inert");
    body.hidden = true;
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

  // Listeners atados una sola vez: refrescar no debe multiplicar envíos.
  handleSave.addEventListener("click", async () => {
    const wanted = handle.value.trim();
    if (!wanted || !gateway.saveHandle) return;
    handleSave.disabled = true;
    try { await gateway.saveHandle(wanted); msg.textContent = strings.handleSaved; }
    catch (e: any) { setFailed(e?.message || strings.actionFailed); }
    finally { handleSave.disabled = false; }
  });
  resend.addEventListener("click", async () => {
    if (!gateway.resendVerification || verifiedNow !== false) return;
    resend.disabled = true;
    try { await gateway.resendVerification(); resend.textContent = strings.resent; }
    catch { resend.disabled = false; setFailed(strings.actionFailed); }
  });
  exportBtn.addEventListener("click", async () => {
    if (!gateway.exportData) return;
    exportBtn.disabled = true;
    try { await gateway.exportData(); } catch { setFailed(strings.actionFailed); } finally { exportBtn.disabled = false; }
  });
  function updateDeleteButton() {
    deleteBtn.disabled = deleting || !deletePassword.value || deleteInput.value.trim() !== strings.deleteWord;
  }
  deleteInput.addEventListener("input", updateDeleteButton);
  deletePassword.addEventListener("input", updateDeleteButton);
  deleteBtn.addEventListener("click", async () => {
    if (!gateway.deleteAccount || deleteBtn.disabled || dataSec.hidden || deleteForm.hidden) return;
    deleting = true;
    updateDeleteButton();
    try { await gateway.deleteAccount(deletePassword.value); onLogout(); }
    catch { setFailed(strings.actionFailed); }
    finally { deleting = false; deletePassword.value = ""; updateDeleteButton(); }
  });
  trigger.addEventListener("click", show);
  closeBtn.addEventListener("click", close);
  retry.addEventListener("click", () => { void refresh(); });
  logoutBtn.addEventListener("click", () => onLogout());
  trigger.setAttribute("aria-expanded", "false");

  return { show, close, showTrigger: () => trigger.classList.remove("hidden") };
}
