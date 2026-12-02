import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { JSDOM } from "jsdom";
import { mountSocialPanel, type Profile, type Proposal, type SocialGateway, type SocialStrings } from "../src/social.ts";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const NOTICE = "límite provisional de USD 15, revisar antes de abrir al público";
const NOW = Date.parse("2026-12-02T15:00:00.000Z");

const strings: SocialStrings = {
  loading: "Cargando…", loadError: "No pude leer tus datos.", expired: "Tu sesión venció.", actionFailed: "No se pudo completar.",
  notFound: "No encontramos ese perfil.", unavailable: "No disponible.", paperBadge: "PAPER · sin dinero real", limitNotice: NOTICE,
  needHandleAccount: "Esta función necesita una cuenta con handle.",
  errors: { FOLLOW_REQUIRES_PUBLIC: "Sólo perfiles públicos.", COPY_CAP_EXCEEDED: "El tope supera tu límite.", RATE_LIMITED: "Demasiadas solicitudes." },
  visibilitySaved: "Visibilidad guardada.", relationship: (v) => "Rel:" + v, counts: (f, s) => f + " amigos, " + s + " seguidores",
  profileLine: (n, h, v) => n + " (@" + h + ") " + v, portfolioHidden: "Montos ocultos.", portfolioTotal: (u) => "Total US$ " + u,
  portfolioPct: (p) => "Resultado " + p + "%", noPositions: "Sin posiciones.", friendSent: "Solicitud enviada.", followed: "Seguís.",
  unfollowed: "Dejaste de seguir.", copyStarted: "Copy activo.", copyStopped: "Copy detenido.", invalidHandle: "Handle inválido.", invalidCap: "Tope inválido.",
  requestLine: (n, h) => n + " (@" + h + ")",
  requestsEmpty: "No tenés solicitudes pendientes.",
  accept: "Aceptar",
  decline: "Rechazar",
  requestAccepted: "Solicitud aceptada.",
  proposalLine: (l, s, sym, u) => "@" + l + " " + s + " " + sym + " US$ " + u, proposalExpires: (t) => "Vence en " + t, proposalExpired: "Venció.",
  proposalsEmpty: "Sin propuestas.", proposalDone: "Ejecutada en paper.", proposalRejected: "Rechazada.", proposalNotPaper: "No es paper.",
  proposalFailed: "No se ejecutó.", confirm: "Confirmar", reject: "Rechazar",
};

const dino: Profile = { handle: "dino", displayName: "Dino", visibility: "public", relationship: "friend", hideAmounts: true, friendsCount: 3, followersCount: 1 };
const proposal = (over: Partial<Proposal> = {}): Proposal => ({
  id: "cp_01", confirmationId: "c_90", leaderHandle: "dino", symbol: "SPYx", side: "buy", amountUsd: 4,
  expiresAt: new Date(NOW + 60000).toISOString(), state: "pending_confirmation", ...over,
});

const base = (over: Partial<SocialGateway> = {}): SocialGateway => ({
  setVisibility: async (i) => i,
  lookup: async () => dino,
  portfolio: async () => ({ visibility: "friends", hideAmounts: true, totalUsd: null, totalPct: 12.4, positions: [{ symbol: "SPYx", weightPct: 62.1 }, { symbol: "USDC", weightPct: 37.9 }] }),
  friendRequest: async () => {},
  follow: async () => {},
  copy: async () => {},
  proposals: async () => [proposal()],
  visibility: async () => ({ portfolio: "friends", hideAmounts: true }),
  requests: async () => [],
  decideRequest: async () => {},
  decide: async () => ({ status: "executed" }),
  ...over,
});

const flush = () => new Promise((r) => setTimeout(r, 0));
const mounted: { close: () => void }[] = [];
after(() => mounted.forEach((p) => p.close()));

