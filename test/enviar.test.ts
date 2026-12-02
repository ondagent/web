import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { JSDOM } from "jsdom";
import { fromAtomic, mountSendPanel, toAtomic, type SendGateway, type SendPreview, type SendStrings } from "../src/enviar.ts";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const NOTICE = "límite provisional de USD 15, revisar antes de abrir al público";
const ME = "9xQeWvG816bUx9EPa2r5yY8o1uYb2qVYV6cR7oQx4ZsA";
const TO = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const NOW = Date.parse("2026-12-01T15:40:00.000Z");

const strings: SendStrings = {
  loading: "Cargando…", loadError: "No pude leer tu wallet.", expired: "Tu sesión venció.", unavailable: "El envío todavía no está disponible.",
  actionFailed: "No se pudo completar.", invalidAddress: "Dirección inválida.", invalidAmount: "Monto inválido.",
  limitNotice: NOTICE, limitExceeded: (u, d) => "Supera tu límite: usaste " + u + " de " + d + " USD.",
  needDevnetWallet: "Esta función necesita una wallet devnet.",
  errors: { LIMIT_EXCEEDED: "Supera tu límite de hoy.", DESTINATION_COOLING_DOWN: "Destino en enfriamiento.", INSUFFICIENT_SOL_FOR_GAS: "Sin SOL para la comisión.", DESTINATION_NOT_ALLOWED: "Destino no permitido." },
  networkLabel: (n) => (n === "devnet" ? "DEVNET" : n), newAddress: "Dirección nueva: verificá cada carácter.", knownAddress: "Destino conocido.",
  cooldown: (t) => "Enfriamiento: " + t, expiresIn: (t) => "Vence en " + t, previewExpired: "Venció.",
  amountLabel: "Monto", feeLabel: "Comisión de red", totalLabel: "Total", afterLabel: (s) => "Saldo " + s + " después",
  insufficient: "No alcanza el saldo.", noGas: "Sin SOL no se paga la comisión.", signing: "Esperando tu firma…",
  uncertain: "Salió y espera finalidad.", done: "Envío confirmado.", explorer: "Ver en el explorador",
  balanceLabel: (s, a) => (a ? "Saldo " + s + ": " + a : s),
};

const preview = (over: Partial<SendPreview> = {}): SendPreview => ({
  id: "c_01", to: TO, toLabel: null, mint: "USDC", amountAtomic: "2500000", amountUsd: 2.5,
  fee: { lamports: 5000, sol: 0.000005 },
  destination: { known: false, coolingDown: false, availableAt: null },
  limits: { dailyUsd: 15, usedTodayUsd: 2.5, remainingTodayUsd: 12.5 },
  expiresAt: "2026-12-01T15:45:00.000Z", ...over,
});

const echo = (over: Partial<SendPreview> = {}): SendGateway["prepare"] => async (i) => preview({ to: i.to, mint: i.mint, amountAtomic: i.amountAtomic, ...over });

const base = (over: Partial<SendGateway> = {}): SendGateway => ({
  load: async () => ({ address: ME, network: "devnet", balances: [{ symbol: "SOL", amountAtomic: "2000000000", uiAmount: 2 }, { symbol: "USDC", amountAtomic: "12000000", uiAmount: 12 }] }),
  prepare: echo(),
  confirm: async () => ({ status: "executed", receipt: { explorerUrl: "https://explorer.solana.com/tx/5j7s6?cluster=devnet" } }),
  cancel: async () => {},
  ...over,
});

const flush = () => new Promise((r) => setTimeout(r, 0));

const mounted: { close: () => void }[] = [];
after(() => mounted.forEach((p) => p.close()));

