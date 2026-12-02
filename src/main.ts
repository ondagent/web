import { S, LANG, IS_EN, LOCALE, setLang, orderText, localizeServerReply, localizeServerMessage } from "./i18n";
import { mountWalletPanel } from "./wallet-panel";
import { mountPrivyIfEnabled } from "./privy";
import { DES, DEN } from "./demo-i18n";
import { createTour, tourSeen } from "./tour";
import { mountAgentPanel } from "./agent-panel";
import { mountChatWorkspace } from "./chat-workspace";
import { mountPlanPage, mountPlanUnavailable, planCheckText, planErrorText, planTriggerLabel } from "./paper-plan";
import { mountAccountPanel } from "./account-panel";
import { mountWalletPanel as mountMiWallet } from "./mi-wallet";
import { fromAtomic, mountSendPanel } from "./enviar";
import { mountSwapPanel, referencePriceOf } from "./swap";
import { mountSocialPanel } from "./social";
import { isSimulatedReadBlocked } from "./simulated";
import { SigningError, loadWeb3Codec, signAndSubmit } from "./signed-execution";
const D = IS_EN ? DEN : DES;
const API = import.meta.env.VITE_API_URL ?? "";
document.documentElement.lang = IS_EN ? "en" : "es";
if (IS_EN) document.title = "Onda — Your investing agent";
document.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => { const k = el.dataset.i18n as keyof typeof S; if (typeof S[k] === "string") el.textContent = S[k] as string; });
document.querySelectorAll<HTMLElement>("[data-i18n-ph]").forEach((el) => { const k = el.dataset.i18nPh as keyof typeof S; if (typeof S[k] === "string") (el as HTMLInputElement).placeholder = S[k] as string; });
document.querySelectorAll<HTMLElement>("[data-i18n-aria]").forEach((el) => { const k = el.dataset.i18nAria as keyof typeof S; if (typeof S[k] === "string") el.setAttribute("aria-label", S[k] as string); });
{ const lb = document.getElementById("langBtn"); if (lb) { lb.textContent = IS_EN ? "ES" : "EN"; lb.addEventListener("click", () => setLang(IS_EN ? "es" : "en")); } }
const $ = (id: string) => document.getElementById(id)!;
const on = (id: string, ev: string, fn: (e: Event) => void) => $(id).addEventListener(ev, fn);
const chatWorkspace = mountChatWorkspace($("appShell"), S, sendChat);
const { addMsg, addTyping } = chatWorkspace;
const connectedWallet = mountWalletPanel(API);
const privyWallet = mountPrivyIfEnabled($("connectedWallet"));
let csrf = "";
let paperPlanVersion: unknown;
let portfolio: any = null;
let pricesTimer: any = null;
let countdown: any = null;
let currentCard: any = null;
let currentCardText = "";
let liveSource: EventSource | null = null;
let liveRetry = 0;
let liveTimer: any = null;
let liveClosed = false;
const prevPrices: Record<string, number> = {};
const sparkPoints: number[] = [];

// Cuenta: la sesión actual y, cuando el backend sirve el contrato C0,
// verificación, handle, sesiones, límite provisional y datos.
const account = mountAccountPanel($("appShell") as HTMLElement, {
  loading: S.loading,
  error: S.accountLoadError,
  expired: S.accountExpired,
  retry: S.accountRetry,
  sessionDemo: S.accountSessionDemo,
  sessionLive: S.accountSessionLive,
  handleSave: S.accountHandleSave,
  handleSaved: S.accountHandleSaved,
  verified: S.accountVerified,
  unverified: S.accountUnverified,
  resend: S.accountResend,
  resent: S.accountResent,
  sessionCurrent: S.accountSessionCurrent,
  sessionRevoke: S.accountSessionRevoke,
  needHandleAccount: S.needHandleAccount,
  sessionRevoked: S.accountSessionRevoked,
  noSessions: S.accountNoSessions,
  limitsUsed: S.accountLimitsUsed,
  limitsPerOrder: S.accountLimitsPerOrder,
  limitsResets: S.accountLimitsResets,
  limitNotice: S.accountLimitNotice,
  deleteWord: S.accountDeleteWord,
  actionFailed: S.accountActionFailed,
}, {
  load: async () => {
    const j = await api("GET", "/api/v1/me");
    csrf = j.csrfToken;
    const info = j.demo ? null : await api("GET", "/api/v1/server-info").catch(() => null);
    return {
      email: String(j.email ?? ""),
      demo: !!j.demo,
      expiresAt: j.demo?.expiresAt ?? null,
      accountV2: info?.flags?.accountV2 === true,
      emailVerified: typeof j.emailVerified === "boolean" ? j.emailVerified : undefined,
      handle: j.handle ?? null,
    };
  },
  limits: () => api("GET", "/api/v1/me/limits"),
  sessions: async () => (await api("GET", "/api/v1/settings/sessions")).items ?? [],
  revokeSession: async (id) => { await api("DELETE", `/api/v1/settings/sessions/${encodeURIComponent(id)}`); },
  saveHandle: async (handle) => { await api("PATCH", "/api/v1/me", { handle }); },
  resendVerification: async () => { await api("POST", "/api/v1/auth/resend-verification"); },
  exportData: async () => {
    const data = await api("GET", "/api/v1/me/export");
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url; link.download = "onda-cuenta.json"; link.click();
    URL.revokeObjectURL(url);
  },
  deleteAccount: async (password) => { await api("DELETE", "/api/v1/me", { password, confirm: "BORRAR" }); },
}, () => $("logout").click(), (usd) => usd.toLocaleString(LOCALE, { style: "currency", currency: "USD" }));

// Mi Wallet y Recibir: contra C0. Si el backend todavía no sirve las rutas
// `unstable` de vinculación o saldos, el panel se degrada a estado vacío y
// nunca inventa una dirección.
const miWallet = mountMiWallet($("appShell") as HTMLElement, {
  loading: S.loading,
  error: S.walletLoadError,
  expired: S.accountExpired,
  bind: S.walletBind,
  binding: S.walletBinding,
  bindUnavailable: S.walletBindUnavailable,
  copy: S.walletCopy,
  copied: S.walletCopied,
  noBalances: S.walletNoBalances,
  balancesSimulated: S.walletSimulatedBalances,
  noGas: S.walletNoGas,
  actionFailed: S.walletActionFailed,
  networkLabel: S.walletNetwork,
  needDevnetWallet: S.needDevnetWallet,
}, {
  load: async () => {
    // Un 404 es "ruta todavía no implementada" y degrada; cualquier otro error
    // se muestra, y un 401 sigue siendo sesión vencida.
    const required = async (path: string, fallback: any) => {
      try { return await api("GET", path); }
      catch (e: any) { if (e?.status === 404) return fallback; throw e; }
    };
    // Una lectura de la cadena en modo simulado vuelve sin datos: se cuenta como
    // aviso del modo, no como falla. La identificación vive en src/simulated.ts.
    const soft = async (path: string) => {
      try { return { data: await api("GET", path), simulated: false }; }
      catch (e: any) {
        if (e?.status === 401 || e?.code === "UNAUTHORIZED") throw e;
        return { data: null, simulated: isSimulatedReadBlocked(e) };
      }
    };
    const info = await required("/api/v1/server-info", null);
    const network: string | null = info?.network ?? null;
    const wallets = await required("/api/v1/wallets", { items: [] });
    const items: any[] = wallets.items ?? [];
    const wallet = items.find((w) => w.custody === "non-custodial") ?? items.find((w) => w.provider);
    if (!wallet) return { wallet: null, network, balances: null, balancesSimulated: false, receive: null };
    const id = encodeURIComponent(wallet.id);
    const [balancesRead, receiveRead] = await Promise.all([
      soft(`/api/v1/wallets/${id}/balances`),
      soft(`/api/v1/wallets/${id}/receive`),
    ]);
    return {
      wallet: {
        id: wallet.id,
        address: wallet.walletAddress ?? wallet.address,
        network: wallet.network ?? network,
        provider: wallet.provider,
        custody: wallet.custody,
      },
      network,
      balances: balancesRead.data?.balances ?? null,
      balancesSimulated: balancesRead.simulated,
      receive: receiveRead.data,
    };
  },
  bind: async () => {
    const bridge = (window as any).ondaWalletBridge;
    if (!bridge?.address) throw Object.assign(new Error(S.walletBindUnavailable), { code: "BRIDGE_UNAVAILABLE" });
    const challenge = await api("POST", "/api/v1/wallets/connected/challenge", { address: bridge.address, network: "devnet" });
    if (!challenge?.message) throw new Error(S.walletActionFailed);
    const signature = await bridge.signChallenge(challenge.message);
    const bound = await api("POST", "/api/v1/wallets/connected", { address: bridge.address, network: "devnet", signature, nonce: challenge.nonce });
    return {
      id: bound.id,
      address: bound.walletAddress ?? bound.address,
      network: bound.network ?? "devnet",
      provider: bound.provider,
      custody: bound.custody,
    };
  },
  unbind: async (id) => { await api("DELETE", `/api/v1/wallets/${encodeURIComponent(id)}`); },
});

