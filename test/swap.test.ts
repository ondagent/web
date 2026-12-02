import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { JSDOM } from "jsdom";
import { mountSwapPanel, referencePriceOf, type SwapGateway, type SwapPreview, type SwapStrings } from "../src/swap.ts";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const NOTICE = "límite provisional de USD 15, revisar antes de abrir al público";
const NOW = Date.parse("2026-12-02T15:00:00.000Z");

const strings: SwapStrings = {
  loading: "Cargando…", loadError: "No pude leer tus datos.", expired: "Tu sesión venció.", empty: "Sin activos.", actionFailed: "No se pudo completar.",
  invalidAmount: "Monto inválido.", outOfRange: (a, b) => "Entre " + a + " y " + b + " USD.", paperBadge: "PAPER · sin dinero real",
  limitNotice: NOTICE, limitExceeded: (u, d) => "Supera tu límite: usaste " + u + " de " + d + " USD.",
  errors: { PROVIDER_DOWN: "El swap no está disponible en este servidor ahora: el proveedor de precios no responde.", MIN_OUT_NOT_MET: "quedó por debajo del mínimo", LIMIT_EXCEEDED: "supera tu límite", CONFIRMATION_SUPERSEDED: "Hay una propuesta más nueva.", NOT_PAPER: "No es paper.", PROPOSAL_MISMATCH: "La propuesta no coincide.", expired: "Venció.", superseded: "Reemplazada.", NO_PROPOSAL: "Sin propuesta.", TX_POLICY_VIOLATION: "Política rechazó." },
  sideLabel: (s) => s, pay: "Pagás", receive: "Recibís", guaranteedMin: "Mínimo garantizado", slippage: "Slippage", priceImpact: "Impacto",
  highImpact: "Impacto alto.", referencePrice: "Precio de referencia",
  referenceFixed: "Precios de referencia fijos del modo simulado: no son precios de mercado.",
  referenceUsed: (price, source) => "Precio de referencia usado: " + price + " — origen: " + source + ".",
  cashAfter: "Saldo paper después", policyOk: "Política ok.", policyMissing: "No pudimos verificar los efectos.", providerDown: "El swap no está disponible en este servidor ahora: el proveedor de precios no responde.", policyViolation: "Política rechazó.",
  expiresIn: (t) => "Vence en " + t, previewExpired: "Venció.", notPaper: "No es paper.", signing: "Confirmando…",
  executed: "Ejecutado.", processing: "Procesando.", failed: (r) => "No se ejecutó: " + r, usd: (v) => "US$ " + v.toFixed(2),
};

const preview = (over: Partial<SwapPreview> = {}): SwapPreview => ({
  id: "c_01", side: "buy", symbol: "SPYx", amountUsd: 4, quotedOut: "0.0055", quoteIn: null, minOut: "0.0054", slippageBps: 50, priceImpactPct: 0.04,
  mode: "paper", expiresAt: null, cashAfterUsd: 96, policy: { verdict: "ok", reasons: [], deltas: [] }, ...over,
});

const base = (over: Partial<SwapGateway> = {}): SwapGateway => ({
  load: async () => ({ assets: [{ symbol: "SPYx", name: "S&P 500" }, { symbol: "AAPLx", name: "Apple" }], cashUsd: 100, range: null }),
  prepare: async (i) => preview({ side: i.side, symbol: i.symbol, amountUsd: i.amountUsd }),
  present: async () => ({ status: "pending_confirmation", expiresAt: new Date(NOW + 60000).toISOString() }),
  confirm: async () => ({ status: "executed" }),
  cancel: async () => {},
  ...over,
});

const flush = () => new Promise((r) => setTimeout(r, 0));
const mounted: { close: () => void }[] = [];
after(() => mounted.forEach((p) => p.close()));

function fixture(gateway: SwapGateway = base()) {
  const { window } = new JSDOM(html, { url: "https://onda.test/" });
  const find = <T extends HTMLElement = HTMLElement>(id: string) => window.document.getElementById(id)! as T;
  const panel = mountSwapPanel(find("appShell"), strings, gateway, () => NOW);
  mounted.push(panel);
  const settle = async () => { for (let i = 0; i < 5; i++) await flush(); };
  const fill = (amount: string, side = "buy", asset = "SPYx") => {
    find<HTMLSelectElement>("swapSide").value = side;
    find<HTMLSelectElement>("swapAsset").value = asset;
    find<HTMLInputElement>("swapAmount").value = amount;
  };
  const review = async () => { find<HTMLFormElement>("swapForm").requestSubmit(); await settle(); };
  return { find, panel, settle, fill, review, doc: window.document };
}