function fixture(gateway: SendGateway = base()) {
  const { window } = new JSDOM(html, { url: "https://onda.test/" });
  const find = <T extends HTMLElement = HTMLElement>(id: string) => window.document.getElementById(id)! as T;
  const panel = mountSendPanel(find("appShell"), strings, gateway, () => NOW);
  mounted.push(panel);
  const settle = async () => { for (let i = 0; i < 4; i++) await flush(); };
  const fill = (to: string, amount: string, mint = "USDC") => {
    find<HTMLInputElement>("sendTo").value = to;
    find<HTMLInputElement>("sendAmount").value = amount;
    find<HTMLSelectElement>("sendMint").value = mint;
  };
  const review = async () => { find<HTMLFormElement>("sendForm").requestSubmit(); await settle(); };
  return { find, panel, settle, fill, review, doc: window.document };
}

test("los montos se convierten a unidades atómicas sin perder decimales", () => {
  assert.equal(toAtomic("2.5", 6), "2500000");
  assert.equal(toAtomic("0,000005", 9), "5000");
  assert.equal(toAtomic("0.0000001", 6), null, "más decimales que el activo");
  assert.equal(toAtomic("0", 6), null);
  assert.equal(toAtomic("-1", 6), null);
  assert.equal(toAtomic("abc", 6), null);
  assert.equal(fromAtomic(12000000n, 6), "12");
  assert.equal(fromAtomic(-1500n, 9), "-0.0000015");
});

test("el formulario muestra el aviso exacto del límite y el saldo del activo", async () => {
  const { find, panel, settle } = fixture();
  panel.show();
  await settle();
  assert.equal(find("sendLimitNotice").textContent, NOTICE);
  assert.equal(find("sendForm").hidden, false);
  assert.equal(find("sendNet").textContent, "DEVNET");
  assert.equal(find("sendBalance").textContent, "Saldo USDC: 12 USDC");
});

test("la vista previa muestra comisión, total y saldo resultante, y destaca la dirección nueva", async () => {
  const calls: any[] = [];
  const { find, panel, settle, fill, review } = fixture(base({ prepare: async (i) => { calls.push(i); return echo()(i); } }));
  panel.show();
  await settle();
  fill(TO, "2.5");
  await review();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].amountAtomic, "2500000");
  assert.equal(calls[0].mint, "USDC");
  assert.match(calls[0].transferId, /^[0-9a-f-]{36}$/);
  assert.equal(find("sendPreview").hidden, false);
  const text = find("sendRows").textContent!;
  assert.match(text, /Comisión de red0\.000005 SOL/);
  assert.match(text, /Total2\.5 USDC \+ 0\.000005 SOL/);
  assert.match(text, /Saldo USDC después9\.5 USDC/);
  assert.match(text, /Saldo SOL después1\.999995 SOL/);
  assert.equal(find("sendToText").textContent, TO);
  assert.equal(find("sendNewAddr").textContent, "Dirección nueva: verificá cada carácter.");
  assert.equal(find("sendNewAddr").classList.contains("wallet-warning"), true);
  assert.match(find("sendExpires").textContent!, /Vence en 05:00/);
  assert.equal(find<HTMLButtonElement>("sendConfirm").disabled, false);
});

test("un destino en enfriamiento muestra la cuenta regresiva y no deja firmar", async () => {
  const p = preview({ destination: { known: false, coolingDown: true, availableAt: "2026-12-01T17:40:00.000Z" } });
  const { find, panel, settle, fill, review } = fixture(base({ prepare: echo({ destination: p.destination }) }));
  panel.show();
  await settle();
  fill(TO, "1");
  await review();
  assert.equal(find("sendCooldown").hidden, false);
  assert.equal(find("sendCooldown").textContent, "Enfriamiento: 2:00:00");
  assert.equal(find<HTMLButtonElement>("sendConfirm").disabled, true);
});

test("una vista previa vencida no se puede firmar", async () => {
  const { find, panel, settle, fill, review } = fixture(base({ prepare: echo({ expiresAt: "2026-12-01T15:39:00.000Z" }) }));
  panel.show();
  await settle();
  fill(TO, "1");
  await review();
  assert.equal(find("sendExpires").textContent, "Venció.");
  assert.equal(find<HTMLButtonElement>("sendConfirm").disabled, true);
});