// Enviar: POST /transfers arma la confirmación y el gate la presenta, confirma y
// recibe la firma. Onda nunca firma ni reenvía: un estado incierto se muestra
// tal cual y el reconciliador del backend lo resuelve.
let sendWallet: { id: string; address: string | null } | null = null;
const sendPanel = mountSendPanel($("appShell") as HTMLElement, {
  loading: S.loading,
  loadError: S.sendLoadError,
  expired: S.accountExpired,
  unavailable: S.sendUnavailable,
  actionFailed: S.walletActionFailed,
  invalidAddress: S.sendInvalidAddress,
  invalidAmount: S.sendInvalidAmount,
  limitNotice: S.accountLimitNotice,
  needDevnetWallet: S.needDevnetWallet,
  limitExceeded: S.sendLimitExceeded,
  errors: {
    MINT_NOT_ALLOWED: S.sendErrMint,
    DESTINATION_NOT_ALLOWED: S.sendErrDestination,
    DESTINATION_COOLING_DOWN: S.sendErrCooling,
    PRICE_UNAVAILABLE: S.sendErrPrice,
    INSUFFICIENT_SOL_FOR_GAS: S.sendNoGas,
    SIGNED_TRANSACTION_MISMATCH: S.sendErrMismatch,
    WALLET_MISMATCH: S.sendErrMismatch,
    QUOTE_EXPIRED: S.sendPreviewExpired,
    PREVIEW_EXPIRED: S.sendPreviewExpired,
    LIMIT_EXCEEDED: S.sendErrLimit,
  },
  networkLabel: S.walletNetwork,
  newAddress: S.sendNewAddress,
  knownAddress: S.sendKnownAddress,
  cooldown: S.sendCooldown,
  expiresIn: S.sendExpiresIn,
  previewExpired: S.sendPreviewExpired,
  amountLabel: S.sendAmount,
  feeLabel: S.sendFee,
  totalLabel: S.sendTotal,
  afterLabel: S.sendAfter,
  insufficient: S.sendInsufficient,
  noGas: S.sendNoGas,
  signing: S.sendSigning,
  uncertain: S.sendUncertain,
  done: S.sendDone,
  explorer: S.sendExplorer,
  balanceLabel: S.sendBalance,
}, {
  load: async () => {
    const optional = async (path: string) => {
      try { return await api("GET", path); }
      catch (e: any) { if (e?.status === 404) return null; throw e; }
    };
    const info = await optional("/api/v1/server-info");
    const wallets = await optional("/api/v1/wallets");
    const items: any[] = wallets?.items ?? [];
    const wallet = items.find((w) => w.custody === "non-custodial") ?? items.find((w) => w.provider);
    sendWallet = null;
    if (!wallet) return { address: null, network: info?.network ?? null, balances: null };
    const balances = await api("GET", `/api/v1/wallets/${encodeURIComponent(wallet.id)}/balances`)
      .then((r) => r.balances ?? null)
      .catch((e: any) => { if (e?.status === 401 || e?.code === "UNAUTHORIZED") throw e; return null; });
    const address: string | null = wallet.walletAddress ?? wallet.address ?? null;
    sendWallet = { id: wallet.id, address };
    return { address, network: wallet.network ?? info?.network ?? null, balances };
  },
  prepare: async (input) => {
    if (!sendWallet) throw Object.assign(new Error("no wallet"), { status: 404 });
    return api("POST", "/api/v1/transfers", { walletId: sendWallet.id, mint: input.mint, amountAtomic: input.amountAtomic, to: input.to, transferId: input.transferId, memo: null, addressBookId: null });
  },
  confirm: async (id) => {
    const reject = () => api("POST", `/api/v1/confirmations/${id}/reject`).catch(() => {});
    const bridge = (window as any).ondaWalletBridge;
    if (!bridge?.signTransaction || !sendWallet?.address || bridge.address !== sendWallet.address) {
      await reject();
      throw Object.assign(new Error("signing unavailable"), { code: "WALLET_MISMATCH" });
    }
    let signedTransaction: string;
    try {
      await api("POST", `/api/v1/confirmations/${id}/present`);
      const r = await api("POST", `/api/v1/confirmations/${id}/confirm`);
      const signing = r.signing;
      if (!signing?.transactionB64) throw Object.assign(new Error("no transaction"), { code: "PREVIEW_EXPIRED" });
      if (signing.walletAddress !== bridge.address) throw Object.assign(new Error("wallet mismatch"), { code: "WALLET_MISMATCH" });
      if (signing.expiresAt && Date.parse(signing.expiresAt) <= Date.now()) throw Object.assign(new Error("expired"), { code: "QUOTE_EXPIRED" });
      signedTransaction = await bridge.signTransaction(signing.transactionB64);
    } catch (e: any) {
      await reject();
      throw e?.status === 404 ? Object.assign(e, { code: "PREVIEW_EXPIRED" }) : e;
    }
    // Desde acá la firma ya existe: cualquier fallo es estado incierto y no se reenvía.
    try { return await api("POST", `/api/v1/confirmations/${id}/submit`, { signedTransaction }); }
    catch (e: any) {
      const nothingSent = ["SIGNED_TRANSACTION_MISMATCH", "SIGNED_TRANSACTION_INVALID", "SIGNED_TRANSACTION_UNSIGNED"].includes(e?.code);
      throw nothingSent ? e : Object.assign(e, { uncertain: true });
    }
  },
  cancel: async (id) => { await api("POST", `/api/v1/confirmations/${id}/reject`); },
});
// Swap (paper): el backend no tiene una ruta que cree un swap directo, así que la
// propuesta se pide con un mensaje fijo al agente y se decide por el gate. Sólo se
// confirma una propuesta paper; una real se rechaza y nunca se firma desde acá.
const swapPanel = mountSwapPanel($("appShell") as HTMLElement, {
  loading: S.loading,
  loadError: S.walletLoadError,
  expired: S.accountExpired,
  empty: S.swapEmpty,
  actionFailed: S.walletActionFailed,
  invalidAmount: S.swapInvalidAmount,
  outOfRange: S.swapOutOfRange,
  paperBadge: S.swapPaperBadge,
  limitNotice: S.accountLimitNotice,
  limitExceeded: S.sendLimitExceeded,
  errors: {
    PROVIDER_DOWN: S.swapProviderDown,
    MIN_OUT_NOT_MET: S.swapErrMinOut,
    LIMIT_EXCEEDED: S.swapErrLimit,
    CONFIRMATION_SUPERSEDED: S.swapErrSuperseded,
    QUOTE_EXPIRED: S.swapErrExpired,
    confirmation_expired: S.swapErrExpired,
    TX_POLICY_VIOLATION: S.swapErrPolicy,
    POLICY_UNAVAILABLE: S.swapErrPolicyUnavailable,
    PRICE_UNAVAILABLE: S.swapErrPrice,
    ASSET_NOT_IN_REGISTRY: S.swapErrAsset,
    NO_PROPOSAL: S.swapErrNoProposal,
    INSUFFICIENT_SOL_FOR_GAS: S.swapErrNoGas,
    NOT_PAPER: S.swapNotPaper,
    PROPOSAL_MISMATCH: S.swapErrMismatch,
    expired: S.swapErrExpired,
    superseded: S.swapErrSuperseded,
  },
  sideLabel: (side) => (side === "buy" ? S.swapSideBuy : S.swapSideSell),
  pay: S.swapPay,
  receive: S.swapReceive,
  guaranteedMin: S.swapGuaranteedMin,
  slippage: S.swapSlippage,
  priceImpact: S.swapPriceImpact,
  highImpact: S.swapHighImpact,
  referenceFixed: S.swapReferenceFixed,
  referenceUsed: S.swapReferenceUsed,
  cashAfter: S.swapCashAfter,
  policyOk: S.swapPolicyOk,
  policyMissing: S.swapPolicyMissing,
  providerDown: S.swapProviderDown,
  policyViolation: S.swapPolicyViolation,
  expiresIn: S.swapExpiresIn,
  previewExpired: S.swapPreviewExpired,
  notPaper: S.swapNotPaper,
  signing: S.swapSigning,
  executed: S.swapExecuted,
  processing: S.swapProcessing,
  failed: S.swapFailed,
  usd: (value) => fmtUsd(value),
}, {
  load: async () => {
    const catalog = await api("GET", "/api/v1/catalog").catch((e: any) => { if (e?.status === 404) return null; throw e; });
    const traded = catalog ? (catalog.items ?? []).filter((i: any) => i.tradable && i.symbol !== "USDC").map((i: any) => i.symbol) : Object.keys(NAMES);
    const pairs: any[] = catalog?.pairs ?? [];
    const range = pairs.length ? { minUsd: Math.min(...pairs.map((p) => p.minUsd)), maxUsd: Math.max(...pairs.map((p) => p.maxUsd)) } : null;
    return {
      assets: traded.map((symbol: string) => ({ symbol, name: NAMES[symbol] || symbol })),
      cashUsd: typeof portfolio?.paperUsdc === "number" ? portfolio.paperUsdc : null,
      range,
    };
  },
  prepare: async (input) => {
    const message = S.swapCompose(input.side, input.symbol, String(input.amountUsd));
    const body = paperPlanVersion === 1
      ? { message, requestId: Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("") }
      : { message };
    const r = await api("POST", "/api/v1/chat/message", body);
    const c = r.confirmation;
    if (!c?.id) throw Object.assign(new Error("no proposal"), { code: "NO_PROPOSAL" });
    const detail = await api("GET", `/api/v1/confirmations/${c.id}`).catch(() => null);
    const policy = detail?.policy;
    const numbers = [c.amountUsd, c.slippageBps, c.priceImpactPct].map(Number);
    if (!numbers.every(Number.isFinite) || !c.symbol) throw Object.assign(new Error("invalid proposal"), { code: "NO_PROPOSAL" });
    const mode = detail?.mode !== undefined && c.mode !== undefined && detail.mode !== c.mode ? "conflict" : String(detail?.mode ?? c.mode ?? "");
    const cash = c.planCheck?.cashAfterUsdc != null ? Number(c.planCheck.cashAfterUsdc)
      : typeof portfolio?.paperUsdc === "number" && c.side !== "sell" ? Math.max(0, portfolio.paperUsdc - Number(c.amountUsd)) : null;
    return {
      id: c.id,
      side: c.side === "sell" ? "sell" : "buy",
      symbol: c.symbol,
      amountUsd: Number(c.amountUsd),
      quotedOut: String(c.quotedOut ?? ""),
      quoteIn: c.quoteIn != null ? String(c.quoteIn) : null,
      minOut: String(c.minOut ?? ""),
      slippageBps: Number(c.slippageBps),
      priceImpactPct: Number(c.priceImpactPct),
      referencePrice: referencePriceOf(detail ?? c),
      mode,
      expiresAt: c.expiresAt ?? null,
      cashAfterUsd: cash,
      policy: policy ? {
        verdict: policy.verdict,
        reasons: policy.reasons ?? [],
        deltas: (policy.balanceDeltas ?? [])
          .filter((d: any) => /^-?\d+$/.test(String(d.deltaAtomic)) && (d.mint === "USDC" || d.mint === "SOL"))
          .map((d: any) => ({ symbol: d.mint, amount: `${BigInt(d.deltaAtomic) > 0n ? "+" : ""}${fromAtomic(BigInt(d.deltaAtomic), d.mint === "USDC" ? 6 : 9)} ${d.mint}` })),
      } : null,
    };
  },
  present: async (id) => api("POST", `/api/v1/confirmations/${id}/present`),
  confirm: async (id) => {
    const r = await api("POST", `/api/v1/confirmations/${id}/confirm`);
    if (r.status === "awaiting_signature") {
      await api("POST", `/api/v1/confirmations/${id}/reject`).catch(() => {});
      throw Object.assign(new Error("not paper"), { code: "NOT_PAPER" });
    }
    let last = r;
    try {
      for (let i = 0; i < 8 && (last.status === "confirmed" || last.status === "executing"); i++) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        last = await api("GET", `/api/v1/confirmations/${id}`);
      }
    } catch {
      return { status: "executing" };
    }
    return { status: last.status, errorCode: last.errorCode ?? last.error_code ?? last.error?.code, message: last.message };
  },
  cancel: async (id) => { await api("POST", `/api/v1/confirmations/${id}/reject`); },
});
// Social (paper). El contrato no expone listas de amigos, solicitudes recibidas ni
// la visibilidad actual: el panel sólo usa lo que existe y no inventa esos datos.
const socialPanel = mountSocialPanel($("appShell") as HTMLElement, {
  loading: S.loading,
  loadError: S.walletLoadError,
  expired: S.accountExpired,
  actionFailed: S.walletActionFailed,
  notFound: S.socialNotFound,
  unavailable: S.socialUnavailable,
  paperBadge: S.socialPaperBadge,
  limitNotice: S.accountLimitNotice,
  needHandleAccount: S.needHandleAccount,
  errors: {
    PROFILE_NOT_FOUND: S.socialNotFound,
    FOLLOW_REQUIRES_PUBLIC: S.socialErrFollowPublic,
    COPY_CAP_EXCEEDED: S.socialErrCap,
    COPY_NOT_ACTIVE: S.socialErrCopyNotActive,
    RATE_LIMITED: S.socialErrRate,
    LIMIT_EXCEEDED: S.socialErrLimit,
    CONFIRMATION_SUPERSEDED: S.socialErrSuperseded,
    QUOTE_EXPIRED: S.socialErrExpired,
    confirmation_expired: S.socialErrExpired,
  },
  visibilitySaved: S.socialVisSaved,
  relationship: S.socialRelationship,
  counts: S.socialCounts,
  profileLine: S.socialProfileLine,
  portfolioHidden: S.socialPortfolioHidden,
  portfolioTotal: S.socialPortfolioTotal,
  portfolioPct: S.socialPortfolioPct,
  noPositions: S.socialNoPositions,
  friendSent: S.socialFriendSent,
  followed: S.socialFollowed,
  unfollowed: S.socialUnfollowed,
  copyStarted: S.socialCopyStarted,
  copyStopped: S.socialCopyStopped,
  invalidHandle: S.socialInvalidHandle,
  invalidCap: S.socialInvalidCap,
  requestLine: S.socialRequestLine,
  requestsEmpty: S.socialRequestsEmpty,
  accept: S.socialAccept,
  decline: S.socialDecline,
  requestAccepted: S.socialRequestAccepted,
  proposalLine: S.socialProposalLine,
  proposalExpires: S.socialProposalExpires,
  proposalExpired: S.socialProposalExpired,
  proposalsEmpty: S.socialProposalsEmpty,
  proposalDone: S.socialProposalDone,
  proposalRejected: S.socialProposalRejected,
  proposalNotPaper: S.socialProposalNotPaper,
  proposalFailed: S.socialProposalFailed,
  confirm: S.socialConfirm,
  reject: S.socialReject,
}, {
  account: async () => {
    const j = await api("GET", "/api/v1/me");
    return { handle: j.handle ?? null, demo: !!j.demo };
  },
  setVisibility: async (input) => {
    const r = await api("PATCH", "/api/v1/me/visibility", input);
    return { portfolio: r.portfolio, hideAmounts: r.hideAmounts !== false };
  },
  lookup: async (handle) => {
    const r = await api("GET", `/api/v1/users/${encodeURIComponent(handle)}`);
    return {
      handle: String(r.handle ?? handle),
      displayName: String(r.displayName ?? r.handle ?? handle),
      visibility: String(r.visibility ?? "private"),
      relationship: String(r.relationship ?? "none"),
      hideAmounts: r.hideAmounts !== false,
      friendsCount: Number(r.friendsCount ?? 0),
      followersCount: Number(r.followersCount ?? 0),
    };
  },
  portfolio: async (handle) => {
    const r = await api("GET", `/api/v1/users/${encodeURIComponent(handle)}/portfolio`);
    const hide = r.hideAmounts !== false;
    const summary = r.summary ?? {};
    return {
      visibility: String(r.visibility ?? ""),
      hideAmounts: hide,
      totalUsd: hide || typeof summary.totalUsd !== "number" ? null : summary.totalUsd,
      totalPct: typeof summary.totalPct === "number" ? summary.totalPct : null,
      positions: (summary.positions ?? []).map((p: any) => ({
        symbol: String(p.symbol),
        weightPct: Number(p.weightPct),
        valueUsd: !hide && typeof p.valueUsd === "number" ? p.valueUsd : undefined,
      })),
    };
  },
  friendRequest: async (handle) => { await api("POST", "/api/v1/friends/requests", { handle }); },
  follow: async (handle, on) => { await api(on ? "POST" : "DELETE", `/api/v1/follows/${encodeURIComponent(handle)}`); },
  copy: async (handle, capUsd) => {
    if (capUsd === null) await api("DELETE", `/api/v1/copy/${encodeURIComponent(handle)}`);
    else await api("POST", "/api/v1/copy", { leaderHandle: handle, capUsd });
  },
  visibility: async () => {
    const r = await api("GET", "/api/v1/me/visibility");
    return { portfolio: String(r.portfolio ?? "private"), hideAmounts: r.hideAmounts !== false };
  },
  requests: async () => {
    const r = await api("GET", "/api/v1/friends/requests");
    return (r.items ?? []).map((q: any) => ({ id: String(q.id), handle: String(q.handle), displayName: String(q.displayName ?? q.handle) }));
  },
  decideRequest: async (id, action) => {
    await api("POST", `/api/v1/friends/requests/${encodeURIComponent(id)}/${action === "accept" ? "accept" : "decline"}`);
  },
  proposals: async () => {
    const r = await api("GET", "/api/v1/copy/proposals");
    return (r.items ?? []).filter((p: any) => Number.isFinite(Number(p.amountUsd))).map((p: any) => ({
      id: String(p.id),
      confirmationId: String(p.confirmationId ?? p.followerConfirmationId ?? ""),
      leaderHandle: String(p.leaderHandle),
      symbol: String(p.symbol),
      side: String(p.side),
      amountUsd: Number(p.amountUsd),
      expiresAt: String(p.expiresAt),
      state: String(p.state),
    }));
  },
  decide: async (proposal, action) => {
    const id = encodeURIComponent(proposal.confirmationId);
    if (!proposal.confirmationId) throw Object.assign(new Error("no confirmation"), { status: 409 });
    const reject = () => api("POST", `/api/v1/confirmations/${id}/reject`);
    if (action === "reject") { await reject(); return { status: "rejected" }; }
    const detail = await api("GET", `/api/v1/confirmations/${id}`);
    if (detail.status !== "pending" && detail.status !== "pending_confirmation") throw Object.assign(new Error("not pending"), { status: 409 });
    if (detail.mode !== "paper") {
      throw Object.assign(new Error("not paper"), { code: "NOT_PAPER" });
    }
    await api("POST", `/api/v1/confirmations/${id}/present`);
    const r = await api("POST", `/api/v1/confirmations/${id}/confirm`);
    if (r.status === "awaiting_signature") {
      await reject().catch(() => {});
      throw Object.assign(new Error("not paper"), { code: "NOT_PAPER" });
    }
    let last = r;
    try {
      for (let i = 0; i < 8 && (last.status === "confirmed" || last.status === "executing"); i++) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        last = await api("GET", `/api/v1/confirmations/${id}`);
      }
    } catch {
      return { status: "executing" };
    }
    return { status: last.status };
  },
});