test("el panel siempre muestra el modo PAPER y el aviso exacto del límite", async () => {
  const { find, panel, settle } = fixture();
  panel.show();
  await settle();
  assert.equal(find("swapMode").textContent, "PAPER · sin dinero real");
  assert.equal(find("swapLimitNotice").textContent, NOTICE);
  assert.equal(find("swapForm").hidden, false);
  assert.equal(find("swapCash").textContent, "US$ 100.00");
  assert.equal(find<HTMLSelectElement>("swapAsset").options.length, 2);
});

test("sin activos operables el panel muestra el estado vacío", async () => {
  const { find, panel, settle } = fixture(base({ load: async () => ({ assets: [], cashUsd: null, range: null }) }));
  panel.show();
  await settle();
  assert.equal(find("swapEmpty").hidden, false);
  assert.equal(find("swapForm").hidden, true);
});

test("la vista previa muestra efectos, mínimo, impacto y saldo paper después", async () => {
  const { find, panel, settle, fill, review } = fixture();
  panel.show();
  await settle();
  fill("4");
  await review();
  assert.equal(find("swapPreview").hidden, false);
  const text = find("swapRows").textContent!;
  assert.match(text, /PagásUS\$ 4\.00 USDC/);
  assert.match(text, /Recibís≈ 0\.0055 SPYx/);
  assert.match(text, /Mínimo garantizado0\.0054 SPYx/);
  assert.match(text, /Impacto0\.04%/);
  assert.match(text, /Saldo paper después/);
  assert.equal(find("swapImpact").textContent, "");
  assert.match(find("swapExpires").textContent!, /Vence en 01:00/);
  assert.equal(find<HTMLButtonElement>("swapConfirm").disabled, false);
});

test("un impacto de precio alto se advierte", async () => {
  const { find, panel, settle, fill, review } = fixture(base({ prepare: async () => preview({ priceImpactPct: -2.4 }) }));
  panel.show();
  await settle();
  fill("4");
  await review();
  assert.equal(find("swapImpact").textContent, "Impacto alto.");
});

test("la vista previa de política muestra los deltas de saldo y el veredicto", async () => {
  const { find, panel, settle, fill, review } = fixture(base({ prepare: async () => preview({ policy: { verdict: "ok", reasons: [], deltas: [{ symbol: "USDC", amount: "-4 USDC" }, { symbol: "SOL", amount: "+0.025 SOL" }] } }) }));
  panel.show();
  await settle();
  fill("4");
  await review();
  assert.match(find("swapRows").textContent!, /USDC-4 USDC/);
  assert.match(find("swapRows").textContent!, /SOL\+0\.025 SOL/);
  assert.equal(find("swapPolicy").textContent, "Política ok.");
});

test("una propuesta que no es paper se rechaza y no se puede confirmar", async () => {
  const cancelled: string[] = [];
  const { find, panel, settle, fill, review } = fixture(base({ prepare: async () => preview({ mode: "real" }), cancel: async (id) => { cancelled.push(id); } }));
  panel.show();
  await settle();
  fill("4");
  await review();
  assert.equal(find("swapPreview").hidden, true);
  assert.equal(find("swapMsg").textContent, "No es paper.");
  assert.deepEqual(cancelled, ["c_01"]);
});

test("el monto se valida contra el rango del catálogo antes de pedir nada", async () => {
  let prepared = 0;
  const { find, panel, settle, fill, review } = fixture(base({
    load: async () => ({ assets: [{ symbol: "SPYx", name: "S&P 500" }], cashUsd: 100, range: { minUsd: 1, maxUsd: 15 } }),
    prepare: async (i) => { prepared++; return preview({ amountUsd: i.amountUsd }); },
  }));
  panel.show();
  await settle();
  fill("0");
  await review();
  assert.equal(find("swapMsg").textContent, "Monto inválido.");
  fill("20");
  await review();
  assert.equal(find("swapMsg").textContent, "Entre 1 y 15 USD.");
  assert.equal(prepared, 0);
});

test("LIMIT_EXCEEDED explica lo usado y el aviso sigue visible", async () => {
  const err = Object.assign(new Error("x"), { code: "LIMIT_EXCEEDED", details: { dailyUsd: 15, usedTodayUsd: 14.5 } });
  const { find, panel, settle, fill, review } = fixture(base({ prepare: async () => { throw err; } }));
  panel.show();
  await settle();
  fill("5");
  await review();
  assert.equal(find("swapMsg").textContent, "Supera tu límite: usaste 14.5 de 15 USD.");
  assert.equal(find("swapLimitNotice").textContent, NOTICE);
});