function fixture(gateway: SocialGateway = base()) {
  const { window } = new JSDOM(html, { url: "https://onda.test/" });
  const find = <T extends HTMLElement = HTMLElement>(id: string) => window.document.getElementById(id)! as T;
  const panel = mountSocialPanel(find("appShell"), strings, gateway, () => NOW);
  mounted.push(panel);
  const settle = async () => { for (let i = 0; i < 5; i++) await flush(); };
  const lookup = async (handle = "dino") => {
    find("socialTabPeople").click();
    find<HTMLInputElement>("socialHandle").value = handle;
    find<HTMLFormElement>("socialLookupForm").requestSubmit();
    await settle();
  };
  return { find, panel, settle, lookup, doc: window.document };
}

test("la visibilidad arranca en privada con montos ocultos y el modo PAPER visible", async () => {
  const { find, panel } = fixture();
  panel.show();
  assert.equal(find<HTMLSelectElement>("socialVisibility").value, "private");
  assert.equal(find<HTMLInputElement>("socialHideAmounts").checked, true);
  assert.equal(find("socialMode").textContent, "PAPER · sin dinero real");
});

test("guardar la visibilidad envía lo elegido y refleja lo que devuelve el servidor", async () => {
  const calls: any[] = [];
  const { find, panel, settle } = fixture(base({ setVisibility: async (i) => { calls.push(i); return { portfolio: "friends", hideAmounts: false }; } }));
  panel.show();
  find<HTMLSelectElement>("socialVisibility").value = "public";
  find<HTMLInputElement>("socialHideAmounts").checked = false;
  find<HTMLFormElement>("socialVisForm").requestSubmit();
  await settle();
  assert.deepEqual(calls, [{ portfolio: "public", hideAmounts: false }]);
  assert.equal(find<HTMLSelectElement>("socialVisibility").value, "friends");
  assert.equal(find("socialMsg").textContent, "Visibilidad guardada.");
});

test("buscar valida el handle y un perfil inexistente, privado o bloqueado se ve igual", async () => {
  let lookups = 0;
  const { find, panel, lookup } = fixture(base({ lookup: async () => { lookups++; throw Object.assign(new Error("Not found"), { code: "PROFILE_NOT_FOUND", status: 404 }); } }));
  panel.show();
  await lookup("a");
  assert.equal(find("socialMsg").textContent, "Handle inválido.");
  assert.equal(lookups, 0);
  await lookup("@Dino");
  assert.equal(lookups, 1);
  assert.equal(find("socialMsg").textContent, "No encontramos ese perfil.");
  assert.equal(find("socialProfile").hidden, true);
});

test("un perfil encontrado muestra relación y conteos, y seguir sólo se habilita en perfiles públicos", async () => {
  const pub = fixture();
  pub.panel.show();
  await pub.lookup();
  assert.equal(pub.find("socialProfile").hidden, false);
  assert.match(pub.find("socialProfileLine").textContent!, /Dino \(@dino\) public/);
  assert.match(pub.find("socialProfileMeta").textContent!, /Rel:friend · 3 amigos, 1 seguidores/);
  assert.equal(pub.find<HTMLButtonElement>("socialFollow").disabled, false);
  const priv = fixture(base({ lookup: async () => ({ ...dino, visibility: "friends" }) }));
  priv.panel.show();
  await priv.lookup();
  assert.equal(priv.find<HTMLButtonElement>("socialFollow").disabled, true);
});

test("la cartera ajena con montos ocultos sólo muestra porcentajes", async () => {
  const { find, panel, settle, lookup } = fixture();
  panel.show();
  await lookup();
  find("socialShowPortfolio").click();
  await settle();
  const text = find("socialPortfolio").textContent!;
  assert.match(text, /Montos ocultos\./);
  assert.match(text, /SPYx62\.1%/);
  assert.doesNotMatch(text, /US\$/);
});