test("sin SOL para la comisión o sin saldo suficiente el envío queda bloqueado", async () => {
  const noGas = fixture(base({ load: async () => ({ address: ME, network: "devnet", balances: [{ symbol: "SOL", amountAtomic: "0", uiAmount: 0 }, { symbol: "USDC", amountAtomic: "12000000", uiAmount: 12 }] }) }));
  noGas.panel.show();
  await noGas.settle();
  noGas.fill(TO, "1");
  await noGas.review();
  assert.equal(noGas.find("sendWarn").textContent, "Sin SOL no se paga la comisión.");
  assert.equal(noGas.find<HTMLButtonElement>("sendConfirm").disabled, true);

  const poor = fixture(base({ prepare: echo() }));
  poor.panel.show();
  await poor.settle();
  poor.fill(TO, "50");
  await poor.review();
  assert.equal(poor.find("sendWarn").textContent, "No alcanza el saldo.");
  assert.equal(poor.find<HTMLButtonElement>("sendConfirm").disabled, true);
});

test("LIMIT_EXCEEDED explica cuánto usaste y deja visible el aviso", async () => {
  const err = Object.assign(new Error("x"), { code: "LIMIT_EXCEEDED", details: { dailyUsd: 15, usedTodayUsd: 14.5 } });
  const { find, panel, settle, fill, review } = fixture(base({ prepare: async () => { throw err; } }));
  panel.show();
  await settle();
  fill(TO, "5");
  await review();
  assert.equal(find("sendMsg").textContent, "Supera tu límite: usaste 14.5 de 15 USD.");
  assert.equal(find("sendLimitNotice").textContent, NOTICE);
  assert.equal(find("sendPreview").hidden, true);
});

test("errores del backend: código conocido, sesión vencida, ruta aún no servida y genérico", async () => {
  const run = async (e: any) => {
    const f = fixture(base({ prepare: async () => { throw e; } }));
    f.panel.show();
    await f.settle();
    f.fill(TO, "1");
    await f.review();
    return f.find("sendMsg").textContent;
  };
  assert.equal(await run(Object.assign(new Error("raw"), { code: "DESTINATION_COOLING_DOWN" })), "Destino en enfriamiento.");
  assert.equal(await run(Object.assign(new Error("raw"), { code: "UNAUTHORIZED" })), "Tu sesión venció.");
  assert.equal(await run(Object.assign(new Error("Not Found"), { status: 404 })), "El envío todavía no está disponible.");
  assert.equal(await run(new Error("texto crudo del backend")), "No se pudo completar.");
});

test("una dirección o un monto inválidos no llegan al backend", async () => {
  let prepared = 0;
  const { find, panel, settle, fill, review } = fixture(base({ prepare: async () => { prepared++; return preview(); } }));
  panel.show();
  await settle();
  fill("no-es-una-direccion", "1");
  await review();
  assert.equal(find("sendMsg").textContent, "Dirección inválida.");
  fill(TO, "0");
  await review();
  assert.equal(find("sendMsg").textContent, "Monto inválido.");
  fill(ME, "1");
  await review();
  assert.equal(find("sendMsg").textContent, "Destino no permitido.", "no se envía a la propia wallet");
  assert.equal(prepared, 0);
});

test("confirmar firma una sola vez y muestra el comprobante", async () => {
  let confirms = 0;
  const { find, panel, settle, fill, review } = fixture(base({ confirm: async () => { confirms++; return { status: "executed", receipt: { explorerUrl: "https://explorer.solana.com/tx/5j7s6?cluster=devnet" } }; } }));
  panel.show();
  await settle();
  fill(TO, "2.5");
  await review();
  find("sendConfirm").click();
  find("sendConfirm").click();
  await settle();
  assert.equal(confirms, 1);
  assert.equal(find("sendDone").hidden, false);
  assert.equal(find("sendDoneText").textContent, "Envío confirmado.");
  assert.equal(find<HTMLAnchorElement>("sendDoneLink").href, "https://explorer.solana.com/tx/5j7s6?cluster=devnet");
});