test("errores del backend: sin propuesta, sesión vencida y genérico, nunca el texto crudo", async () => {
  const run = async (e: any) => {
    const f = fixture(base({ prepare: async () => { throw e; } }));
    f.panel.show();
    await f.settle();
    f.fill("4");
    await f.review();
    return f.find("swapMsg").textContent;
  };
  assert.equal(await run(Object.assign(new Error("raw"), { code: "NO_PROPOSAL" })), "Sin propuesta.");
  assert.equal(await run(Object.assign(new Error("raw"), { code: "UNAUTHORIZED" })), "Tu sesión venció.");
  assert.equal(await run(new Error("texto crudo")), "No se pudo completar.");
});

test("confirmar ejecuta una sola vez aunque se haga doble click", async () => {
  let confirms = 0;
  const { find, panel, settle, fill, review } = fixture(base({ confirm: async () => { confirms++; return { status: "executed" }; } }));
  panel.show();
  await settle();
  fill("4");
  await review();
  find("swapConfirm").click();
  find("swapConfirm").click();
  await settle();
  assert.equal(confirms, 1);
  assert.equal(find("swapDone").hidden, false);
  assert.equal(find("swapDoneText").textContent, "Ejecutado.");
});

test("MIN_OUT_NOT_MET se muestra como swap fallido con su motivo y sin reintento", async () => {
  let confirms = 0;
  const { find, panel, settle, fill, review } = fixture(base({ confirm: async () => { confirms++; return { status: "failed", errorCode: "MIN_OUT_NOT_MET" }; } }));
  panel.show();
  await settle();
  fill("4");
  await review();
  find("swapConfirm").click();
  await settle();
  assert.equal(find("swapDoneText").textContent, "No se ejecutó: quedó por debajo del mínimo");
  assert.equal(find("swapPreview").hidden, true);
  find("swapConfirm").click();
  await settle();
  assert.equal(confirms, 1);
});

test("un estado en proceso no se repite", async () => {
  const { find, panel, settle, fill, review } = fixture(base({ confirm: async () => ({ status: "executing" }) }));
  panel.show();
  await settle();
  fill("4");
  await review();
  find("swapConfirm").click();
  await settle();
  assert.equal(find("swapDoneText").textContent, "Procesando.");
});

test("un fallo de confirm devuelve al formulario sin dejar la confirmación activa", async () => {
  let confirms = 0;
  const err = Object.assign(new Error("x"), { code: "CONFIRMATION_SUPERSEDED" });
  const { find, panel, settle, fill, review } = fixture(base({ confirm: async () => { confirms++; throw err; } }));
  panel.show();
  await settle();
  fill("4");
  await review();
  find("swapConfirm").click();
  await settle();
  assert.equal(find("swapMsg").textContent, "Hay una propuesta más nueva.");
  assert.equal(find("swapForm").hidden, false);
  find("swapConfirm").click();
  await settle();
  assert.equal(confirms, 1);
});

test("una cotización vencida no se puede confirmar", async () => {
  const { find, panel, settle, fill, review } = fixture(base({ present: async () => ({ status: "pending_confirmation", expiresAt: new Date(NOW - 1000).toISOString() }) }));
  panel.show();
  await settle();
  fill("4");
  await review();
  assert.equal(find("swapExpires").textContent, "Venció.");
  assert.equal(find<HTMLButtonElement>("swapConfirm").disabled, true);
});

test("cancelar o cerrar rechaza la propuesta armada", async () => {
  const cancelled: string[] = [];
  const { find, panel, settle, fill, review } = fixture(base({ cancel: async (id) => { cancelled.push(id); } }));
  panel.show();
  await settle();
  fill("4");
  await review();
  find("swapCancel").click();
  assert.deepEqual(cancelled, ["c_01"]);
  await review();
  panel.close();
  assert.deepEqual(cancelled, ["c_01", "c_01"]);
});

