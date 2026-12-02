import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { mountWalletPanel, type ReceiveInfo, type WalletGateway, type WalletState, type WalletStrings } from "../src/mi-wallet.ts";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

const strings: WalletStrings = {
  loading: "Cargando wallet…", error: "No pude leer tu wallet.", expired: "Tu sesión venció.",
  bind: "Vincular wallet devnet", binding: "Vinculando…", bindUnavailable: "La vinculación todavía no está disponible en este entorno.",
  copy: "Copiar dirección", copied: "Dirección copiada",
  noBalances: "Sin saldos todavía.", balancesSimulated: "Saldo no disponible en modo simulado.", noGas: "Esta wallet no tiene SOL: sin SOL no puede pagar el gas de un envío.",
  actionFailed: "No se pudo completar.", needDevnetWallet: "Esta función necesita una wallet devnet.", networkLabel: (n) => (n === "devnet" ? "Devnet" : "Mainnet"),
};

const ADDRESS = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const wallet = { id: "w_01", address: ADDRESS, network: "devnet", provider: "privy", custody: "non-custodial" as const };
const flush = () => new Promise((r) => setTimeout(r, 0));

const receive = (over: Partial<ReceiveInfo> = {}): ReceiveInfo => ({
  address: ADDRESS, network: "devnet",
  mints: [{ symbol: "USDC", decimals: 6 }, { symbol: "SOL", decimals: 9 }],
  guide: { title: "Cómo depositar", steps: ["Copiá la dirección", "Elegí la red devnet", "Enviá sólo USDC o SOL"], warning: "Si enviás otra red, los fondos se pierden." },
  faucet: { available: true, instructions: "Pedí SOL y USDC de prueba en el faucet de devnet.", url: null },
  ...over,
});

const bound = (over: Partial<WalletState> = {}): WalletState => ({
  wallet, network: "devnet",
  balances: [{ symbol: "USDC", uiAmount: 12.5 }, { symbol: "SOL", uiAmount: 1 }],
  receive: receive(),
  ...over,
});

const base = (over: Partial<WalletGateway> = {}): WalletGateway => ({
  load: async () => bound(),
  bind: async () => wallet,
  unbind: async () => {},
  ...over,
});

function fixture(gateway: WalletGateway = base()) {
  const dom = new JSDOM(html, { url: "https://onda.test/" });
  const { window } = dom;
  const writes: string[] = [];
  Object.defineProperty(window.navigator, "clipboard", { value: { writeText: async (t: string) => { writes.push(t); } }, configurable: true });
  const find = <T extends HTMLElement = HTMLElement>(id: string) => window.document.getElementById(id)! as T;
  const panel = mountWalletPanel(find("appShell"), strings, gateway);
  const key = (el: HTMLElement, k: string, init: KeyboardEventInit = {}) => {
    el.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, cancelable: true, bubbles: true, ...init }));
  };
  const settle = async () => { await flush(); await flush(); await flush(); };
  return { find, panel, key, settle, writes, doc: window.document };
}

test("sin wallet vinculada el panel queda vacío y no inventa una dirección", async () => {
  const { find, panel, settle } = fixture(base({ load: async () => ({ wallet: null, network: "devnet", balances: null, receive: null }) }));
  panel.show();
  await settle();
  assert.equal(find("walletEmpty").hidden, false);
  assert.equal(find("walletBound").hidden, true);
  assert.equal(find("walletAddressText").textContent, "");
  assert.equal(find("walletAddressQr").childElementCount, 0);
  assert.equal(find("walletPanel").getAttribute("aria-busy"), null);
  assert.equal(find("miWalletNet").textContent, "Devnet");
});

test("con wallet vinculada muestra dirección, QR en ambas pestañas y saldos", async () => {
  const { find, panel, settle } = fixture();
  panel.show();
  await settle();
  assert.equal(find("walletBound").hidden, false);
  assert.equal(find("walletAddressText").textContent, ADDRESS);
  const qr = find("walletAddressQr").querySelector("svg")!;
  assert.ok(qr, "el QR de la dirección se dibuja como SVG");
  assert.equal(qr.getAttribute("aria-label"), `QR de la dirección ${ADDRESS}`);
  assert.ok(qr.querySelector("path")!.getAttribute("d")!.length > 50);
  assert.ok(find("receiveQr").querySelector("svg"), "la pestaña Recibir tiene su propio QR");
  assert.match(find("miWalletBalances").textContent!, /USDC/);
  assert.match(find("miWalletBalances").textContent!, /12\.5/);
  assert.equal(find("walletGasNote").hidden, true);
});