const NAMES: Record<string, string> = { SPYx: "S&P 500", AAPLx: "Apple", NVDAx: "Nvidia" };
const UNDERLYING: Record<string, string> = { SPYx: "SPY", AAPLx: "AAPL", NVDAx: "NVDA" };
const MARK: Record<string, [string, string]> = { SPYx: ["S", "spy"], AAPLx: ["A", "aapl"], NVDAx: ["N", "nvda"], USDC: ["$", "usdc"] };
const MINTS: Record<string, string> = {
  SPYx: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
  AAPLx: "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp",
  NVDAx: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
};

const fmtUsd = (n: number) => n.toLocaleString(LOCALE, { style: "currency", currency: "USD" });
const fmtNum = (n: number, d = 2) => n.toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d });
// Values from the API are es-AR-formatted strings; the active locale only
// changes how we re-render them (fmtNum), never how we parse the wire format.
const parseAmt = (v: any) => {
  const n = Number(String(v ?? "").replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
};
const fmtAmt = (v: any) => {
  const s = String(v ?? "");
  const n = parseAmt(s);
  if (!(Number.isFinite(n) && s !== "")) return s;
  // server sends es-AR-formatted amounts; re-render in active locale
  return fmtNum(n, 6).replace(/0+$/, "").replace(/[.,]$/, "");
};
const splitUsd = (n: number) => {
  const s = fmtUsd(n).replace(/^(US\$|\$)\s?/, "");
  const parts = s.split(",");
  const sep = IS_EN ? "." : ","; return { int: parts[0], dec: parts.length > 1 ? sep + parts[1] : sep + "00" };
};

function setMsg(el: HTMLElement, text: string, ok = false) {
  el.textContent = text;
  el.classList.toggle("ok", ok);
}

async function api(method: string, path: string, body?: any) {
  const r = await fetch(API + path, {
    method,
    credentials: "include",
    headers: { "content-type": "application/json", "x-csrf-token": csrf },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error?.message || r.statusText), { code: j.error?.code, details: j.error?.details, status: r.status });
  return j;
}

function esc(t: string) {
  return t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

function mark(sym: string, cls = "") {
  const [letter, kind] = MARK[sym] || [sym.slice(0, 1), "spy"];
  return `<span class="tlogo ${kind} ${cls}">${letter}</span>`;
}

const lamportsToSol = (n: number) => n / 1e9;
const trimAmount = (s: string) => s.replace(/([.,]\d*?)0+$/, "$1").replace(/[.,]$/, "");
const solText = (n: number) => n.toLocaleString(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 9 });

/* ---------- gas: lo que la wallet paga en SOL antes de firmar ---------- */
function gasHtml(c: any): string {
  const gas = c.gas;
  if (!gas || typeof gas.totalLamports !== "number") return "";
  const sol = lamportsToSol(gas.totalLamports);
  const payer = gas.paidByTaker ? S.gasYouPay : S.gasSponsored;
  return `<div class="drow"><span class="k">${S.gasLabel}</span><span class="v num">${esc(S.gasEstimate(solText(sol)))} · ${esc(payer)}</span></div>`
    + (c.walletAddress ? `<div class="drow"><span class="k">${S.walletPublicAddress}</span><span class="v num">${esc(shortAddress(c.walletAddress))}</span></div>` : "");
}

function shortAddress(address: string): string {
  return address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

/** Warns about missing SOL before the user signs anything. */
function solWarningHtml(c: any): string {
  const gas = c.gas;
  if (c.mode !== "real" || !gas || typeof gas.totalLamports !== "number") return "";
  const solBal = connectedWallet.solAtomic();
  if (solBal == null) return `<p class="sol-warn">${esc(S.solUnknown)}</p>`;
  const held = Number(solBal);
  const need = lamportsToSol(gas.totalLamports);
  if (!Number.isFinite(held) || held >= need) return "";
  return `<p class="sol-warn">${esc(S.solShort(solText(need)))}</p>`;
}

function addPrompts(items: Array<{ label: string; ask?: string; amtSym?: [number, string] }>) {
  const wrap = document.createElement("div");
  wrap.className = "prompts";
  for (const it of items) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = it.label;
    b.addEventListener("click", () => {
      if (it.amtSym) sendChat(orderText(it.amtSym[0], NAMES[it.amtSym[1]] || it.amtSym[1]));
      else if (it.ask) sendChat(it.ask);
    });
    wrap.appendChild(b);
  }
  $("chat").appendChild(wrap);
  wrap.scrollIntoView({ block: "nearest", behavior: "smooth" });
  return wrap;
}

/* ---------- top strip: precios en vivo, sin variación inventada ---------- */
function renderTicker(prices: Record<string, number> | null) {
  $("ticker").innerHTML = Object.keys(NAMES)
    .map((s) => {
      const p = prices?.[MINTS[s]];
      if (p == null) return `<span class="tk"><span class="sym">${s}</span><span class="pr num">···</span></span>`;
      const prev = prevPrices[s];
      const flash = prev != null && p !== prev ? (p > prev ? "flash-up" : "flash-down") : "";
      prevPrices[s] = p;
      return `<span class="tk ${flash}" title="${NAMES[s]} · ${S.livePriceReference}"><span class="sym">${s}</span><span class="pr num">$${fmtNum(p)}</span></span>`;
    })
    .join("");
}

/* ---------- rail ---------- */
function renderSpark(total: number) {
  sparkPoints.push(total);
  if (sparkPoints.length > 40) sparkPoints.shift();
  const wrap = $("sparkWrap");
  if (sparkPoints.length < 2) { wrap.classList.add("hidden"); return; }
  wrap.classList.remove("hidden");
  const min = Math.min(...sparkPoints), max = Math.max(...sparkPoints);
  const range = max - min || 1;
  const pts = sparkPoints.map((v, i) => `${(i / (sparkPoints.length - 1)) * 316},${50 - ((v - min) / range) * 44}`).join(" ");
  const up = sparkPoints[sparkPoints.length - 1] >= sparkPoints[0];
  $("spark").innerHTML = `<polyline points="${pts}" fill="none" stroke="${up ? "#3fce8f" : "#f27676"}" stroke-width="1.5"/>`;
}

function renderPortfolio(p: any) {
  portfolio = p;
  renderTicker(p?.prices || null);
  const positions = p?.positions || [];
  const total = (p?.paperUsdc || 0) + positions.reduce((a: number, x: any) => a + (x.usdValue || 0), 0);
  if (p) {
    const sp = splitUsd(total);
    $("totalValue").innerHTML = `US$ ${esc(sp.int)}<span style="font-size:.52em;color:#79818b;font-weight:500">${esc(sp.dec)}</span>`;
    $("totalDetail").innerHTML = positions.length
      ? `<span class="mut">${esc(S.totalDetailPos(fmtUsd(p.paperUsdc), positions.length))}</span>`
      : `<span class="mut">${S.totalDetailAllUsdc}</span>`;
    if (p.priceSource === "fixtures") $("totalDetail").innerHTML += ` <span class="mut">· ${esc(S.portfolioReferencePrices)}</span>`;
    if (p.real?.available === false) $("totalDetail").innerHTML += ` <span class="mut">· ${esc(S.portfolioRealUnavailable)}</span>`;
    renderSpark(total);
  } else {
    $("totalValue").textContent = "—";
    $("totalDetail").innerHTML = `<span class="mut">${S.totalDetailEmpty}</span>`;
  }

  const avail = $("availValue");
  avail.textContent = p ? fmtUsd(p.paperUsdc) : "—";
  const hasWallet = !!p?.paperWalletId;
  $("walletText").textContent = hasWallet ? S.usdcAvailable : S.noWalletYet;
  $("walletDetail").textContent = !p
    ? S.walletNoteAnon
    : hasWallet
      ? S.walletNoteHas
      : S.walletNoteCreate;
  $("mkWallet").classList.toggle("hidden", !p || hasWallet);
  $("depositBox").classList.toggle("hidden", !hasWallet);

  const box = $("positions");
  if (!p) {
    box.innerHTML = `<div class="empty-pos"><div class="big">${S.emptyPosAnonTitle}</div>${S.emptyPosAnon}</div>`;
  } else if (!positions.length) {
    box.innerHTML = `<div class="empty-pos"><div class="big">${S.emptyPosTitle}</div>${esc(S.emptyPos)}</div>`;
  } else {
    box.innerHTML = positions.map((x: any) => `
      <button type="button" class="posrow" data-pos="${x.symbol}" aria-label="${esc(S.viewAsset(x.symbol))}">${mark(x.symbol, "lg")}
        <span class="p-main"><span class="p-name">${x.symbol}</span><br><span class="p-qty num">${fmtNum(x.amount, 6)} ${x.symbol}</span></span>
        <span class="p-val"><span class="p-v num">${x.usdValue != null ? fmtUsd(x.usdValue) : "—"}</span><br><span class="p-c mut num">${x.priceUsd ? "US$ " + fmtNum(x.priceUsd) : S.noPrice}</span></span>
      </button>
      <div class="specrow">${x.symbol} · 1:1 · ${S.underlying} ${UNDERLYING[x.symbol] || x.symbol} · 24/7 · ${S.fromUsd}</div>`).join("");
    box.querySelectorAll("[data-pos]").forEach((b) => b.addEventListener("click", () => openAssetDetail(b.getAttribute("data-pos")!)));
  }

  const prices = p?.prices || {};
  $("watchlist").innerHTML = Object.keys(NAMES).map((s) => {
    const held = positions.find((x: any) => x.symbol === s);
    const price = prices[MINTS[s]];
    return `<button type="button" class="posrow" data-watch="${s}" aria-label="${esc(S.viewAsset(s))}">${mark(s, "lg")}
      <span class="p-main"><span class="p-name">${s}</span><br><span class="p-qty">${NAMES[s]} · 1:1${held ? " · " + S.held + " " + fmtNum(held.amount, 6) : ""}</span></span>
      <span class="p-val"><span class="p-v num">${price ? fmtNum(price) : "···"}</span><br><span class="p-c mut">${S.livePrice} · <span class="p-info">${S.assetInfo}</span></span></span>
    </button>`;
  }).join("");
  document.querySelectorAll("[data-watch]").forEach((b) => b.addEventListener("click", () => {
    openAssetDetail(b.getAttribute("data-watch")!);
  }));
}

/* ---------- ficha del activo (DIN-26): panel en el rail, sin modal ---------- */
const assetCache = new Map<string, any>();
async function openAssetDetail(symbol: string) {
  const box = $("assetDetail");
  box.classList.remove("hidden");
  box.innerHTML = `<div class="asset-detail"><span class="mut">${S.loading}</span></div>`;
  try {
    if (!assetCache.has(symbol)) assetCache.set(symbol, await api("GET", `/api/v1/assets/${symbol}`));
    renderAssetDetail(assetCache.get(symbol));
  } catch (e: any) {
    box.innerHTML = `<div class="asset-detail"><span class="mut">${esc(e.message || S.noPrice)}</span></div>`;
  }
}
function fmtBig(n: number | null) {
  if (n == null) return "—";
  if (n >= 1e12) return "US$ " + fmtNum(n / 1e12) + "T";
  if (n >= 1e9) return "US$ " + fmtNum(n / 1e9) + "B";
  if (n >= 1e6) return "US$ " + fmtNum(n / 1e6) + "M";
  return fmtUsd(n);
}
function renderAssetDetail(a: any) {
  const box = $("assetDetail");
  const c = a.curated, l = a.live;
  const row = (k: string, v: string | null) => v == null || v === "" ? "" : `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`;
  const chg = l.priceChange24hPct == null ? null : (l.priceChange24hPct >= 0 ? "+" : "") + fmtNum(l.priceChange24hPct) + "%";
  box.innerHTML = `<div class="asset-detail">
    <div class="ad-head">${mark(a.symbol, "lg")}<span><span class="ad-name">${esc(a.symbol)}</span><br><span class="ad-sub">${esc(c?.underlyingName || a.human)} · ${esc(a.name)}</span></span>
    <button type="button" class="linklike ad-close" id="adClose">${S.backToRail}</button></div>
    <dl>
      ${row(S.fPrice, l.priceUsd != null ? fmtUsd(l.priceUsd) : "—")}
      ${row(S.fChange24h, chg)}
      ${row(S.fVolume24h, fmtBig(l.volume24hUsd))}
      ${row(S.fUnderlyingMcap, fmtBig(l.underlyingMarketCapUsd))}
      ${row(S.fIssuer, c?.issuer)}
      ${row(S.fUnderlying, c ? `${c.underlyingTicker} · ${c.underlyingName}` : null)}
      ${row(S.fType, c ? (c.assetType === "etf" ? S.fTypeEtf : S.fTypeStock) : null)}
      ${row(S.fExchange, c?.exchange)}
      ${row(S.fSector, c?.sector)}
      ${row(c?.inceptionLabel === "inception" ? S.fInception : S.fIpo, c?.inceptionDate)}
      ${row(S.fExpense, c?.expenseRatioPct != null ? fmtNum(c.expenseRatioPct, 4) + "%" : null)}
      ${row(S.fHolders, l.holderCount != null ? fmtNum(l.holderCount, 0) : null)}
      ${row(S.fStandard, a.token?.standard)}
      ${row(S.fNetwork, a.token?.network)}
      ${row(S.fMint, a.mint)}
    </dl>
    ${c?.description ? `<p class="ad-note">${esc(IS_EN && c.descriptionEn ? c.descriptionEn : c.description)}</p>` : ""}
    <p class="ad-note">${esc(IS_EN && a.token?.backingEn ? a.token.backingEn : (a.token?.backing || ""))} ${S.backingNote}</p>
    <div class="ad-src">${esc(S.liveSource(new Date(l.asOf).toLocaleDateString(LOCALE)))}</div>
    ${c ? `<div class="ad-src">${esc(S.sourceAsOf(c.sourceName, c.asOf))} · <a href="${esc(c.sourceUrl)}" target="_blank" rel="noopener">${esc(c.sourceUrl.replace("https://", ""))}</a></div>` : ""}
    <button type="button" class="btn-ghost ad-cta" id="adInvest">${esc(S.investCta(a.symbol))}</button>
  </div>`;
  $("adClose").addEventListener("click", () => { box.classList.add("hidden"); box.innerHTML = ""; });
  $("adInvest").addEventListener("click", () => sendChat(orderText(10, NAMES[a.symbol] || a.symbol)));
}

function renderHistory(items: any[]) {
  const label: Record<string, [string, string]> = {
    executed: [S.stExecuted, "st-executed"], confirmed: [S.stExecuted, "st-executed"],
    rejected: [S.stRejected, "st-rejected"],
    expired: [S.stExpired, "st-expired"], superseded: [S.stSuperseded, "st-expired"],
    pending_confirmation: [S.stPending, "st-pending"], proposed: [S.stProposed, "st-pending"],
  };
  $("history").innerHTML = items.length
    ? items.map((x) => {
        const [txt, cls] = label[x.status] || [x.status, "st-expired"];
        const when = new Date(x.createdAt).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });
        return `<div class="lrow"><span class="l-act">${x.type === "sell" ? S.histSell : S.histBuy} ${S.histOf} ${NAMES[x.symbol] || x.symbol}</span>${x.amountUsd != null ? `<span class="l-amt num">${fmtUsd(x.amountUsd)}</span>` : ""}<span class="l-st ${cls}">${txt}</span><span class="l-meta num">${when}</span></div>`;
      }).join("")
    : `<div class="empty-hist">${S.emptyHist}</div>`;
}

