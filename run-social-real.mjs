// Corrida de Social contra staging devnet con dos cuentas reales: alta, login,
// handle por la UI y el flujo de dos usuarios. Preflight fail-closed primero.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolveTargets, checkServed, checkHealth, summarize, redact, findSecrets } from "./e2e/target.ts";

const targets = resolveTargets();
const BASE = targets.web;
const OUT = process.env.ONDA_E2E_OUT ?? new URL("./e2e-out-social-real/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const pageGet = async (path) => {
  const res = await fetch(`${BASE}${path}`, { redirect: "manual" });
  if (res.status >= 300 && res.status < 400) throw new Error(`[REDIRECT] GET ${path} -> ${res.headers.get("location")}`);
  return res;
};

const preflight = { targets, served: await checkServed(targets, pageGet), health: await checkHealth(pageGet) };
const TABLE_HEAD = ["| paso | endpoints | resultado | nota |", "| --- | --- | --- | --- |"];
writeFileSync(`${OUT}/steps-social-real.md`, `${TABLE_HEAD.join("\n")}\n`);

const log = [];
const steps = [];
const browser = await chromium.launch();
const shot = async (page, n) => { await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/${n}.png` }); };
const text = (page, sel) => page.evaluate((s) => (document.querySelector(s)?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 400), sel);

const stamp = Date.now().toString().slice(-7);
const password = `Onda-paper-${stamp}`;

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
  const email = `e2e-${tag}-${stamp}@onda.test`;
  await page.goto(`${BASE}/?lang=es`, { waitUntil: "domcontentloaded" });
  await page.fill("#email", email);
  await page.fill("#pass", password);
  await page.click("#reg");
  await page.waitForTimeout(2500);
  const regMsg = await text(page, "#authMsg");
  await page.click("#login");
  await page.waitForSelector("#accountBtn:not(.hidden)", { timeout: 25000 });
  await page.waitForTimeout(1200);
  return { ctx, page, email, regMsg };
}

const step = async (name, fn) => {
  const before = log.length;
  const out = { step: name, ok: true };
  try { out.data = await fn(); } catch (e) { out.ok = false; out.error = String(e).slice(0, 220); }
  out.calls = log.slice(before).map((c) => `${c.m} ${c.p} -> ${c.s}`);
  steps.push(out);
  return out;
};

const a = await newUser("a");
const b = await newUser("b");
const handleA = `ana${stamp.slice(-5)}`;
const handleB = `beto${stamp.slice(-5)}`;

await step("1-altas", async () => ({
  a: { email: a.email, msg: a.regMsg },
  b: { email: b.email, msg: b.regMsg },
}));

await step("2-handles", async () => {
  const saved = {};
  for (const [u, tag, handle] of [[a, "a", handleA], [b, "b", handleB]]) {
    await u.page.click("#accountBtn");
    await u.page.waitForSelector("#accountPanel:not(.hidden)", { timeout: 15000 });
    await u.page.waitForTimeout(1200);
    const editable = await u.page.isVisible("#accountHandle");
    saved[tag] = { handleRowVisible: editable, demoNote: await u.page.isVisible("#accountDemoNote") };
    if (editable) {
      await u.page.fill("#accountHandle", handle);
      const done = u.page.waitForResponse((r) => r.url().includes("/api/v1/me") && r.request().method() === "PATCH", { timeout: 15000 });
      await u.page.click("#accountHandleSave");
      const res = await done;
      saved[tag].patch = `${res.status()} ${(await res.text()).slice(0, 120)}`;
      await u.page.waitForTimeout(800);
    }
    await u.page.click("#accountClose").catch(() => {});
    await u.page.waitForTimeout(500);
  }
  return saved;
});

await step("3-visibilidad", async () => {
  const out = {};
  for (const [u, tag] of [[a, "a"], [b, "b"]]) {
    await u.page.click("#socialBtn");
    await u.page.waitForSelector("#socialPanel:not(.hidden)", { timeout: 15000 });
    await u.page.waitForTimeout(1200);
    out[tag + "Inicial"] = await u.page.evaluate(() => document.getElementById("socialVisibility").value);
    out[tag + "Aviso"] = await text(u.page, "#socialMsg");
    await u.page.selectOption("#socialVisibility", "public");
    await u.page.click("#socialVisForm button[type=submit]");
    await u.page.waitForTimeout(2000);
    out[tag + "Msg"] = await text(u.page, "#socialMsg");
    out[tag + "Final"] = await u.page.evaluate(() => document.getElementById("socialVisibility").value);
    if (u === a) await shot(a.page, "sr01-visibilidad");
  }
  return out;
});

await step("4-perfil-publico", async () => {
  await a.page.click("#socialTabPeople");
  await a.page.waitForTimeout(600);
  await a.page.fill("#socialHandle", handleB);
  await a.page.click("#socialLookupForm button[type=submit]");
  await a.page.waitForTimeout(2500);
  await shot(a.page, "sr02-perfil");
  return { line: await text(a.page, "#socialProfileLine"), msg: await text(a.page, "#socialMsg") };
});

await step("5-solicitud-y-bandeja", async () => {
  const canAsk = await a.page.isVisible("#socialFriend");
  if (canAsk) {
    await a.page.click("#socialFriend");
    await a.page.waitForTimeout(2500);
  }
  const sentMsg = await text(a.page, "#socialMsg");
  await b.page.click("#socialTabPeople");
  await b.page.waitForTimeout(2500);
  await shot(b.page, "sr03-solicitudes");
  const rows = await b.page.evaluate(() => [...document.querySelectorAll("#socialRequests li")].map((li) => li.textContent.replace(/\s+/g, " ").trim()));
  const accept = await b.page.$("#socialRequests li button[data-action=accept]");
  if (accept) await accept.click();
  await b.page.waitForTimeout(2500);
  await shot(b.page, "sr04-aceptada");
  return {
    friendButtonVisible: canAsk,
    sentMsg,
    rows,
    msg: await text(b.page, "#socialMsg"),
    remaining: await b.page.evaluate(() => document.querySelectorAll("#socialRequests li").length),
  };
});

await step("6-propuestas-copy", async () => {
  await b.page.click("#socialTabCopy");
  await b.page.waitForTimeout(2500);
  await shot(b.page, "sr05-copy");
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

const evidence = redact(JSON.stringify({ preflight, handles: { handleA, handleB }, steps, summary, log }, null, 1));
const leaks = findSecrets(evidence);
if (leaks.length) throw new Error(`[EVIDENCE] ${leaks.length} credenciales sin redactar: ${leaks[0]}`);
writeFileSync(`${OUT}/net-social-real.json`, evidence);
writeFileSync(`${OUT}/steps-social-real.md`, `${table}\n`);
await browser.close();
console.log(JSON.stringify({
  preflight,
  handles: { handleA, handleB },
  steps,
  summary: { total: summary.total, informational: summary.informational.length, failures: summary.failures },
}, null, 1));