test("aunque el servidor mande montos, con hideAmounts no se pintan", async () => {
  const { find, panel, settle, lookup } = fixture(base({ portfolio: async () => ({ visibility: "friends", hideAmounts: true, totalUsd: 500, totalPct: 1, positions: [{ symbol: "SPYx", weightPct: 10, valueUsd: 99 }] }) }));
  panel.show();
  await lookup();
  find("socialShowPortfolio").click();
  await settle();
  assert.doesNotMatch(find("socialPortfolio").textContent!, /500|99|US\$/);
});

test("amigos, seguir y copy llaman al gateway con el handle y el tope validado", async () => {
  const calls: string[] = [];
  const { find, panel, settle, lookup } = fixture(base({
    friendRequest: async (h) => { calls.push("friend:" + h); },
    follow: async (h, on) => { calls.push((on ? "follow:" : "unfollow:") + h); },
    copy: async (h, cap) => { calls.push("copy:" + h + ":" + cap); },
  }));
  panel.show();
  await lookup();
  find("socialFriend").click(); await settle();
  find("socialFollow").click(); await settle();
  find("socialUnfollow").click(); await settle();
  find("socialCopyStart").click(); await settle();
  assert.equal(find("socialMsg").textContent, "Tope inválido.");
  find<HTMLInputElement>("socialCap").value = "10";
  find("socialCopyStart").click(); await settle();
  find("socialCopyStop").click(); await settle();
  assert.deepEqual(calls, ["friend:dino", "follow:dino", "unfollow:dino", "copy:dino:10", "copy:dino:null"]);
  assert.equal(find("socialMsg").textContent, "Copy detenido.");
});

test("errores tipados de social se explican en el idioma de la interfaz", async () => {
  const { find, panel, settle, lookup } = fixture(base({
    follow: async () => { throw Object.assign(new Error("raw"), { code: "FOLLOW_REQUIRES_PUBLIC" }); },
    copy: async () => { throw Object.assign(new Error("raw"), { code: "COPY_CAP_EXCEEDED" }); },
    friendRequest: async () => { throw new Error("texto crudo"); },
  }));
  panel.show();
  await lookup();
  find("socialFollow").click(); await settle();
  assert.equal(find("socialMsg").textContent, "Sólo perfiles públicos.");
  find<HTMLInputElement>("socialCap").value = "50";
  find("socialCopyStart").click(); await settle();
  assert.equal(find("socialMsg").textContent, "El tope supera tu límite.");
  find("socialFriend").click(); await settle();
  assert.equal(find("socialMsg").textContent, "No se pudo completar.");
});

test("la bandeja de Copy muestra el aviso exacto del límite y cada propuesta por separado", async () => {
  const { find, panel, settle } = fixture(base({ proposals: async () => [proposal(), proposal({ id: "cp_02", confirmationId: "c_91", symbol: "AAPLx" })] }));
  panel.show();
  find("socialTabCopy").click();
  await settle();
  assert.equal(find("socialCopyNotice").textContent, NOTICE);
  const rows = [...find("socialProposals").querySelectorAll("li")];
  assert.equal(rows.length, 2);
  assert.match(rows[0].textContent!, /@dino buy SPYx US\$ 4/);
  assert.match(rows[0].textContent!, /Vence en 01:00/);
  assert.equal(find("socialProposals").querySelectorAll("button[data-action=confirm]").length, 2, "un botón de confirmar por propuesta y ninguno global");
});

test("confirmar una propuesta decide sólo esa y deja las otras", async () => {
  const decided: string[] = [];
  const { find, panel, settle } = fixture(base({
    proposals: async () => [proposal(), proposal({ id: "cp_02", confirmationId: "c_91" })],
    decide: async (p, a) => { decided.push(p.id + ":" + a); return { status: "executed" }; },
  }));
  panel.show();
  find("socialTabCopy").click();
  await settle();
  (find("socialProposals").querySelector("li[data-id=cp_01] button[data-action=confirm]") as HTMLButtonElement).click();
  await settle();
  assert.deepEqual(decided, ["cp_01:confirm"]);
  assert.equal(find("socialMsg").textContent, "Ejecutada en paper.");
  assert.equal(find("socialProposals").querySelectorAll("li").length, 1);
  assert.ok(find("socialProposals").querySelector("li[data-id=cp_02]"));
});