async function refresh() {
  try {
    const [p, h] = await Promise.all([api("GET", "/api/v1/portfolio"), api("GET", "/api/v1/transactions")]);
    renderPortfolio(p);
    renderHistory(h.items || []);
  } catch (e: any) {
    // Si el servidor aún no sirve el portfolio con fixtures, el modo simulado
    // contesta SIMULATED_NO_CHAIN y se cuenta como aviso del modo; cualquier otro
    // error deja la UI como estaba.
    if (!isSimulatedReadBlocked(e)) return;
    renderPortfolio(null);
    $("totalDetail").innerHTML = `<span class="mut">${esc(S.portfolioSimulated)}</span>`;
  }
}

function startPrices() {
  if (pricesTimer) return;
  pricesTimer = setInterval(refresh, 30000);
}

/* ---------- SSE en vivo (roadmap 1.1): fallback = refresh de 30 s de arriba ---------- */
function setLiveState(state: "on" | "retry" | "off") {
  const dot = document.getElementById("liveDot");
  const label = document.getElementById("liveState");
  if (label) label.textContent = state === "on" ? S.liveConnected : state === "retry" ? S.liveReconnecting : S.liveOffline;
  if (dot) dot.style.background = state === "on" ? "var(--green)" : state === "retry" ? "#e8b93e" : "var(--red)";
}
function applyQuotes(items: any[]) {
  if (!Array.isArray(items)) return;
  const byMintPrice: Record<string, number> = {};
  for (const q of items) if (q?.mint && q.priceUsd != null) byMintPrice[q.mint] = q.priceUsd;
  if (!Object.keys(byMintPrice).length) return;
  if (portfolio) {
    portfolio.prices = { ...(portfolio.prices || {}), ...byMintPrice };
    for (const p of portfolio.positions || []) if (byMintPrice[p.mint] != null) { p.priceUsd = byMintPrice[p.mint]; p.usdValue = p.amount * p.priceUsd; }
    renderPortfolio(portfolio);
  } else renderTicker(byMintPrice);
  const sym = Object.keys(NAMES).find((s) => assetCache.has(s) && items.some((q) => q.symbol === s));
  if (sym) { const a = assetCache.get(sym); const q = items.find((x) => x.symbol === sym); if (a && q) { a.live.priceUsd = q.priceUsd; a.live.priceChange24hPct = q.priceChange24hPct; a.live.asOf = q.asOf; if (!$("assetDetail").classList.contains("hidden")) renderAssetDetail(a); } }
}
function connectLive() {
  if (liveClosed || liveSource || typeof EventSource === "undefined") return;
  try { liveSource = new EventSource(API + "/api/v1/events", { withCredentials: true }); } catch { scheduleLiveRetry(); return; }
  liveSource.addEventListener("ready", () => { liveRetry = 0; setLiveState("on"); });
  liveSource.addEventListener("quotes", (e: any) => { try { applyQuotes(JSON.parse(e.data).items); } catch {} });
  liveSource.addEventListener("portfolio", () => { refresh(); });
  liveSource.addEventListener("confirmation", (e: any) => {
    let ev: any; try { ev = JSON.parse(e.data); } catch { return; }
    refresh();
    if (!currentCard || ev.id !== currentCard.id || !$("confirmCard")) return;
    if (ev.status === "expired") showExpired(currentCard, currentCardText, true);
    else if (ev.status === "rejected" || ev.status === "superseded" || ev.status === "failed") { clearInterval(countdown); $("card").innerHTML = ""; currentCard = null; addMsg("bot", S.confirmUpdatedLive); }
    else if (ev.status === "executed") { clearInterval(countdown); showReceipt(currentCard, { status: "executed", message: "" }); currentCard = null; }
  });
  liveSource.onerror = () => { closeLiveSource(); setLiveState("retry"); scheduleLiveRetry(); };
}
function closeLiveSource() { try { liveSource?.close(); } catch {} liveSource = null; }
function scheduleLiveRetry() {
  if (liveClosed || liveTimer) return;
  const delay = Math.min(30000, 1000 * 2 ** Math.min(liveRetry++, 5));
  liveTimer = setTimeout(() => { liveTimer = null; connectLive(); }, delay);
}
function closeLive() { liveClosed = true; if (liveTimer) clearTimeout(liveTimer); liveTimer = null; closeLiveSource(); setLiveState("off"); }

