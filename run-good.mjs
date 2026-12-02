// Corrida buena: web local contra staging devnet, con el cliente guardián como
// única vía para las escrituras que hace este runner.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { Keypair, VersionedTransaction } from "@solana/web3.js";
import { createPrivateKey, sign as nodeSign } from "node:crypto";
import { guardedClient } from "./e2e/guard.ts";
import { resolveTargets, checkServed, checkHealth, summarize, redact, findSecrets, base58Encode } from "./e2e/target.ts";

// Un solo origen manda: ONDA_STAGING_URL apunta la API y la web al mismo host,
// que es el que sirve el dist cuando staging corre con SERVE_WEB=true.
const targets = resolveTargets();
const TARGET = targets.api;
const BASE = targets.web;
const OUT = process.env.ONDA_E2E_OUT ?? new URL("./e2e-out/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const client = guardedClient(TARGET);
const pageGet = async (path) => {
  if (targets.sameOrigin) return client.get(path);
  const res = await fetch(`${BASE}${path}`, { redirect: "manual" });
  if (res.status >= 300 && res.status < 400) {
    throw new Error(`[REDIRECT] GET ${path} redirige a ${res.headers.get("location") ?? "otro origen"}`);
  }
  return res;
};

const identity = await client.checkIdentity();
const served = await checkServed(targets, pageGet);
const health = await checkHealth(pageGet);
const info = await (await client.get("/api/v1/server-info")).json();
const flags = info.flags ?? {};
const anon = {};
for (const p of ["/api/v1/friends", "/api/v1/copy/proposals", "/api/v1/me/visibility", "/api/v1/users/sonda"]) {
  anon[p] = (await client.get(p)).status;
}
const preflight = { targets, served, health, identity, flags, anon };
const TABLE_HEAD = ["| paso | endpoints | resultado | nota |", "| --- | --- | --- | --- |"];
writeFileSync(`${OUT}/steps.md`, `${TABLE_HEAD.join("\n")}\n`);

const log = [];
const steps = [];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errs = [];
page.on("pageerror", (e) => errs.push(String(e)));
page.on("response", async (r) => {
  const u = new URL(r.url());
  if (!u.pathname.startsWith("/api/")) return;
  let b = "";
  try { b = redact(await r.text()).replace(/\s+/g, " ").slice(0, 260); } catch {}
  log.push({ m: r.request().method(), p: u.pathname, s: r.status(), b });
});

const kp = Keypair.generate();
const address = kp.publicKey.toBase58();
const PKCS8 = "302e020100300506032b657004220420";
const priv = createPrivateKey({ key: Buffer.concat([Buffer.from(PKCS8, "hex"), Buffer.from(kp.secretKey.slice(0, 32))]), format: "der", type: "pkcs8" });
await page.exposeFunction("__signChallenge", (m) => base58Encode(nodeSign(null, Buffer.from(m, "utf8"), priv)));
await page.exposeFunction("__signTx", (b64) => {
  const tx = VersionedTransaction.deserialize(Buffer.from(b64, "base64"));
  tx.sign([kp]);
  return Buffer.from(tx.serialize()).toString("base64");
});
await page.addInitScript((addr) => {
  window.ondaWalletBridge = { address: addr, signChallenge: (m) => window.__signChallenge(m), signTransaction: (b) => window.__signTx(b) };
}, address);

const shot = async (n) => { await page.waitForTimeout(600); await page.screenshot({ path: `${OUT}/${n}.png` }); };
const text = (sel) => page.evaluate((s) => (document.querySelector(s)?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 400), sel);
const step = async (name, fn) => {
  const before = log.length;
  const out = { step: name, ok: true };
  try { out.data = await fn(); } catch (e) { out.ok = false; out.error = String(e).slice(0, 220); }
  out.calls = log.slice(before).map((c) => `${c.m} ${c.p} -> ${c.s}`);
  steps.push(out);
  return out;
};

const email = `e2e+${Date.now()}@onda.test`;
await page.goto(`${BASE}/?lang=es`, { waitUntil: "domcontentloaded" });
await step("1-cuenta", async () => {
  await page.click("#demoStart");
  const reg = "sesión demo";
  await page.waitForSelector("#accountBtn:not(.hidden)", { timeout: 25000 });
  await page.waitForTimeout(1500);
  await shot("b01-cuenta");
  return { reg, email, aval: await text("#availValue") };
});
await step("2-fondear-paper", async () => {
  const canCreate = await page.isVisible("#mkWallet");
  if (canCreate) {
    await page.click("#mkWallet");
    await page.waitForTimeout(3500);
  }
  const canDeposit = await page.isVisible("#depAmt");
  if (canDeposit) {
    await page.fill("#depAmt", "10");
    await page.click("#dep");
    await page.waitForTimeout(3000);
  }
  await shot("b02-fondos");
  return { walletCreated: canCreate, deposited: canDeposit, aval: await text("#availValue") };
});
await step("3-vincular-wallet", async () => {
  await page.click("#walletBtn");
  await page.waitForSelector("#walletPanel:not(.hidden)", { timeout: 15000 });
  await page.waitForTimeout(1500);
  const canBind = await page.isVisible("#walletBind");
  if (canBind) {
    await page.click("#walletBind");
    await page.waitForTimeout(4000);
  }
  await shot("b03-wallet-vinculada");
  const challenge = log.filter((c) => c.p.endsWith("/wallets/connected/challenge")).pop() ?? null;
  return {
    bindVisible: canBind,
    address: await text("#walletAddress"),
    msg: await text("#walletMsg"),
    status: await text("#walletStatus"),
    challenge: challenge ? `${challenge.s} ${challenge.b}`.slice(0, 260) : null,
  };
});
await step("4-recibir", async () => {
  const canReceive = await page.isVisible("#walletTabReceive");
  if (canReceive) {
    await page.click("#walletTabReceive");
    await page.waitForTimeout(2500);
  }
  await shot("b04-recibir");
  const receive = log.filter((c) => c.p.endsWith("/receive")).pop() ?? null;
  return {
    tabClicked: canReceive,
    address: await text("#receiveAddress"),
    qr: await page.evaluate(() => document.getElementById("receiveQr")?.innerHTML.length || 0),
    faucet: await page.evaluate(() => document.getElementById("receiveFaucetLink")?.href || ""),
    guide: await text("#receiveGuide"),
    receiveCall: receive ? `${receive.s} ${receive.b}`.slice(0, 200) : null,
  };
});
await step("5-enviar", async () => {
  if (await page.isVisible("#walletClose")) await page.click("#walletClose");
  await page.waitForTimeout(500);
  await page.click("#sendBtn");
  await page.waitForSelector("#sendPanel:not(.hidden)", { timeout: 15000 });
  await page.waitForTimeout(2000);
  const canFill = await page.isVisible("#sendAmount");
  if (canFill) {
    await page.fill("#sendTo", address);
    await page.fill("#sendAmount", "1");
  }
  const rev = await page.$("#sendReview:not([disabled])");
  if (rev) { await rev.click(); await page.waitForTimeout(4000); }
  await shot("b05-enviar");
  return {
    formEnabled: canFill,
    reviewEnabled: !!rev,
    state: await text("#sendState"),
    msg: await text("#sendMsg"),
    warn: await text("#sendWarn"),
    rows: await text("#sendRows"),
    preview: await text("#sendPreview"),
  };
});
await step("6-swap-paper", async () => {
  if (await page.isVisible("#sendClose")) await page.click("#sendClose");
  await page.waitForTimeout(700);
  await page.click("#swapBtn");
  await page.waitForSelector("#swapPanel:not(.hidden)", { timeout: 15000 });
  await page.waitForTimeout(1500);
  await page.selectOption("#swapSide", "buy").catch(() => {});
  await page.selectOption("#swapAsset", "SPYx").catch(() => {});
  await page.fill("#swapAmount", "5");
  await page.click("#swapForm button[type=submit]");
  await page.waitForSelector("#swapPreview:not([hidden])", { timeout: 25000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await shot("b06-swap-preview");

  // El quote no publica policy/planCheck: el veredicto vive en la confirmación.
  const detail = await page.evaluate(async () => {
    const ids = performance.getEntriesByType("resource").map((e) => e.name)
      .filter((n) => /\/api\/v1\/confirmations\/[0-9a-f-]{8,}$/.test(n));
    const url = ids.pop();
    if (!url) return null;
    const r = await fetch(url, { headers: { accept: "application/json" } });
    const j = await r.json().catch(() => null);
    return { path: new URL(url).pathname, status: r.status, payload: j };
  }).catch(() => null);

  const before = await page.evaluate(async () => {
    const r = await fetch("/api/v1/portfolio", { headers: { accept: "application/json" } });
    const j = await r.json().catch(() => null);
    return typeof j?.paperUsdc === "number" ? j.paperUsdc : null;
  }).catch(() => null);

  const previewShown = await page.isVisible("#swapPreview");
  const rows = await text("#swapRows");
  const refPrice = await text("#swapRefPrice");
  const policyText = await text("#swapPolicy");
  const btn = await page.$("#swapConfirm:not([disabled])");
  if (btn) {
    await btn.click();
    await page.waitForTimeout(9000);
    await shot("b07-swap-confirmado");
  }
  const after = await page.evaluate(async () => {
    const r = await fetch("/api/v1/portfolio", { headers: { accept: "application/json" } });
    const j = await r.json().catch(() => null);
    return {
      paperUsdc: typeof j?.paperUsdc === "number" ? j.paperUsdc : null,
      positions: Array.isArray(j?.positions) ? j.positions.map((x) => x.symbol ?? x.mint) : null,
      priceSource: j?.priceSource ?? null,
    };
  }).catch(() => null);

  const payload = detail?.payload ?? null;
  return {
    previewShown,
    confirmEnabled: !!btn,
    rows,
    refPrice,
    policyText,
    mode: await text("#swapMode"),
    limitNotice: await text("#swapLimitNotice"),
    msg: await text("#swapMsg"),
    done: await text("#swapDoneText"),
    detailStatus: detail?.status ?? null,
    detailState: payload?.status ?? null,
    detailMode: payload?.mode ?? null,
    simulated: payload?.simulated ?? null,
    policyVerdict: payload?.policy?.verdict ?? null,
    policyReasons: payload?.policy?.reasons ?? null,
    hasPlanCheck: payload?.planCheck != null,
    planCheckReason: payload?.planCheck?.reason ?? null,
    paperUsdcBefore: before,
    portfolioAfter: after,
  };
});

await step("7-estados-esperados", async () => {
  const probe = (path) =>
    page.evaluate(async (p) => {
      const r = await fetch(p, { headers: { accept: "application/json" } });
      const t = await r.text();
      let b = null;
      try { b = JSON.parse(t); } catch {}
      return { status: r.status, body: b };
    }, path);
  const portfolio = await probe("/api/v1/portfolio");
  const balances = await probe(`/api/v1/connected-wallet/balances?address=${address}&network=devnet`);
  const codeOf = (b) => b?.code ?? b?.error?.code ?? b?.error ?? null;
  return {
    portfolio: {
      status: portfolio.status,
      priceSource: portfolio.body?.priceSource,
      real: portfolio.body?.real,
      asDeclared: portfolio.status === 200 && portfolio.body?.priceSource === "fixtures" && portfolio.body?.real?.available === false,
    },
    balances: {
      status: balances.status,
      code: codeOf(balances.body),
      message: balances.body?.error?.message ?? null,
      asDeclared: balances.status === 503 && codeOf(balances.body) === "SIMULATED_NO_CHAIN",
    },
  };
});

const summary = summarize(log);
const table = [
  ...TABLE_HEAD,
  ...steps.map((s) => `| ${s.step} | ${(s.calls ?? []).join("<br>") || "—"} | ${s.ok ? "OK" : "bloqueado"} | ${s.error ?? ""} |`),
].join("\n");

const evidence = redact(JSON.stringify({ preflight, address, email, steps, summary, log, errs }, null, 1));
const leaks = findSecrets(evidence);
if (leaks.length) throw new Error(`[EVIDENCE] ${leaks.length} credenciales sin redactar: ${leaks[0]}`);
writeFileSync(`${OUT}/net-good.json`, evidence);
writeFileSync(`${OUT}/steps.md`, `${table}\n`);
await browser.close();
console.log(
  JSON.stringify(
    {
      preflight,
      address,
      steps,
      summary: { total: summary.total, informational: summary.informational.length, failures: summary.failures },
      errs,
    },
    null,
    1,
  ),
);