test("rechazar libera la propuesta y doble click no decide dos veces", async () => {
  let decisions = 0;
  const { find, panel, settle } = fixture(base({ decide: async () => { decisions++; return { status: "rejected" }; } }));
  panel.show();
  find("socialTabCopy").click();
  await settle();
  const reject = find("socialProposals").querySelector("button[data-action=reject]") as HTMLButtonElement;
  reject.click();
  reject.click();
  await settle();
  assert.equal(decisions, 1);
  assert.equal(find("socialMsg").textContent, "Rechazada.");
  assert.equal(find("socialProposalsEmpty").hidden, false);
});

test("una propuesta vencida no se puede confirmar", async () => {
  const { find, panel, settle } = fixture(base({ proposals: async () => [proposal({ expiresAt: new Date(NOW - 1000).toISOString() })] }));
  panel.show();
  find("socialTabCopy").click();
  await settle();
  assert.equal((find("socialProposals").querySelector("button[data-action=confirm]") as HTMLButtonElement).disabled, true);
  assert.match(find("socialProposals").textContent!, /Venció\./);
});

test("una propuesta que no es paper avisa y queda para que el usuario la rechace", async () => {
  const { find, panel, settle } = fixture(base({ decide: async () => { throw Object.assign(new Error("x"), { code: "NOT_PAPER" }); } }));
  panel.show();
  find("socialTabCopy").click();
  await settle();
  (find("socialProposals").querySelector("button[data-action=confirm]") as HTMLButtonElement).click();
  await settle();
  assert.equal(find("socialMsg").textContent, "No es paper.");
  assert.equal(find("socialProposals").querySelectorAll("li").length, 1);
});

test("bandeja vacía, error de carga y sesión vencida", async () => {
  const none = fixture(base({ proposals: async () => [] }));
  none.panel.show();
  none.find("socialTabCopy").click();
  await none.settle();
  assert.equal(none.find("socialProposalsEmpty").hidden, false);
  const broken = fixture(base({ proposals: async () => { throw new Error("boom"); } }));
  broken.panel.show();
  broken.find("socialTabCopy").click();
  await broken.settle();
  assert.equal(broken.find("socialMsg").textContent, "No pude leer tus datos.");
  const out = fixture(base({ proposals: async () => { throw Object.assign(new Error("401"), { code: "UNAUTHORIZED" }); } }));
  out.panel.show();
  out.find("socialTabCopy").click();
  await out.settle();
  assert.equal(out.find("socialMsg").textContent, "Tu sesión venció.");
});