/* ---------- swap object: confirmación en el hilo ---------- */
function amountHtml(value: string, sym: string) {
  const n = parseAmt(value);
  if (!Number.isFinite(n)) return `<span class="big">${esc(value)}</span><span class="unit">${sym}</span>`;
  const s = fmtAmt(value);
  const sep = IS_EN ? "." : ",";
  const [int, dec] = s.split(sep);
  return `<span class="big">${esc(int)}</span>${dec ? `<span class="dec">${sep}${esc(dec)}</span>` : ""}<span class="unit">${sym}</span>`;
}

function showCard(c: any, originalText: string) {
  currentCard = c; currentCardText = originalText;
  clearInterval(countdown);
  const human = NAMES[c.symbol] || c.human || c.symbol;
  const isSell = c.side === "sell";
  const usd = Number(c.amountUsd);
  const price = isSell && c.quoteIn ? parseAmt(c.quotedOut) / Math.max(parseAmt(c.quoteIn), 1e-12) : usd / Math.max(parseAmt(c.quotedOut), 1e-12);
  const quoteId = String(c.id).slice(0, 8);
  const cashAfter = c.planCheck?.cashAfterUsdc != null ? Number(c.planCheck.cashAfterUsdc)
    : portfolio ? Math.max(0, (portfolio.paperUsdc || 0) - usd) : null;
  const inPanel = isSell
    ? { side: S.youSell, amt: amountHtml(c.quoteIn ?? c.quotedOut, c.symbol), sym: c.symbol, sub: S.perUnitLive(c.symbol, fmtNum(price)) }
    : { side: S.youInvest, amt: amountHtml(String(usd), "USDC"), sym: "USDC", sub: cashAfter === null ? S.paperUsdc : S.balanceAfter(fmtUsd(cashAfter)) };
  const outPanel = isSell
    ? { side: S.youReceive, amt: amountHtml(c.quoteIn ? c.quotedOut : String(usd), "USDC"), sym: "USDC", sub: S.creditedOnSign }
    : { side: S.youReceive, amt: amountHtml(c.quotedOut, c.symbol), sym: c.symbol, sub: S.perUnitLive(c.symbol, fmtNum(price)) };
  const minSym = isSell ? "USDC" : c.symbol;

  const wrap = document.createElement("div");
  wrap.innerHTML = `
  <div class="swap" id="confirmCard" role="group" aria-label="${isSell ? S.confirmAriaSell : S.confirmAriaBuy}">
    <div class="countprogress" id="countProg"><i id="countBar" style="width:100%"></i></div>
    <div class="swap-head">
      <span class="ttl">${isSell ? S.confirmSell : S.confirmBuy}</span>
      <span class="sp"></span>
      <span class="count" id="countWrap"><span id="countLabel">${S.expiresIn}</span><span class="secs num" id="countText">…</span></span>
    </div>
    <div class="panels">
      <div class="panel"><div class="p-left"><div class="side">${inPanel.side}</div><div class="amount num">${inPanel.amt}</div><div class="sub">${inPanel.sub}</div></div><span class="token">${mark(inPanel.sym)}${inPanel.sym}</span></div>
      <div class="divider"><span class="circ"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v13m0 0L3.5 13.5M7 17l3.5-3.5M17 20V7m0 0l3.5 3.5M17 7l-3.5 3.5"/></svg></span></div>
      <div class="panel"><div class="p-left"><div class="side">${outPanel.side}</div><div class="amount num">${outPanel.amt}</div><div class="sub">${outPanel.sub}</div></div><span class="token">${mark(outPanel.sym)}${outPanel.sym}</span></div>
    </div>
    <div class="guarantee">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 5-3.2 8.2-7 10-3.8-1.8-7-5-7-10V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg>
      <span>${esc(S.guaranteedMin(fmtAmt(c.minOut), minSym))}</span>
    </div>
    ${c.planCheck ? `<p class="plan-check">${esc(planCheckText(c.planCheck, IS_EN, LOCALE))}</p>` : ""}
    <button type="button" class="details-toggle" id="detToggle" aria-expanded="false">${S.techDetails}
      <svg class="chev" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg>
    </button>
    <div class="details" id="detBody">
      <div class="drow"><span class="k">${S.maxSlippage}</span><span class="v num">${c.slippageBps} bps (${fmtNum(Number(c.slippageBps) / 100)}%)</span></div>
      <div class="drow"><span class="k">${S.priceImpact}</span><span class="v num">${fmtNum(Math.abs(Number(c.priceImpactPct)))}%</span></div>
      <div class="drow"><span class="k">${S.route}</span><span class="v">${isSell ? `${c.symbol} → USDC` : `USDC → ${c.symbol}`} · Jupiter</span></div>
      <div class="drow"><span class="k">${S.impliedPrice}</span><span class="v num">US$ ${fmtNum(price)} / ${c.symbol}</span></div>
      <div class="drow"><span class="k">${S.quote}</span><span class="v num">#${esc(quoteId)}</span></div>
      <div class="drow"><span class="k">${S.mode}</span><span class="v">${c.mode === "real" ? S.modeReal : S.modePaper}</span></div>
      ${gasHtml(c)}
    </div>
    ${solWarningHtml(c)}
    <div id="signZone">
      <div class="slide" id="slide">
        <div class="fill" id="slideFill"></div>
        <div class="lbl" id="slideLbl">${S.slideToSign}</div>
        <div class="thumb" id="slideThumb" role="slider" aria-label="${isSell ? S.slideAriaSell : S.slideAriaBuy}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" tabindex="0">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16m0 0l-6-6m6 6l-6 6"/></svg>
        </div>
      </div>
      <div class="holdrow"><button type="button" class="hold" id="holdBtn"><span class="hfill" id="holdFill"></span>${S.holdToSign}</button></div>
      <div class="sign-alt"><button type="button" id="signBtn">${S.signButton}</button></div>
    </div>
    <div class="swap-actions">
      <button type="button" class="linklike danger" id="rejectBtn">${S.reject}</button>
      <span class="sp"></span>
      <button type="button" class="linklike" id="editBtn">${S.editInChat}</button>
    </div>
  </div>`;
  const card = wrap.firstElementChild as HTMLElement;
  $("card").replaceChildren(card);
  card.scrollIntoView({ block: "nearest", behavior: "smooth" });

  const q = (sel: string) => card.querySelector(sel) as HTMLElement;
  let signed = false;

  const doConfirm = async () => {
    if (signed) return;
    signed = true;
    clearInterval(countdown);
    q("#slide")?.classList.add("done", "signing");
    const lbl = q("#slideLbl"); if (lbl) lbl.textContent = S.signing;
    try {
      const r = await api("POST", `/api/v1/confirmations/${c.id}/confirm`);
      if (r.status === "awaiting_signature") {
        const lbl2 = q("#slideLbl"); if (lbl2) lbl2.textContent = S.signingInPhantom;
        const codec = await loadWeb3Codec();
        const result = await signAndSubmit(c.id, r.signing, {
          address: () => connectedWallet.address(),
          sign: (tx: unknown) => connectedWallet.sign(tx),
        }, codec, (id, signedTransaction) => api("POST", `/api/v1/confirmations/${id}/submit`, { signedTransaction }));
        if (result.status === "executed") {
          showReceipt(c, result);
        } else if (result.status === "executing") {
          showProcessing(c, result);
        } else {
          $("card").innerHTML = "";
          addMsg("err", localizeServerMessage(result.message || "") || S.stateFallback(result.status));
        }
      } else if (r.status === "executed") {
        showReceipt(c, r);
      } else {
        $("card").innerHTML = "";
        addMsg("bot", localizeServerMessage(r.message || "") || S.stateFallback(r.status));
      }
      await refresh();
    } catch (e: any) {
      signed = false;
      q("#slide")?.classList.remove("done", "signing");
      const l2 = q("#slideLbl"); if (l2) l2.textContent = S.slideToSign;
      resetSlide();
      if (e instanceof SigningError) addMsg("err", `${e.message} ${S.signedNoSend}`);
      else addMsg("err", paperPlanVersion === 1 ? planErrorText(e, IS_EN, LOCALE) : e.message);
    }
  };

  /* slide-to-confirm: drag >=85%, hold fallback, keyboard + button alternative */
  const slide = q("#slide"), thumb = q("#slideThumb"), fill = q("#slideFill"), lbl = q("#slideLbl");
  const maxX = () => Math.max(1, slide.clientWidth - thumb.offsetWidth - 8);
  function setProgress(pct: number) {
    const x = (pct / 100) * maxX();
    thumb.style.transform = `translateX(${x}px)`;
    fill.style.width = pct + "%";
    thumb.setAttribute("aria-valuenow", String(Math.round(pct)));
  }
  function resetSlide() { setProgress(0); }
  let dragging = false, startX = 0, curPct = 0;
  thumb.addEventListener("pointerdown", (e) => {
    dragging = true; startX = e.clientX - (curPct / 100) * maxX();
    thumb.setPointerCapture(e.pointerId);
  });
  thumb.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    curPct = Math.min(100, Math.max(0, ((e.clientX - startX) / maxX()) * 100));
    setProgress(curPct);
    if (curPct >= 85) { dragging = false; setProgress(100); doConfirm(); }
  });
  const endDrag = () => { if (dragging) { dragging = false; curPct = 0; resetSlide(); } };
  thumb.addEventListener("pointerup", endDrag);
  thumb.addEventListener("pointercancel", endDrag);
  thumb.addEventListener("keydown", (e) => {
    const k = (e as KeyboardEvent).key;
    if (k === "ArrowRight" || k === "ArrowUp") { e.preventDefault(); curPct = Math.min(100, curPct + 10); setProgress(curPct); if (curPct >= 85) { setProgress(100); doConfirm(); } }
    else if (k === "ArrowLeft" || k === "ArrowDown") { e.preventDefault(); curPct = Math.max(0, curPct - 10); setProgress(curPct); }
    else if (k === "Enter" || k === " ") { e.preventDefault(); doConfirm(); }
    else if (k === "Home") { curPct = 0; resetSlide(); }
    else if (k === "End") { curPct = 100; setProgress(100); doConfirm(); }
  });

  let holdTimer: any = null, holdStart = 0;
  const holdBtn = q("#holdBtn") as HTMLButtonElement, holdFill = q("#holdFill");
  const holdTick = () => {
    const pct = Math.min(100, ((Date.now() - holdStart) / 900) * 100);
    holdFill.style.width = pct + "%";
    if (pct >= 100) { cancelHold(); doConfirm(); return; }
    holdTimer = requestAnimationFrame(holdTick);
  };
  const cancelHold = () => { if (holdTimer) cancelAnimationFrame(holdTimer); holdTimer = null; holdFill.style.width = "0%"; };
  holdBtn.addEventListener("pointerdown", () => { holdStart = Date.now(); holdTimer = requestAnimationFrame(holdTick); });
  holdBtn.addEventListener("pointerup", cancelHold);
  holdBtn.addEventListener("pointerleave", cancelHold);
  q("#signBtn").addEventListener("click", doConfirm);

  q("#detToggle").addEventListener("click", () => {
    const t = q("#detToggle");
    const open = t.getAttribute("aria-expanded") === "true";
    t.setAttribute("aria-expanded", String(!open));
    q("#detBody").classList.toggle("open", !open);
  });

  q("#rejectBtn").addEventListener("click", async () => {
    const rb = q("#rejectBtn") as HTMLButtonElement;
    rb.disabled = true; rb.textContent = S.rejecting;
    try {
      const r = await api("POST", `/api/v1/confirmations/${c.id}/reject`);
      clearInterval(countdown);
      $("card").innerHTML = "";
      const n = document.createElement("div");
      n.className = "notice";
      n.innerHTML = `<div class="nt">${S.rejectedTitle}</div><div class="mut">${esc(localizeServerMessage(r.message || "") || S.nothingExecuted)}</div>`;
      $("chat").appendChild(n);
      addPrompts([
        { label: S.tryWith(c.symbol), amtSym: [5, c.symbol] },
        { label: S.anotherQuote, ask: orderText(10, NAMES[c.symbol] || c.symbol) },
      ]);
      await refresh();
    } catch (e: any) { addMsg("err", e.message); rb.disabled = false; rb.textContent = S.reject; }
  });

  q("#editBtn").addEventListener("click", () => {
    clearInterval(countdown);
    $("card").innerHTML = "";
    const input = $("msg") as HTMLTextAreaElement;
    input.value = originalText;
    const n = document.createElement("div");
    n.className = "notice";
    n.innerHTML = `<div class="nt">${S.editTitle}</div><div class="mut">${esc(S.editBody)}</div>`;
    $("chat").appendChild(n);
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });

  api("POST", `/api/v1/confirmations/${c.id}/present`)
    .then((p) => {
      if (p.status !== "pending_confirmation") { showExpired(c, originalText, true); return; }
      const exp = new Date(p.expiresAt).getTime();
      const span = Math.max(1, exp - Date.now());
      const tick = () => {
        const leftMs = exp - Date.now();
        const left = Math.max(0, Math.ceil(leftMs / 1000));
        const ct = q("#countText");
        if (!ct) { clearInterval(countdown); return; }
        ct.textContent = left > 0 ? `${left} s` : "0 s";
        const bar = q("#countBar");
        if (bar) bar.style.width = `${Math.max(0, (leftMs / span) * 100)}%`;
        const urgent = left <= 10 && left > 0;
        q("#countProg")?.classList.toggle("urgent", urgent);
        q("#countWrap")?.classList.toggle("urgent", urgent);
        if (left <= 0) {
          clearInterval(countdown);
          showExpired(c, originalText, false);
        }
      };
      tick();
      countdown = setInterval(tick, 250);
    })
    .catch((e: any) => {
      if (paperPlanVersion === 1 && e.code === "QUOTE_EXPIRED") showExpired(c, originalText, true);
      else addMsg("err", paperPlanVersion === 1 ? planErrorText(e, IS_EN, LOCALE) : e.message);
    });
}