test("un estado incierto se muestra tal cual y no ofrece reenviar", async () => {
  const { find, panel, settle, fill, review } = fixture(base({ confirm: async () => ({ status: "executing", message: "Esperando finalidad, no lo reenvío.", receipt: { signature: "5j7s" } }) }));
  panel.show();
  await settle();
  fill(TO, "2.5");
  await review();
  find("sendConfirm").click();
  await settle();
  assert.equal(find("sendDoneText").textContent, "Esperando finalidad, no lo reenvío.");
  assert.equal(find("sendPreview").hidden, true);
  assert.equal(find("sendForm").hidden, true);
  assert.equal(find("sendDoneLink").hidden, true);
});

test("cancelar o cerrar con un envío armado lo rechaza en el backend", async () => {
  const cancelled: string[] = [];
  const { find, panel, settle, fill, review } = fixture(base({ cancel: async (id) => { cancelled.push(id); } }));
  panel.show();
  await settle();
  fill(TO, "1");
  await review();
  find("sendCancel").click();
  assert.deepEqual(cancelled, ["c_01"]);
  assert.equal(find("sendForm").hidden, false);
  await review();
  panel.close();
  assert.deepEqual(cancelled, ["c_01", "c_01"]);
  assert.equal(find("sendPanel").classList.contains("hidden"), true);
});

test("sin wallet vinculada no se puede revisar un envío; una sesión vencida no ofrece reintentar", async () => {
  const none = fixture(base({ load: async () => ({ address: null, network: "devnet", balances: null }) }));
  none.panel.show();
  await none.settle();
  assert.equal(none.find<HTMLButtonElement>("sendReview").disabled, true);

  const out = fixture(base({ load: async () => { throw Object.assign(new Error("401"), { code: "UNAUTHORIZED" }); } }));
  out.panel.show();
  await out.settle();
  assert.equal(out.find("sendMsg").textContent, "Tu sesión venció.");
  assert.equal(out.find("sendRetry").classList.contains("hidden"), true);

  const broken = fixture(base({ load: async () => { throw new Error("boom"); } }));
  broken.panel.show();
  await broken.settle();
  assert.equal(broken.find("sendMsg").textContent, "No pude leer tu wallet.");
  assert.equal(broken.find("sendRetry").classList.contains("hidden"), false);
});