test("cerrar durante la preparación rechaza la propuesta que llega tarde", async () => {
  let release: (p: SwapPreview) => void = () => {};
  const cancelled: string[] = [];
  const { find, panel, settle, fill } = fixture(base({ prepare: () => new Promise<SwapPreview>((r) => { release = r; }), cancel: async (id) => { cancelled.push(id); } }));
  panel.show();
  await settle();
  fill("4");
  find<HTMLFormElement>("swapForm").requestSubmit();
  await settle();
  panel.close();
  release(preview());
  await settle();
  assert.deepEqual(cancelled, ["c_01"]);
  assert.equal(find("swapPreview").hidden, true);
});

test("un fallo de carga ofrece reintentar; una sesión vencida no", async () => {
  const broken = fixture(base({ load: async () => { throw new Error("boom"); } }));
  broken.panel.show();
  await broken.settle();
  assert.equal(broken.find("swapMsg").textContent, "No pude leer tus datos.");
  assert.equal(broken.find("swapRetry").classList.contains("hidden"), false);
  const out = fixture(base({ load: async () => { throw Object.assign(new Error("401"), { code: "UNAUTHORIZED" }); } }));
  out.panel.show();
  await out.settle();
  assert.equal(out.find("swapRetry").classList.contains("hidden"), true);
});