function showExpired(c: any, originalText: string, alreadyClosed: boolean) {
  if (!$("confirmCard")) return;
  const isSell = c.side === "sell";
  const card = $("confirmCard");
  card.classList.add("expired");
  const prog = card.querySelector("#countProg"); prog?.classList.add("urgent");
  const bar = card.querySelector("#countBar") as HTMLElement | null; if (bar) bar.style.width = "0%";
  const label = card.querySelector("#countLabel"); if (label) label.textContent = S.expiredLabel;
  const secs = card.querySelector("#countText"); if (secs) secs.textContent = "0 s";
  card.querySelector("#countWrap")?.classList.add("urgent");
  const zone = card.querySelector("#signZone");
  if (zone) {
    zone.innerHTML = `
      <div class="expired-note">
        <svg class="ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v6l4 2"/></svg>
        <span>${alreadyClosed ? S.expiredClosed : S.expiredStale} ${S.expiredBody}</span>
      </div>
      <button type="button" class="newquote" id="newQuoteBtn">${S.newQuote}</button>`;
    zone.querySelector("#newQuoteBtn")!.addEventListener("click", (e) => {
      (e.currentTarget as HTMLButtonElement).disabled = true;
      (e.currentTarget as HTMLButtonElement).textContent = S.quoting;
      sendChat(originalText);
    });
  }
  addMsg("bot", S.expiredBot);
  refresh();
}