test("Escape cierra, devuelve el foco y deja el fondo activo", async () => {
  const { find, panel, settle, doc } = fixture();
  const trigger = find<HTMLButtonElement>("sendBtn");
  trigger.classList.remove("hidden");
  trigger.focus();
  trigger.click();
  await settle();
  assert.equal(doc.querySelector(".main")!.hasAttribute("inert"), true);
  doc.dispatchEvent(new (doc.defaultView as any).KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  assert.equal(find("sendPanel").classList.contains("hidden"), true);
  assert.equal(doc.querySelector(".main")!.hasAttribute("inert"), false);
  assert.equal(doc.activeElement, trigger);
  assert.equal(find<HTMLInputElement>("sendTo").value, "");
});

test("tras un fallo de confirm no queda un botón para firmar de nuevo", async () => {
  let confirms = 0;
  const { find, panel, settle, fill, review } = fixture(base({ confirm: async () => { confirms++; throw new Error("modal cancelado"); } }));
  panel.show();
  await settle();
  fill(TO, "1");
  await review();
  find("sendConfirm").click();
  await settle();
  assert.equal(find("sendPreview").hidden, true);
  assert.equal(find("sendForm").hidden, false);
  assert.equal(find("sendMsg").textContent, "No se pudo completar.");
  find("sendConfirm").click();
  await settle();
  assert.equal(confirms, 1);
});

test("un fallo después de firmar es estado incierto: sin reintento ni rechazo", async () => {
  const cancelled: string[] = [];
  const { find, panel, settle, fill, review } = fixture(base({
    confirm: async () => { throw Object.assign(new Error("timeout"), { uncertain: true }); },
    cancel: async (id) => { cancelled.push(id); },
  }));
  panel.show();
  await settle();
  fill(TO, "1");
  await review();
  find("sendConfirm").click();
  await settle();
  assert.equal(find("sendDone").hidden, false);
  assert.equal(find("sendDoneText").textContent, "Salió y espera finalidad.");
  find("sendDoneClose").click();
  assert.deepEqual(cancelled, [], "no se rechaza una confirmación que puede estar ejecutándose");
});

test("cada envío nuevo usa su propio transferId", async () => {
  const ids: string[] = [];
  const { find, panel, settle, fill, review } = fixture(base({ prepare: async (i) => { ids.push(i.transferId); return echo()(i); } }));
  panel.show();
  await settle();
  fill(TO, "1");
  await review();
  find("sendCancel").click();
  fill(TO, "2.5");
  await review();
  panel.close();
  panel.show();
  await settle();
  fill(TO, "2.5");
  await review();
  assert.equal(new Set(ids).size, 3);
});

test("una vista previa que no coincide con lo pedido se rechaza", async () => {
  const cancelled: string[] = [];
  const { find, panel, settle, fill, review } = fixture(base({
    prepare: async () => preview({ amountAtomic: "9000000" }),
    cancel: async (id) => { cancelled.push(id); },
  }));
  panel.show();
  await settle();
  fill(TO, "2.5");
  await review();
  assert.equal(find("sendPreview").hidden, true);
  assert.equal(find("sendMsg").textContent, "No se pudo completar.");
  assert.deepEqual(cancelled, ["c_01"]);
});

test("LIMIT_EXCEEDED sin detalles cae al mensaje genérico del límite", async () => {
  const { find, panel, settle, fill, review } = fixture(base({ prepare: async () => { throw Object.assign(new Error("x"), { code: "LIMIT_EXCEEDED" }); } }));
  panel.show();
  await settle();
  fill(TO, "5");
  await review();
  assert.equal(find("sendMsg").textContent, "Supera tu límite de hoy.");
});

test("Escape durante la preparación cierra y no deja atrapado al usuario", async () => {
  let release: (p: SendPreview) => void = () => {};
  const cancelled: string[] = [];
  const { find, panel, settle, fill, review } = fixture(base({
    prepare: () => new Promise<SendPreview>((r) => { release = r; }),
    cancel: async (id) => { cancelled.push(id); },
  }));
  panel.show();
  await settle();
  fill(TO, "1");
  find<HTMLFormElement>("sendForm").requestSubmit();
  await settle();
  panel.close();
  assert.equal(find("sendPanel").classList.contains("hidden"), true);
  release(preview());
  await settle();
  assert.deepEqual(cancelled, ["c_01"], "la confirmación que llega tarde se rechaza");
  assert.equal(find("sendPreview").hidden, true);
});

test("Enviar no firma ni toca hooks de Privy: sólo pide la firma al gateway", () => {
  const source = readFileSync(new URL("../src/enviar.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /signMessage|signTransaction|useSign|ondaWalletBridge|@privy-io/);
});

test("sin wallet devnet el panel dice qué falta en vez de dejar Revisar muerto", async () => {
  const { find, panel, settle } = fixture(base({ load: async () => ({ address: null, network: null, balances: null }) }));
  panel.show();
  await settle();
  assert.equal(find<HTMLButtonElement>("sendReview").disabled, true);
  assert.equal(find("sendMsg").textContent, strings.needDevnetWallet);
});