test("Escape cierra, devuelve el foco y deja el fondo activo", async () => {
  const { find, panel, settle, doc } = fixture();
  const trigger = find<HTMLButtonElement>("swapBtn");
  trigger.classList.remove("hidden");
  trigger.focus();
  trigger.click();
  await settle();
  assert.equal(doc.querySelector(".main")!.hasAttribute("inert"), true);
  doc.dispatchEvent(new (doc.defaultView as any).KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  assert.equal(find("swapPanel").classList.contains("hidden"), true);
  assert.equal(doc.querySelector(".main")!.hasAttribute("inert"), false);
  assert.equal(doc.activeElement, trigger);
});

test("una propuesta distinta de lo pedido se rechaza", async () => {
  const run = async (over: Partial<SwapPreview>) => {
    const cancelled: string[] = [];
    const f = fixture(base({ prepare: async () => preview(over), cancel: async (id) => { cancelled.push(id); } }));
    f.panel.show();
    await f.settle();
    f.fill("4");
    await f.review();
    return { f, cancelled };
  };
  for (const over of [{ symbol: "AAPLx" }, { side: "sell" as const }, { amountUsd: 40 }]) {
    const { f, cancelled } = await run(over);
    assert.equal(f.find("swapPreview").hidden, true);
    assert.equal(f.find("swapMsg").textContent, "La propuesta no coincide.");
    assert.deepEqual(cancelled, ["c_01"]);
  }
});

test("sin veredicto ok de la política no se puede confirmar", async () => {
  const { find, panel, settle, fill, review } = fixture(base({ prepare: async () => preview({ policy: { verdict: "violation", reasons: ["program_not_allowed"], deltas: [] } }) }));
  panel.show();
  await settle();
  fill("4");
  await review();
  assert.equal(find("swapPolicy").textContent, "Política rechazó.");
  assert.equal(find<HTMLButtonElement>("swapConfirm").disabled, true);
});

test("los estados terminales distintos de executed se muestran como no ejecutado", async () => {
  for (const status of ["rejected", "expired", "superseded"]) {
    const { find, panel, settle, fill, review } = fixture(base({ confirm: async () => ({ status }) }));
    panel.show();
    await settle();
    fill("4");
    await review();
    find("swapConfirm").click();
    await settle();
    assert.match(find("swapDoneText").textContent!, /^No se ejecutó: /, status);
  }
});

test("cerrar y reabrir durante prepare no libera el doble click del envío nuevo", async () => {
  const releases: ((p: SwapPreview) => void)[] = [];
  let prepares = 0;
  const { find, panel, settle, fill } = fixture(base({ prepare: () => { prepares++; return new Promise<SwapPreview>((r) => releases.push(r)); } }));
  panel.show();
  await settle();
  fill("4");
  find<HTMLFormElement>("swapForm").requestSubmit();
  await settle();
  panel.close();
  panel.show();
  await settle();
  fill("4");
  find<HTMLFormElement>("swapForm").requestSubmit();
  await settle();
  releases[0](preview());
  await settle();
  find<HTMLFormElement>("swapForm").requestSubmit();
  await settle();
  assert.equal(prepares, 2, "el segundo submit sigue bloqueado hasta que llegue su propia respuesta");
});

test("cerrar durante el confirm no cambia la vista del panel cerrado", async () => {
  let release: (r: { status: string }) => void = () => {};
  const { find, panel, settle, fill, review } = fixture(base({ confirm: () => new Promise((r) => { release = r; }) }));
  panel.show();
  await settle();
  fill("4");
  await review();
  find("swapConfirm").click();
  await settle();
  panel.close();
  assert.equal(find("swapPanel").classList.contains("hidden"), true, "Escape no deja atrapado al usuario");
  release({ status: "executed" });
  await settle();
  assert.equal(find("swapDone").hidden, true);
});

test("Swap no firma ni toca Privy: sólo decide por el gate paper", () => {
  const source = readFileSync(new URL("../src/swap.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /signMessage|signTransaction|useSign|ondaWalletBridge|@privy-io/);
});

test("la vista previa dice que el precio es de referencia y no de mercado", async () => {
  const { find, panel, settle, fill, review } = fixture();
  panel.show();
  await settle();
  fill("4");
  await review();
  assert.equal(find("swapRefPrice").textContent, strings.referenceFixed);
});

test("cuando la cotización trae el precio usado, se muestra con su origen", async () => {
  const { find, panel, settle, fill, review } = fixture(base({
    prepare: async () => preview({ referencePrice: { priceUsd: 700, source: "fixture de referencia SPYx/USDC" } }),
  }));
  panel.show();
  await settle();
  fill("4");
  await review();
  assert.equal(find("swapRefPrice").textContent, "Precio de referencia usado: US$ 700.00 — origen: fixture de referencia SPYx/USDC.");
});

test("el precio de referencia sólo se toma del payload cuando viene completo", () => {
  assert.deepEqual(referencePriceOf({ referencePrice: { priceUsd: 700, source: "fixture de referencia SPYx/USDC" } }), { priceUsd: 700, source: "fixture de referencia SPYx/USDC" });
  assert.equal(referencePriceOf({}), null);
  assert.equal(referencePriceOf({ referencePrice: { priceUsd: 700 } }), null);
  assert.equal(referencePriceOf({ referencePrice: { priceUsd: 0, source: "x" } }), null);
});

test("el copy de Swap nombra el precio de referencia y nunca una cotización de mercado", () => {
  const i18n = readFileSync(new URL("../src/i18n.ts", import.meta.url), "utf8");
  const swapLines = i18n.split("\n").filter((l) => /swap[A-Z]\w*:|referencePrice/.test(l));
  for (const line of swapLines) assert.doesNotMatch(line, /jupiter|en vivo/i, line);
  const mercado = [...i18n.matchAll(/swap\w*: "[^"]*mercado[^"]*"/g)].map((m) => m[0]);
  assert.ok(mercado.length > 0, "el copy tiene que decir que no es un precio de mercado");
  for (const line of mercado) assert.match(line, /no (es|son)/, line);
});

test("el copy de Swap no promete retornos ni habla de dinero real", () => {
  const i18n = readFileSync(new URL("../src/i18n.ts", import.meta.url), "utf8");
  const swapLines = i18n.split("\n").filter((l) => /swap[A-Z]\w*:/.test(l));
  assert.ok(swapLines.length > 10);
  for (const line of swapLines) assert.doesNotMatch(line, /ganancia|rendimiento garantizado|profit|guaranteed return|returns?\b/i, line);
});

test("sin política verificada no se puede confirmar", async () => {
  const { find, panel, settle, fill, review } = fixture(base({ prepare: async () => preview({ policy: null }) }));
  panel.show();
  await settle();
  fill("4");
  await review();
  assert.equal(find<HTMLButtonElement>("swapConfirm").disabled, true);
  assert.match(find("swapPolicy").textContent!, /No pudimos verificar/);
});

test("si la ejecución falla por el proveedor de precios, el aviso lo dice", async () => {
  const { find, panel, settle, fill, review } = fixture(base({ confirm: async () => ({ status: "failed", errorCode: "SIMULATION_FAILED" }) }));
  panel.show();
  await settle();
  fill("4");
  await review();
  (find("swapConfirm") as HTMLButtonElement).click();
  await settle();
  assert.match(find("swapDoneText").textContent!, /proveedor de precios/);
});

test("si la cotización no está disponible el panel no ofrece operar", async () => {
  const { find, panel, settle } = fixture(base({ load: async () => { throw Object.assign(new Error("x"), { code: "JUPITER_UNAVAILABLE", status: 502 }); } }));
  panel.show();
  await settle();
  assert.equal(find("swapForm").hidden, true);
  assert.match(find("swapMsg").textContent!, /no está disponible en este servidor/);
  assert.equal(find("swapRetry").classList.contains("hidden"), false);
});