function showReceipt(c: any, r: any) {
  if (r?.receipt?.signature) { showChainReceipt(c, r.receipt); return; }
  const isSell = c.side === "sell";
  const when = new Date().toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });
  const price = Number(c.amountUsd) / Math.max(parseAmt(c.quotedOut), 1e-12);
  $("card").innerHTML = `
  <div class="receipt" role="status">
    <div class="rhead">
      <span class="checkic"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5"/></svg></span>
      <span class="ttl">${isSell ? S.receiptSell : S.receiptBuy}</span>
      <span class="when num">${esc(S.todayAt(when))}</span>
    </div>
    <div class="ramt num">${isSell ? "+" : "+"}${esc(fmtAmt(isSell ? String(c.amountUsd) : c.quotedOut))} <span class="unit">${isSell ? "USDC" : c.symbol}</span></div>
    <div class="rsub">${esc(localizeServerMessage(r.message || ""))}</div>
    <div class="details always">
      <div class="drow"><span class="k">${S.refPrice}</span><span class="v num">US$ ${fmtNum(price)} / ${c.symbol}</span></div>
      <div class="drow"><span class="k">${S.quote === "Quote" ? "Guaranteed minimum" : "Mínimo garantizado"}</span><span class="v num">${esc(S.minMet(fmtAmt(c.minOut), isSell ? "USDC" : c.symbol))}</span></div>
      <div class="drow"><span class="k">${S.route}</span><span class="v">${isSell ? `${c.symbol} → USDC` : `USDC → ${c.symbol}`} · Jupiter</span></div>
      <div class="drow"><span class="k">${S.quote}</span><span class="v num">#${esc(String(c.id).slice(0, 8))}</span></div>
      <div class="drow"><span class="k">${S.status}</span><span class="v">${S.statusPaper}</span></div>
    </div>
  </div>`;
  $("card").querySelector(".receipt")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  const follow = addPrompts([
    { label: S.followValue(c.symbol), ask: S.askBalance },
    { label: S.followBuyMore(c.symbol), amtSym: [5, c.symbol] },
    { label: S.followPortfolio, ask: S.askPortfolio },
  ]);
  $("card").appendChild(follow);
}

/** On-chain receipt: signature, explorer link by network, executed amount and the resulting balance. */
function showChainReceipt(c: any, receipt: any) {
  const decimals = 8;
  const executed = Number(receipt.actualOutAtomic ?? 0) / 10 ** decimals;
  const after = receipt.outputBalanceAtomic != null ? Number(receipt.outputBalanceAtomic) / 10 ** decimals : null;
  const feeSol = typeof receipt.feeLamports === "number" ? lamportsToSol(receipt.feeLamports) : null;
  const when = new Date().toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });
  const link = receipt.explorerUrl
    ? `<div class="drow"><span class="k">${S.receiptExplorer}</span><span class="v"><a href="${esc(receipt.explorerUrl)}" target="_blank" rel="noopener noreferrer">${esc(shortAddress(String(receipt.signature)))}</a></span></div>`
    : "";
  $("card").innerHTML = `
  <div class="receipt chain" role="status">
    <div class="rhead">
      <span class="checkic"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5"/></svg></span>
      <span class="ttl">${S.receiptChainBuy}</span>
      <span class="when num">${esc(S.todayAt(when))}</span>
    </div>
    <div class="ramt num">+${esc(trimAmount(fmtNum(executed, decimals)))} <span class="unit">${esc(c.symbol)}</span></div>
    <div class="rsub">${esc(S.receiptWalletLine(c.symbol))}</div>
    <div class="details always">
      <div class="drow"><span class="k">${S.receiptExecuted}</span><span class="v num">${esc(fmtNum(executed, decimals))} ${esc(c.symbol)}</span></div>
      <div class="drow"><span class="k">${S.receiptWalletBalance}</span><span class="v num">${after == null ? "—" : `${esc(fmtNum(after, decimals))} ${esc(c.symbol)}`}</span></div>
      <div class="drow"><span class="k">${S.quote === "Quote" ? "Guaranteed minimum" : "Mínimo garantizado"}</span><span class="v num">${esc(S.minMet(fmtAmt(c.minOut), c.symbol))}</span></div>
      <div class="drow"><span class="k">${S.receiptFee}</span><span class="v num">${feeSol == null ? "—" : esc(S.gasEstimate(solText(feeSol)))}</span></div>
      <div class="drow"><span class="k">${S.receiptFinality}</span><span class="v">${esc(String(receipt.finality || "finalized"))}</span></div>
      ${link}
      <div class="drow"><span class="k">${S.quote}</span><span class="v num">#${esc(String(c.id).slice(0, 8))}</span></div>
    </div>
  </div>`;
  $("card").querySelector(".receipt")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  const follow = addPrompts([
    { label: S.followValue(c.symbol), ask: S.askBalance },
    { label: S.followBuyMore(c.symbol), amtSym: [5, c.symbol] },
    { label: S.followPortfolio, ask: S.askPortfolio },
  ]);
  $("card").appendChild(follow);
}

/** Submitted but not finalized yet: show the signature, never claim success. */
function showProcessing(c: any, r: any) {
  const signature = String(r?.receipt?.signature ?? "");
  const link = r?.receipt?.explorerUrl
    ? `<a href="${esc(r.receipt.explorerUrl)}" target="_blank" rel="noopener noreferrer">${esc(shortAddress(signature))}</a>`
    : esc(shortAddress(signature));
  $("card").innerHTML = `
  <div class="receipt chain pending" role="status">
    <div class="rhead"><span class="ttl">${S.receiptProcessing}</span></div>
    <div class="rsub">${esc(S.receiptProcessingBody)}</div>
    <div class="details always">
      <div class="drow"><span class="k">${S.receiptExplorer}</span><span class="v">${link}</span></div>
      <div class="drow"><span class="k">${S.quote}</span><span class="v num">#${esc(String(c.id).slice(0, 8))}</span></div>
    </div>
  </div>`;
}

/* ---------- chat ---------- */
async function sendChat(text: string) {
  const m = text.trim();
  if (!m || !chatWorkspace.canSend()) return;
  const finish = chatWorkspace.beginSend();
  addMsg("me", m);
  const typing = addTyping();
  try {
    const body = paperPlanVersion === 1
      ? { message: m, requestId: Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("") }
      : { message: m };
    const r = await api("POST", "/api/v1/chat/message", body);
    typing.remove();
    if (r.reply) addMsg("bot", localizeServerReply(r.reply));
    if (r.assetSheet) { await openAssetDetail(r.assetSheet); $("assetDetail").scrollIntoView({ block: "nearest", behavior: "smooth" }); }
    if (r.confirmation) showCard(r.confirmation, m);
    else if (r.portfolio) { renderPortfolio(r.portfolio); await refresh(); }
  } catch (e: any) {
    typing.remove();
    addMsg("err", e.message === "Failed to fetch" ? S.connError : paperPlanVersion === 1 ? planErrorText(e, IS_EN, LOCALE) : e.message);
  } finally {
    finish();
  }
}

function greetEmpty() {
  if (!portfolio) return;
  const hasWallet = !!portfolio.paperWalletId;
  const bal = portfolio.paperUsdc || 0;
  if (!hasWallet) {
    addMsg("bot", S.greetNoWallet);
    addPrompts([{ label: S.seeBalance, ask: S.askBalance }, { label: S.seePortfolio, ask: S.askPortfolio }]);
    return;
  }
  if (!portfolio.positions?.length && bal > 0) {
    addMsg("bot", S.greetFunded(fmtUsd(bal)));
    const watch = document.createElement("div");
    watch.className = "conversation-watch";
    const prices = portfolio.prices || {};
    watch.innerHTML = `<div class="rlabel" style="margin:12px 0 2px">${S.watchTitle}</div><div class="watch">${Object.keys(NAMES).map((s) => {
      const price = prices[MINTS[s]];
      return `<button type="button" class="wrow" data-greet-watch="${s}">${mark(s)}<span class="w-main"><span class="w-name">${s}</span><br><span class="w-sub">${NAMES[s]} · ${S.tokenSub}</span></span><span class="w-val"><span class="w-v num">${price ? fmtNum(price) : "···"}</span><br><span class="w-c mut">${S.livePrice}</span></span></button>`;
    }).join("")}</div>`;
    $("chat").appendChild(watch);
    watch.querySelectorAll("[data-greet-watch]").forEach((b) => b.addEventListener("click", () => sendChat(orderText(10, NAMES[b.getAttribute("data-greet-watch")!]))));
  }
}