test("sin SOL el panel avisa que no hay gas", async () => {
  const { find, panel, settle } = fixture(base({ load: async () => bound({ balances: [{ symbol: "USDC", uiAmount: 4 }, { symbol: "SOL", uiAmount: 0 }] }) }));
  panel.show();
  await settle();
  assert.equal(find("walletGasNote").hidden, false);
});

test("copiar la dirección escribe el portapapeles y confirma", async () => {
  const { find, panel, settle, writes } = fixture();
  panel.show();
  await settle();
  find<HTMLButtonElement>("walletCopy").dispatchEvent(new (find("walletCopy").ownerDocument.defaultView as any).MouseEvent("click", { bubbles: true }));
  await settle();
  assert.deepEqual(writes, [ADDRESS]);
  assert.equal(find("walletMsg").textContent, "Dirección copiada");
});

test("el faucet sólo aparece en devnet aunque el backend lo marque disponible", async () => {
  const dev = fixture(base({ load: async () => bound({ receive: receive() }) }));
  dev.panel.show();
  await dev.settle();
  assert.equal(dev.find("receiveFaucet").hidden, false);
  assert.match(dev.find("receiveFaucetText").textContent!, /faucet de devnet/);

  const main = fixture(base({ load: async () => bound({ network: "mainnet-beta", wallet: { ...wallet, network: "mainnet-beta" }, receive: receive({ network: "mainnet-beta" }) }) }));
  main.panel.show();
  await main.settle();
  assert.equal(main.find("receiveFaucet").hidden, true);
  assert.equal(main.find("miWalletNet").textContent, "Mainnet");
});

test("el recibo muestra red, mints y la advertencia de red incorrecta", async () => {
  const { find, panel, settle } = fixture();
  panel.show();
  await settle();
  assert.match(find("receiveGuide").textContent!, /Cómo depositar/);
  assert.match(find("receiveGuide").textContent!, /Elegí la red devnet/);
  assert.match(find("receiveGuide").textContent!, /los fondos se pierden/);
  assert.deepEqual([...find("receiveMints").querySelectorAll(".mint-chip")].map((n) => n.textContent), ["USDC", "SOL"]);
  assert.equal(find("receiveAddress").textContent, ADDRESS);
});

test("si el backend todavía no sirve saldos ni recibo, el panel se degrada sin romperse", async () => {
  const { find, panel, settle } = fixture(base({ load: async () => bound({ balances: null, receive: null }) }));
  panel.show();
  await settle();
  assert.equal(find("walletBound").hidden, false, "la wallet sigue visible");
  assert.equal(find("walletAddressText").textContent, ADDRESS);
  assert.match(find("miWalletBalances").textContent!, /Sin saldos todavía/);
  assert.equal(find("walletGasNote").hidden, true);
  assert.equal(find("receiveGuide").childElementCount, 0);
  assert.equal(find("receiveFaucet").hidden, true);
});

test("un fallo de carga ofrece reintentar; una sesión vencida no", async () => {
  const broken = fixture(base({ load: async () => { throw new Error("boom"); } }));
  broken.panel.show();
  await broken.settle();
  assert.equal(broken.find("walletMsg").textContent, "No pude leer tu wallet.");
  assert.equal(broken.find("walletRetry").classList.contains("hidden"), false);

  const expired = fixture(base({ load: async () => { throw Object.assign(new Error("401"), { code: "UNAUTHORIZED" }); } }));
  expired.panel.show();
  await expired.settle();
  assert.equal(expired.find("walletMsg").textContent, "Tu sesión venció.");
  assert.equal(expired.find("walletRetry").classList.contains("hidden"), true);
});