test("las pestañas responden al teclado y Escape cierra devolviendo el foco", async () => {
  const { find, panel, settle, doc } = fixture();
  const trigger = find<HTMLButtonElement>("socialBtn");
  trigger.classList.remove("hidden");
  trigger.focus();
  trigger.click();
  await settle();
  assert.equal(doc.querySelector(".main")!.hasAttribute("inert"), true);
  find("socialTabVis").dispatchEvent(new (doc.defaultView as any).KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
  assert.equal(find("socialViewPeople").hidden, false);
  assert.equal(find("socialTabPeople").getAttribute("aria-selected"), "true");
  doc.dispatchEvent(new (doc.defaultView as any).KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  assert.equal(find("socialPanel").classList.contains("hidden"), true);
  assert.equal(doc.querySelector(".main")!.hasAttribute("inert"), false);
  assert.equal(doc.activeElement, trigger);
  assert.equal(find<HTMLInputElement>("socialHandle").value, "");
});

test("Social no firma, no toca Privy y no pinta direcciones on-chain", () => {
  const source = readFileSync(new URL("../src/social.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /signMessage|signTransaction|useSign|ondaWalletBridge|@privy-io/);
  assert.doesNotMatch(source, /walletAddress|address/i);
});

test("el copy de Social no promete retornos", () => {
  const i18n = readFileSync(new URL("../src/i18n.ts", import.meta.url), "utf8");
  const lines = i18n.split("\n").filter((l) => /social[A-Z]\w*:/.test(l));
  assert.ok(lines.length > 10);
  for (const line of lines) assert.doesNotMatch(line, /ganancia|rendimiento garantizado|profit|guaranteed return/i, line);
});

const openCopy = async (gateway: SocialGateway) => {
  const f = fixture(gateway);
  f.panel.show();
  f.find("socialTabCopy").click();
  await f.settle();
  return f;
};
const confirmBtn = (f: ReturnType<typeof fixture>) => f.find("socialProposals").querySelector("button[data-action=confirm]") as HTMLButtonElement;

test("sin confirmationId o fuera de pending_confirmation no se puede confirmar", async () => {
  const noId = await openCopy(base({ proposals: async () => [proposal({ confirmationId: "" })] }));
  assert.equal(confirmBtn(noId).disabled, true);
  const done = await openCopy(base({ proposals: async () => [proposal({ state: "executed" })] }));
  assert.equal(confirmBtn(done).disabled, true);
});

test("el contador avanza sin recrear los botones", async () => {
  let clock = NOW;
  const { window } = new JSDOM(html, { url: "https://onda.test/" });
  const find = (id: string) => window.document.getElementById(id)!;
  const panel = mountSocialPanel(find("appShell"), strings, base(), () => clock);
  mounted.push(panel);
  panel.show();
  find("socialTabCopy").click();
  for (let i = 0; i < 5; i++) await flush();
  const before = find("socialProposals").querySelector("button[data-action=confirm]");
  clock = NOW + 30000;
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal(find("socialProposals").querySelector("button[data-action=confirm]"), before);
  assert.match(find("socialProposals").textContent!, /Vence en 00:30/);
});

test("una cartera sin hideAmounts no pinta montos", async () => {
  const f = fixture(base({ portfolio: async () => ({ visibility: "friends", hideAmounts: undefined as any, totalUsd: 999, totalPct: 1, positions: [{ symbol: "SPYx", weightPct: 50, valueUsd: 500 }] }) }));
  f.panel.show();
  await f.lookup();
  f.find("socialShowPortfolio").click();
  await f.settle();
  assert.doesNotMatch(f.find("socialPortfolio").textContent!, /999|500/);
});

test("un 401 con cualquier código muestra sesión vencida", async () => {
  const f = fixture(base({ lookup: async () => { throw Object.assign(new Error("x"), { status: 401, code: "OTHER" }); } }));
  f.panel.show();
  await f.lookup();
  assert.equal(f.find("socialMsg").textContent, "Tu sesión venció.");
});

test("una búsqueda lenta no reabre el perfil en un panel cerrado", async () => {
  const slow: { resolve?: (p: Profile) => void } = {};
  const f = fixture(base({ lookup: () => new Promise<Profile>((r) => { slow.resolve = r; }) }));
  f.panel.show();
  await f.lookup("aaa");
  f.panel.close();
  slow.resolve!(dino);
  await f.settle();
  assert.equal(f.find("socialProfile").hidden, true);
});

test("un tope con notación científica o hexadecimal es inválido", async () => {
  let copied = 0;
  const f = fixture(base({ copy: async () => { copied++; } }));
  f.panel.show();
  await f.lookup();
  for (const v of ["1e3", "0x10"]) {
    f.find<HTMLInputElement>("socialCap").value = v;
    f.find("socialCopyStart").click();
    await f.settle();
  }
  assert.equal(copied, 0);
  assert.equal(f.find("socialMsg").textContent, "Tope inválido.");
});

test("una ruta ausente se avisa como no disponible y no como perfil inexistente", async () => {
  const f = fixture(base({ proposals: async () => { throw Object.assign(new Error("x"), { status: 404, code: "NOT_FOUND" }); } }));
  f.panel.show();
  f.find("socialTabCopy").click();
  await f.settle();
  assert.equal(f.find("socialMsg").textContent, "No disponible.");
});

test("la visibilidad actual se lee del servidor al abrir el panel", async () => {
  const f = fixture(base({ visibility: async () => ({ portfolio: "public", hideAmounts: false } as any) }));
  f.panel.show();
  await f.settle();
  assert.equal(f.find<HTMLSelectElement>("socialVisibility").value, "public");
  assert.equal(f.find<HTMLInputElement>("socialHideAmounts").checked, false);
});

test("sin ruta de visibilidad quedan los valores privados por defecto", async () => {
  const f = fixture(base({ visibility: async () => { throw Object.assign(new Error("x"), { status: 404, code: "NOT_FOUND" }); } }));
  f.panel.show();
  await f.settle();
  assert.equal(f.find<HTMLSelectElement>("socialVisibility").value, "private");
  assert.equal(f.find<HTMLInputElement>("socialHideAmounts").checked, true);
});

test("las solicitudes recibidas se aceptan y se rechazan de a una", async () => {
  const seen: string[] = [];
  const f = fixture(base({
    requests: async () => [{ id: "fr_1", handle: "mati", displayName: "Mati" }, { id: "fr_2", handle: "lu", displayName: "Lu" }],
    decideRequest: async (id, action) => { seen.push(id + ":" + action); },
  }));
  f.panel.show();
  f.find("socialTabPeople").click();
  await f.settle();
  const rows = f.find("socialRequests").querySelectorAll("li");
  assert.equal(rows.length, 2);
  (rows[0].querySelector("button[data-action=accept]") as HTMLButtonElement).click();
  await f.settle();
  assert.deepEqual(seen, ["fr_1:accept"]);
  assert.equal(f.find("socialRequests").querySelectorAll("li").length, 1);
  (f.find("socialRequests").querySelector("button[data-action=decline]") as HTMLButtonElement).click();
  await f.settle();
  assert.deepEqual(seen, ["fr_1:accept", "fr_2:decline"]);
});

test("una propuesta en estado pending también se puede confirmar", async () => {
  const f = await openCopy(base({ proposals: async () => [proposal({ state: "pending" })] }));
  assert.equal(confirmBtn(f).disabled, false);
});

test("una solicitud ya resuelta en otro lado desaparece de la bandeja", async () => {
  const f = fixture(base({
    requests: async () => [{ id: "fr_9", handle: "lu", displayName: "Lu" }],
    decideRequest: async () => { throw Object.assign(new Error("x"), { status: 409, code: "ALREADY_DECIDED" }); },
  }));
  f.panel.show();
  f.find("socialTabPeople").click();
  await f.settle();
  (f.find("socialRequests").querySelector("button[data-action=accept]") as HTMLButtonElement).click();
  await f.settle();
  assert.equal(f.find("socialRequests").querySelectorAll("li").length, 0);
});

test("una cuenta sin handle explica que Social necesita handle y no deja el formulario muerto", async () => {
  const { find, panel, settle } = fixture(base({ account: async () => ({ handle: null, demo: true }) }));
  panel.show();
  await settle();
  assert.equal(find("socialMsg").textContent, strings.needHandleAccount);
  assert.equal(find<HTMLInputElement>("socialHandle").disabled, true);
});

test("una cuenta con handle mantiene el buscador habilitado y sin aviso", async () => {
  const { find, panel, settle } = fixture(base({ account: async () => ({ handle: "ana", demo: false }) }));
  panel.show();
  await settle();
  assert.equal(find("socialMsg").textContent, "");
  assert.equal(find<HTMLInputElement>("socialHandle").disabled, false);
});
