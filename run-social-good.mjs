// Corrida de Social contra staging devnet: dos cuentas reales, rutas reales.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { guardedClient } from "./e2e/guard.ts";
import { resolveTargets, checkServed, checkHealth, summarize, redact } from "./e2e/target.ts";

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
const preflight = { targets, served, health, identity };
const TABLE_HEAD = ["| paso | endpoints | resultado | nota |", "| --- | --- | --- | --- |"];
writeFileSync(`${OUT}/steps-social.md`, `${TABLE_HEAD.join("\n")}\n`);

const log = [];
const steps = [];
const browser = await chromium.launch();
const shot = async (page, n) => { await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/${n}.png` }); };
const text = (page, sel) => page.evaluate((s) => (document.querySelector(s)?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 400), sel);

async function newUser(tag) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on("response", async (r) => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith("/api/")) return;
    let b = "";
    try { b = redact(await r.text()).replace(/\s+/g, " ").slice(0, 220); } catch {}
    log.push({ who: tag, m: r.request().method(), p: u.pathname, s: r.status(), b });
  });
  const email = `demo-${tag}`;
  await page.goto(`${BASE}/?lang=es`, { waitUntil: "domcontentloaded" });
  await page.click("#demoStart");
  await page.waitForSelector("#socialBtn:not(.hidden)", { timeout: 25000 });
  await page.waitForTimeout(1000);
  return { ctx, page, email };
}

const step = async (name, fn) => {
  const out = { step: name, ok: true };
  try { out.data = await fn(); } catch (e) { out.ok = false; out.error = String(e).slice(0, 220); }
  steps.push(out);
  return out;
};

const a = await newUser("a");
const b = await newUser("b");
const handleB = `sob${Date.now().toString().slice(-6)}`;

await step("1-handles", async () => {
  const saved = {};
  for (const [u, tag] of [[a, "a"], [b, "b"]]) {
    await u.page.click("#accountBtn");
    await u.page.waitForSelector("#accountPanel:not(.hidden)", { timeout: 15000 });
    await u.page.waitForTimeout(1200);
    const editable = await u.page.isVisible("#accountHandle");
    saved[tag] = { handleRowVisible: editable, panel: await text(u.page, "#accountState") };
    if (editable) {
      await u.page.fill("#accountHandle", tag === "a" ? `ana${Date.now().toString().slice(-6)}` : handleB);
      const done = u.page.waitForResponse((r) => r.url().includes("/api/v1/me") && r.request().method() === "PATCH", { timeout: 15000 });
      await u.page.click("#accountHandleSave");
      const res = await done;
      saved[tag].patch = `${res.status()} ${(await res.text()).slice(0, 120)}`;
    }
    await u.page.click("#accountClose").catch(() => {});
    await u.page.waitForTimeout(600);
  }
  return saved;
});

await step("2-visibilidad", async () => {
  const out = {};
  for (const [u, tag] of [[a, "a"], [b, "b"]]) {
    await u.page.click("#socialBtn");
    await u.page.waitForSelector("#socialPanel:not(.hidden)", { timeout: 15000 });
    await u.page.waitForTimeout(1500);
    out[tag + "Inicial"] = await u.page.evaluate(() => document.getElementById("socialVisibility").value);
    await u.page.selectOption("#socialVisibility", "public");
    await u.page.click("#socialVisForm button[type=submit]");
    await u.page.waitForTimeout(2500);
    out[tag + "Msg"] = await text(u.page, "#socialMsg");
    out[tag + "Final"] = await u.page.evaluate(() => document.getElementById("socialVisibility").value);
    if (u === a) await shot(a.page, "s01-visibilidad");
  }
  return out;
});

await step("3-perfil-publico", async () => {
  await a.page.click("#socialTabPeople");
  await a.page.waitForTimeout(800);
  const canLookup = await a.page.isVisible("#socialHandle");
  if (canLookup) {
    await a.page.fill("#socialHandle", handleB);
    await a.page.click("#socialLookupForm button[type=submit]");
    await a.page.waitForTimeout(2500);
  }
  await shot(a.page, "s02-perfil");
  return {
    lookupEnabled: canLookup,
    line: await text(a.page, "#socialProfileLine"),
    msg: await text(a.page, "#socialMsg"),
  };
});

await step("4-solicitud-y-bandeja", async () => {
  const canAsk = await a.page.isVisible("#socialFriend");
  if (canAsk) {
    await a.page.click("#socialFriend");
    await a.page.waitForTimeout(2500);
  }
  const sentMsg = await text(a.page, "#socialMsg");
  await b.page.click("#socialTabPeople");
  await b.page.waitForTimeout(3000);
  await shot(b.page, "s03-solicitudes");
  const rows = await b.page.evaluate(() => [...document.querySelectorAll("#socialRequests li")].map((li) => li.textContent.replace(/\s+/g, " ").trim()));
  const accept = await b.page.$("#socialRequests li button[data-action=accept]");
  if (accept) await accept.click();
  await b.page.waitForTimeout(2500);
  await shot(b.page, "s04-aceptada");
  return {
    friendButtonVisible: canAsk,
    sentMsg,
    rows,
    msg: await text(b.page, "#socialMsg"),
    remaining: await b.page.evaluate(() => document.querySelectorAll("#socialRequests li").length),
  };
});

await step("5-propuestas-copy", async () => {
  await b.page.click("#socialTabCopy");
  await b.page.waitForTimeout(2500);
  await shot(b.page, "s05-copy");
  return {
    msg: await text(b.page, "#socialMsg"),
    items: await b.page.evaluate(() => document.querySelectorAll("#socialProposals li").length),
    empty: await b.page.evaluate(() => !document.getElementById("socialProposalsEmpty").hidden),
  };
});

const summary = summarize(log);
const table = [
  ...TABLE_HEAD,
  ...steps.map((s) => `| ${s.step} | ${(s.calls ?? []).join("<br>") || "—"} | ${s.ok ? "OK" : "bloqueado"} | ${s.error ?? ""} |`),
].join("\n");

writeFileSync(`${OUT}/net-social-good.json`, JSON.stringify({ preflight, handleB, steps, summary, log }, null, 1));
writeFileSync(`${OUT}/steps-social.md`, `${table}\n`);
await browser.close();
console.log(
  JSON.stringify(
    {
      preflight,
      handleB,
      steps,
      summary: { total: summary.total, informational: summary.informational.length, failures: summary.failures },
    },
    null,
    1,
  ),
);