test("vincular sin puente de firma avisa y no inventa la wallet", async () => {
  let loads = 0;
  const { find, panel, settle } = fixture(base({
    load: async () => { loads++; return { wallet: null, network: "devnet", balances: null, receive: null }; },
    bind: async () => { throw Object.assign(new Error("sin puente"), { code: "BRIDGE_UNAVAILABLE" }); },
  }));
  panel.show();
  await settle();
  find<HTMLButtonElement>("walletBind").click();
  await settle();
  assert.equal(find("walletMsg").textContent, "sin puente");
  assert.equal(find("walletBound").hidden, true);
  assert.equal(loads, 1, "no recarga después de un fallo de vinculación");
});

test("desvincular llama al gateway y vuelve al estado vacío", async () => {
  const calls: string[] = [];
  let hasWallet = true;
  const { find, panel, settle } = fixture(base({
    load: async () => (hasWallet ? bound() : { wallet: null, network: "devnet", balances: null, receive: null }),
    unbind: async (id) => { calls.push(id); hasWallet = false; },
  }));
  panel.show();
  await settle();
  find<HTMLButtonElement>("walletUnbind").click();
  await settle();
  assert.deepEqual(calls, ["w_01"]);
  assert.equal(find("walletEmpty").hidden, false);
  assert.equal(find("walletBound").hidden, true);
});

test("las pestañas responden al teclado y Escape cierra devolviendo el foco", async () => {
  const { find, panel, key, settle, doc } = fixture();
  const trigger = find<HTMLButtonElement>("walletBtn");
  trigger.classList.remove("hidden");
  trigger.focus();
  trigger.click();
  await settle();
  assert.equal(find("walletViewReceive").hidden, true);
  key(find("walletTabWallet"), "ArrowRight");
  assert.equal(find("walletViewWallet").hidden, true);
  assert.equal(find("walletViewReceive").hidden, false);
  assert.equal(find("walletTabReceive").getAttribute("aria-selected"), "true");
  assert.equal(find("walletTabReceive").tabIndex, 0);
  key(find("walletTabReceive"), "ArrowLeft");
  assert.equal(find("walletViewWallet").hidden, false);
  key(find("walletTabWallet"), "Escape");
  assert.equal(find("walletPanel").classList.contains("hidden"), true);
  assert.equal(trigger.getAttribute("aria-expanded"), "false");
  assert.equal(doc.querySelector(".main")!.hasAttribute("inert"), false);
  assert.equal(find("walletAddressText").textContent, "", "cerrar limpia la dirección en pantalla");
});

test("el markup no repite ids: Mi Wallet no pisa el panel Phantom existente", () => {
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  assert.deepEqual([...new Set(dup)], []);
  assert.ok(html.includes('id="miWalletNet"') && html.includes('id="miWalletBalances"'), "Mi Wallet usa ids propios");
});

test("una wallet sin dirección reconocible se trata como vacía, no como undefined", async () => {
  const { find, panel, settle } = fixture(base({ load: async () => ({ wallet: { id: "w_02", address: "", network: "devnet" }, network: "devnet", balances: null, receive: null }) }));
  panel.show();
  await settle();
  assert.equal(find("walletEmpty").hidden, false);
  assert.equal(find("walletBound").hidden, true);
  assert.equal(find("walletAddressText").textContent, "");
  assert.equal(find("walletAddressQr").childElementCount, 0);
});

test("si el alta funciona pero el backend todavía no la lista, se muestra lo que se firmó", async () => {
  const { find, panel, settle } = fixture(base({
    load: async () => ({ wallet: null, network: "devnet", balances: null, receive: null }),
    bind: async () => ({ id: "w_09", address: ADDRESS, network: "devnet", provider: "privy" }),
  }));
  panel.show();
  await settle();
  find<HTMLButtonElement>("walletBind").click();
  await settle();
  assert.equal(find("walletBound").hidden, false);
  assert.equal(find("walletAddressText").textContent, ADDRESS);
  assert.ok(find("walletAddressQr").querySelector("svg path"), "el QR sale de la dirección firmada");
  assert.match(find("miWalletBalances").textContent!, /Sin saldos todavía/);
  assert.equal(find("miWalletNet").textContent, "Devnet");
});