/* ---------- Settings: agentes externos (MCP) ---------- */
function fmtDate(iso: string | null) { return iso ? new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "short", year: "numeric" }) : "—"; }
async function loadMcpTokens() {
  const box = $("mcpTokens"); if (!box) return;
  try {
    const r = await api("GET", "/api/v1/settings/mcp-tokens");
    $("mcpEndpoint").innerHTML = r.mcpEnabled && r.mcpEndpoint ? `Endpoint MCP: <code>${esc(r.mcpEndpoint)}</code><br>Config en el cliente: <code>Authorization: Bearer &lt;token&gt;</code>` : "El servidor MCP está apagado en este entorno (MCP_ENABLED=false). Podés crear tokens, pero ningún agente los va a poder usar hasta prender el flag.";
    const items = [...(r.items || []), ...(r.grants || []).map((g: any) => ({ ...g, oauth: true }))];
    box.innerHTML = items.length ? items.map((x: any) => `
      <div class="mcp-row">
        <span class="mcp-name">${esc(x.name)}${x.oauth ? " · OAuth" : ""}</span>
        <span class="mcp-meta">Scopes: ${esc((x.scopes || []).join(", ") || "—")}<br>Creado: ${fmtDate(x.createdAt)} · Vence: ${fmtDate(x.expiresAt)} · Último uso: ${fmtDate(x.lastUsedAt)}${x.revokedAt ? `<br>Revocado: ${fmtDate(x.revokedAt)}` : ""}</span>
        ${x.revokedAt ? "" : `<button type="button" class="linklike danger mcp-revoke" data-revoke="${esc(x.id)}" data-oauth="${x.oauth ? "1" : ""}">Revocar</button>`}
      </div>`).join("") : `<div class="empty-hist">Todavía no creaste tokens MCP.</div>`;
    box.querySelectorAll("[data-revoke]").forEach((b) => b.addEventListener("click", async () => {
      const btn = b as HTMLButtonElement; btn.disabled = true; btn.textContent = "Revocando…";
      try { await api("DELETE", `/api/v1/settings/${btn.getAttribute("data-oauth") ? "mcp-grants" : "mcp-tokens"}/${btn.getAttribute("data-revoke")}`); await loadMcpTokens(); addMsg("bot", "Token MCP revocado. Las confirmations pendientes creadas bajo ese token vencieron."); }
      catch (e: any) { addMsg("err", e.message); btn.disabled = false; btn.textContent = "Revocar"; }
    }));
  } catch { box.innerHTML = `<div class="empty-hist">Entrá para gestionar tokens MCP.</div>`; }
}
on("createMcpToken", "click", busy($("createMcpToken") as HTMLButtonElement, "Creando…", async () => {
  const name = ($("mcpTokenName") as HTMLInputElement).value.trim() || "Mi agente";
  const scopes = ($("mcpPreset") as HTMLInputElement).checked ? ["read:portfolio", "quote", "propose"] : ["read:portfolio"];
  try {
    const r = await api("POST", "/api/v1/settings/mcp-tokens", { name, scopes });
    const box = $("mcpSecret"); box.classList.remove("hidden");
    box.innerHTML = `<b>Token creado. Copialo ahora: se muestra una sola vez.</b><br><code>${esc(r.secret || r.token)}</code><br><span class="mut">Vence el ${fmtDate(r.expiresAt)}. Guardalo como header <code>Authorization: Bearer …</code> en tu cliente MCP.</span>`;
    ($("mcpTokenName") as HTMLInputElement).value = "";
    await loadMcpTokens();
  } catch (e: any) { addMsg("err", e.message); }
}));

async function openDeepLinkConfirmation() {
  const m = location.pathname.match(/^\/confirm\/([^/]+)$/);
  if (!m) return;
  const cid = decodeURIComponent(m[1]);
  try {
    await api("GET", "/api/v1/me");
    const c = await api("GET", `/api/v1/confirmations/${cid}`);
    showCard({ ...c, side: c.side || "buy", human: NAMES[c.symbol] || c.symbol, quotedOut: c.quoteOut ?? c.quotedOut, minOut: c.quoteMinOut ?? c.minOut, mode: c.mode || "paper" }, `Confirmación MCP ${cid}`);
    addMsg("bot", "Te prepararon esta compra desde tu agente externo. Revisala acá: recién firma o rechaza en Onda.");
  } catch (e: any) { addMsg("err", "No pude abrir esa confirmación desde el link. Entrá y fijate tu historial: " + e.message); }
}

const tour = createTour({
  doc: document, storage: localStorage, labels: { next: D.tourNext, back: D.tourBack, skip: D.tourSkip, done: D.tourDone, aria: D.tourAria, step: D.tourStep },
  steps: [
    () => $("appComposer"), () => $("ticker"), () => ($("card").children.length ? $("card") : $("appComposer")), () => $("totalValue"), () => $("watchlist"),
  ].map((target, i) => ({ target, ...D.tourSteps[i] })),
});
$("tourBtn").textContent = D.tourReplay;
$("tourBtn").addEventListener("click", () => tour.start());
$("chips").setAttribute("aria-label", D.chipsAria);
for (const c of D.chips) { const b = document.createElement("button"); b.type = "button"; b.textContent = c.label; b.addEventListener("click", () => sendChat(c.ask)); $("chips").appendChild(b); }
$("agentTitle").textContent = D.agentTitle; $("agentLead").textContent = D.agentLead;
let agentMounted = false;
async function mountAgent() {
  if (agentMounted) return; agentMounted = true; $("agentPanel").classList.remove("hidden");
  const cfg = await api("GET", "/api/v1/settings/mcp-tokens").catch(() => ({ mcpEnabled: false, mcpEndpoint: null }));
  mountAgentPanel($("agentPanel"), {
    endpoint: cfg.mcpEndpoint, enabled: !!cfg.mcpEnabled, strings: D, fmtDate: (iso) => fmtDate(iso),
    api: {
      create: async () => { const r = await api("POST", "/api/v1/settings/mcp-tokens", { name: "Mi agente · panel", scopes: ["read:portfolio", "quote", "propose"] }); loadMcpTokens(); return { secret: r.secret, expiresAt: r.expiresAt }; },
      test: (token) => api("POST", "/api/v1/settings/mcp-test", { token }),
    },
  });
}
function showDemoBanner(demo: { expiresAt: string } | null) {
  const on = !!demo; $("demoBanner").classList.toggle("hidden", !on);
  if (!demo) return;
  $("demoTag").textContent = D.demoBanner;
  $("demoBody").textContent = D.demoBannerBody + " " + D.demoExpires(Math.max(1, Math.ceil((new Date(demo.expiresAt).getTime() - Date.now()) / 3600000)));
  $("demoLeave").textContent = D.demoLeave;
}
$("demoLeave").addEventListener("click", () => $("logout").click());

function showApp(email: string, demo: { expiresAt: string } | null = null, planVersion?: unknown) {
  paperPlanVersion = planVersion;
  const planRoute = /^\/plan\/?$/.test(location.pathname);
  if (planRoute) {
    document.querySelector(".app")?.classList.add("on-plan");
    if (!mountPlanPage($("appShell") as HTMLElement, planVersion, api, IS_EN, LOCALE)) mountPlanUnavailable($("appShell") as HTMLElement, IS_EN);
  } else if (planVersion === 1) {
    const planTrigger = $("paperPlanTrigger") as HTMLButtonElement;
    planTrigger.textContent = planTriggerLabel(IS_EN);
    planTrigger.classList.remove("hidden");
    planTrigger.addEventListener("click", () => location.assign("/plan"));
  }
  showDemoBanner(demo);
  if (!planRoute) chatWorkspace.showTabs();
  $("chips").classList.remove("hidden"); $("tourBtn").classList.remove("hidden");
  mountAgent();
  if (!tourSeen(localStorage)) setTimeout(() => tour.start(), 700);
  $("who").textContent = email;
  $("logout").classList.remove("hidden");
  account.showTrigger();
  miWallet.showTrigger();
  sendPanel.showTrigger();
  swapPanel.showTrigger();
  socialPanel.showTrigger();
  $("authPanel").classList.add("hidden");
  connectedWallet.show();
  privyWallet.show();
  refresh().then(() => greetEmpty());
  loadMcpTokens();
  openDeepLinkConfirmation();
  startPrices();
  connectLive();
}

function busy(btn: HTMLButtonElement, label: string, fn: () => Promise<void>) {
  return async () => {
    const old = btn.textContent;
    btn.disabled = true; btn.textContent = label;
    try { await fn(); } finally { btn.disabled = false; btn.textContent = old; }
  };
}

on("reg", "click", busy($("reg") as HTMLButtonElement, S.creating, async () => {
  const msg = $("authMsg");
  try {
    await api("POST", "/api/v1/auth/register", { email: ($("email") as HTMLInputElement).value, password: ($("pass") as HTMLInputElement).value });
    setMsg(msg, S.accountCreated, true);
  } catch (e: any) { setMsg(msg, e.message); }
}));
on("login", "click", busy($("login") as HTMLButtonElement, S.loggingIn, async () => {
  const msg = $("authMsg");
  try {
    const j = await api("POST", "/api/v1/auth/login", { email: ($("email") as HTMLInputElement).value, password: ($("pass") as HTMLInputElement).value });
    csrf = j.csrfToken;
    setMsg(msg, "", true);
    showApp(j.email, null, j.paperPlanVersion);
  } catch (e: any) { setMsg(msg, e.message); }
}));
on("demoStart", "click", busy($("demoStart") as HTMLButtonElement, D.demoCtaBusy, async () => {
  const msg = $("authMsg");
  try {
    const j = await api("POST", "/api/v1/demo/session");
    csrf = j.csrfToken; setMsg(msg, "", true); showApp(j.email, j.demo, j.paperPlanVersion);
  } catch (e: any) {
    if (e?.code === "RATE_LIMITED") {
      const waitMinutes = Math.ceil(Number(e.details?.retryAfterSeconds) / 60);
      const wait = Number.isFinite(waitMinutes) && waitMinutes > 0 ? ` ${D.demoRetryIn(waitMinutes)}` : "";
      setMsg(msg, `${D.demoRate}${wait}`);
      $("demoStart").textContent = D.demoCta;
      return;
    }
    setMsg(msg, e.message);
  }
}));
on("logout", "click", async () => {
  socialPanel.close();
  closeLive();
  void connectedWallet.disconnect();
  try { await api("POST", "/api/v1/auth/logout"); } catch {}
  location.reload();
});
on("mkWallet", "click", busy($("mkWallet") as HTMLButtonElement, S.creating, async () => {
  try { await api("POST", "/api/v1/wallets"); await refresh(); addMsg("bot", S.walletCreated); }
  catch (e: any) { addMsg("err", e.message); }
}));
on("dep", "click", busy($("dep") as HTMLButtonElement, S.loading, async () => {
  try {
    const ws = await api("GET", "/api/v1/wallets");
    const w = ws.items.find((x: any) => x.mode === "paper");
    if (!w) throw new Error(S.needWalletFirst);
    const d = await api("POST", `/api/v1/wallets/${w.id}/deposit`, { amountUsd: Number(($("depAmt") as HTMLInputElement).value) });
    addMsg("bot", S.depositDone(fmtUsd(d.paperUsdc)));
    await refresh();
  } catch (e: any) { addMsg("err", e.message); }
}));
document.querySelectorAll(".quick button").forEach((b) => b.addEventListener("click", () => {
  const amt = b.getAttribute("data-amt");
  const sym = portfolio?.positions?.[0]?.symbol || "SPYx";
  const input = $("msg") as HTMLTextAreaElement;
  input.value = orderText(Number(amt), NAMES[sym]);
  input.focus();
}));

renderTicker(null);
renderPortfolio(null);
renderHistory([]);
api("GET", "/api/v1/me")
  .then((j) => { csrf = j.csrfToken; showApp(j.email, j.demo, j.paperPlanVersion); })
  .catch(() => {});
fetch(API + "/health").then((r) => r.json()).then((h) => {
  if (!h.demoModeEnabled) return;
  $("demoStart").textContent = D.demoCta; $("demoHint").textContent = D.demoCtaHint; $("demoBox").classList.remove("hidden");
}).catch(() => {});