test("Recibir se vacía al desvincular y al cerrar: nunca queda una dirección vieja", async () => {
  let hasWallet = true;
  const { find, panel, settle } = fixture(base({
    load: async () => (hasWallet ? bound() : { wallet: null, network: "devnet", balances: null, receive: null }),
    unbind: async () => { hasWallet = false; },
  }));
  panel.show();
  await settle();
  find("walletTabReceive").click();
  assert.equal(find("receiveAddress").textContent, ADDRESS);
  assert.ok(find("receiveQr").querySelector("svg path"));
  find("walletUnbind").click();
  await settle();
  assert.equal(find("receiveAddress").textContent, "");
  assert.equal(find("receiveQr").childElementCount, 0);
  assert.equal(find("receiveGuide").childElementCount, 0);
  assert.equal(find("receiveMints").childElementCount, 0);
  assert.equal(find("receiveFaucet").hidden, true);
  assert.equal(find("walletTabReceive").getAttribute("aria-disabled"), "true", "sin wallet no hay nada que recibir");
});

test("Recibir usa la dirección del endpoint y descarta una malformada", async () => {
  const OTHER = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
  const own = fixture(base({ load: async () => bound({ receive: receive({ address: OTHER }) }) }));
  own.panel.show();
  await own.settle();
  assert.equal(own.find("receiveAddress").textContent, OTHER);
  assert.equal(own.find("walletAddressText").textContent, ADDRESS, "la pestaña Mi wallet conserva la suya");

  const bad = fixture(base({ load: async () => bound({ receive: receive({ address: "no-es-una-direccion" }) }) }));
  bad.panel.show();
  await bad.settle();
  assert.equal(bad.find("receiveAddress").textContent, ADDRESS, "cae a la dirección de la wallet");
});

test("un 404 del alta se explica en español, no con el texto crudo del backend", async () => {
  const { find, panel, settle } = fixture(base({
    load: async () => ({ wallet: null, network: "devnet", balances: null, receive: null }),
    bind: async () => { throw Object.assign(new Error("Not Found"), { status: 404 }); },
  }));
  panel.show();
  await settle();
  find<HTMLButtonElement>("walletBind").click();
  await settle();
  assert.equal(find("walletMsg").textContent, "La vinculación todavía no está disponible en este entorno.");
  assert.equal(find("walletBound").hidden, true);
});

test("recargar no cambia la pestaña que el usuario está mirando", async () => {
  const { find, panel, settle } = fixture();
  panel.show();
  await settle();
  find("walletTabReceive").click();
  assert.equal(find("walletViewReceive").hidden, false);
  find("walletCopy").dispatchEvent(new (find("walletCopy").ownerDocument.defaultView as any).MouseEvent("click", { bubbles: true }));
  await settle();
  find("walletTabReceive").click();
  panel.close();
  panel.show();
  await settle();
  assert.equal(find("walletViewReceive").hidden, false, "la pestaña activa sobrevive a la recarga");
});

test("el faucet ofrece su enlace sólo si el backend manda uno https", async () => {
  const withUrl = fixture(base({ load: async () => bound({ receive: receive({ faucet: { available: true, instructions: "Pedí SOL de prueba.", url: "https://faucet.solana.test/devnet" } }) }) }));
  withUrl.panel.show();
  await withUrl.settle();
  assert.equal(withUrl.find("receiveFaucetLink").hidden, false);
  assert.equal(withUrl.find<HTMLAnchorElement>("receiveFaucetLink").href, "https://faucet.solana.test/devnet");

  const noUrl = fixture();
  noUrl.panel.show();
  await noUrl.settle();
  assert.equal(noUrl.find("receiveFaucetLink").hidden, true);
  assert.equal(noUrl.find("receiveFaucetLink").hasAttribute("href"), false);
});

test("sin cadena en modo simulado los saldos se explican como aviso del modo", async () => {
  const f = fixture(base({ load: async () => bound({ balances: null, balancesSimulated: true }) }));
  f.panel.show();
  await f.settle();
  assert.match(f.find("miWalletBalances").textContent!, /Saldo no disponible en modo simulado/);
});

test("sin wallet vinculada Mi Wallet explica que hace falta una wallet devnet", async () => {
  const { find, panel, settle } = fixture(base({ load: async () => ({ wallet: null, network: null, balances: null, receive: null }) }));
  panel.show();
  await settle();
  assert.equal(find("walletMsg").textContent, strings.needDevnetWallet);
  assert.equal(find("walletEmpty").hidden, false);
});
