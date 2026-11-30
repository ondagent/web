import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rename, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const bundle = resolve(process.argv[2] ?? "");
const archiveName = "onda-web-dist.tar.gz";
const archive = join(bundle, archiveName);
const metadata = JSON.parse(await readFile(join(bundle, "metadata.json"), "utf8"));
const checksum = (await readFile(join(bundle, archiveName + ".sha256"), "utf8")).trim();
assert.match(metadata.sourceSha, /^[a-f0-9]{40}$/);
if (process.env.GITHUB_SHA) assert.equal(metadata.sourceSha, process.env.GITHUB_SHA);
assert.equal(metadata.archive, archiveName);
assert.equal(checksum, `${metadata.sha256}  ${archiveName}`);

const workspace = await mkdtemp(join(tmpdir(), "onda-web-smoke-"));
const previewRoot = join(workspace, "dist");
async function activateVerifiedArchive() {
  const digest = createHash("sha256").update(await readFile(archive)).digest("hex");
  assert.equal(digest, metadata.sha256);
  const staging = await mkdtemp(join(workspace, "staging-"));
  execFileSync("tar", ["-xzf", archive, "-C", staging]);
  await readFile(join(staging, "dist", "index.html"));
  await rename(join(staging, "dist"), previewRoot);
}

const email = "release-smoke@example.test";
const password = "synthetic-fixture-only";
const csrfToken = "smoke-csrf";
const cookie = "session=smoke-session";
const confirmation = "/confirm/release-smoke";
const confirmationApi = "/api/v1/confirmations/release-smoke";
const mint = "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W";
const csp = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:";
let session = false;
let origin;
let streamCount = 0;
const streams = new Set();
const fixtureErrors = [];
const sendEvent = (res, event, value = {}) => res.write(`event: ${event}\ndata: ${JSON.stringify(value)}\n\n`);

const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://127.0.0.1").pathname;
  const route = `${req.method} ${path}`;
  const json = (value, status = 200) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
  const authenticated = session && req.headers.cookie?.split("; ").includes(cookie);
  const cookieAttrs = "; Path=/; HttpOnly; SameSite=Lax";
  try {
    if (route === "GET /health") return json({ demoModeEnabled: false });
    if (route === "POST /api/v1/auth/login") {
      let body = "";
      for await (const chunk of req) body += chunk;
      assert.equal(req.headers.origin, origin);
      assert.deepEqual(JSON.parse(body), { email, password });
      session = true;
      res.setHeader("Set-Cookie", cookie + cookieAttrs);
      return json({ email, csrfToken });
    }
    if (path.startsWith("/api/v1/") && !authenticated) return json({ error: { message: "Not signed in" } }, 401);
    if (route === "POST /api/v1/auth/logout") {
      assert.equal(req.headers.origin, origin);
      assert.equal(req.headers["x-csrf-token"], csrfToken);
      session = false;
      res.setHeader("Set-Cookie", "session=; Max-Age=0" + cookieAttrs);
      return json({});
    }
    if (route === "GET /api/v1/me") return json({ email, csrfToken });
    if (route === "GET /api/v1/portfolio") return json({ paperUsdc: 12, prices: {}, positions: [] });
    if (route === "GET /api/v1/transactions") return json({ items: [] });
    if (route === "GET /api/v1/settings/mcp-tokens") return json({ mcpEnabled: false, items: [] });
    if (route === `GET ${confirmationApi}`) return json({
      id: "release-smoke", symbol: "SPYx", amountUsd: 10, quoteOut: "1", quoteMinOut: "0,99", slippageBps: 50,
    });
    if (route === `POST ${confirmationApi}/present`) {
      assert.equal(req.headers["x-csrf-token"], csrfToken);
      return json({ status: "pending_confirmation", expiresAt: new Date(Date.now() + 60_000).toISOString() });
    }
    if (route === "GET /api/v1/events") {
      streamCount += 1;
      streams.add(res);
      res.on("close", () => streams.delete(res));
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform" });
      sendEvent(res, "ready");
      return;
    }
    if (req.method === "GET") {
      const shell = ["/", "/plan", "/plan/", confirmation].includes(path);
      const asset = /^\/assets\/[\w-]+\.(js|css)$/.exec(path);
      if (shell || asset) {
        const body = await readFile(join(previewRoot, shell ? "index.html" : path.slice(1)));
        const mime = shell ? "text/html" : asset[1] === "js" ? "text/javascript" : "text/css";
        return res.writeHead(200, { "Content-Type": mime, "Content-Security-Policy": csp, "Cache-Control": "no-store" }).end(body);
      }
    }
    return json({ error: { message: "Not found in fixture" } }, 404);
  } catch (error) {
    if (error.code === "ENOENT") return json({ error: { message: "Missing release file" } }, 404);
    fixtureErrors.push(error);
    return json({ error: { message: "Fixture assertion failed" } }, 500);
  }
});

async function smoke(browser, label) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  context.setDefaultTimeout(8_000);
  const errors = [];
  const escapedRequests = [];
  await context.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    escapedRequests.push(route.request().url());
    return route.abort();
  });
  await context.addInitScript(() => localStorage.setItem("onda-tour-v1", "1"));
  try {
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error));
    const root = origin + "/?lang=en";
    assert.equal((await page.goto(root)).status(), 200);
    await page.locator("#authPanel").waitFor({ state: "visible" });
    await page.locator("#email").fill(email);
    await page.locator("#pass").fill(password);
    const login = page.waitForResponse((res) => res.url() === origin + "/api/v1/auth/login");
    await page.locator("#login").click();
    assert.equal((await login).status(), 200);
    await page.locator("#who", { hasText: email }).waitFor();
    assert.equal(page.url(), root);
    const storedCookie = (await context.cookies(origin)).find((item) => item.name === "session");
    assert.ok(storedCookie?.httpOnly);
    assert.equal(storedCookie.domain, "127.0.0.1");
    assert.equal(storedCookie.path, "/");
    assert.equal(storedCookie.sameSite, "Lax");
    assert.equal(await page.evaluate(() => document.cookie), "");
    assert.equal(await page.locator("#walletOnda").count(), 0);

    const live = (text) => page.locator("#liveState", { hasText: text }).waitFor();
    const price = (value) => page.locator("#ticker .pr", { hasText: value }).waitFor();
    const quote = (res, value) => sendEvent(res, "quotes", { items: [{ mint, priceUsd: value }] });
    await live("Live · SSE");
    await page.locator("#availValue", { hasText: "12.00" }).waitFor();
    const [first] = streams;
    assert.ok(first && !first.writableEnded);
    quote(first, 101);
    await price("101.");
    quote(first, 202);
    await price("202.");
    assert.ok(!first.writableEnded, "Both updates must render while the first response is still open");
    const beforeDisconnect = streamCount;
    first.end();
    await live("Reconnecting live");
    await live("Live · SSE");
    assert.equal(streamCount, beforeDisconnect + 1);
    const [reconnected] = streams;
    assert.ok(reconnected && reconnected !== first);
    quote(reconnected, 303);
    await price("303.");

    await page.reload();
    await page.locator("#who", { hasText: email }).waitFor();
    assert.equal(page.url(), root);
    const shown = page.waitForResponse((res) => res.url() === origin + confirmationApi + "/present");
    const callback = origin + confirmation + "?lang=en";
    assert.equal((await page.goto(callback)).status(), 200);
    assert.equal((await shown).status(), 200);
    await page.locator("#confirmCard").waitFor({ state: "visible" });
    assert.equal(page.url(), callback);
    const loggedOut = page.waitForResponse((res) => res.url() === origin + "/api/v1/auth/logout");
    const guest = page.waitForResponse((res) => res.url() === origin + "/api/v1/me" && res.status() === 401);
    await page.locator("#logout").click();
    assert.equal((await loggedOut).status(), 200);
    await guest;
    await page.locator("#authPanel").waitFor({ state: "visible" });
    assert.equal(page.url(), callback);
    assert.ok(!(await context.cookies(origin)).some((item) => item.name === "session"));
    assert.match((await context.request.get(origin + "/plan")).headers()["content-type"], /^text\/html/);
    for (const reserved of ["/api/no-such-route", "/mcp", "/oauth/authorize", "/.well-known/no-such-route", "/assets/missing.js"]) {
      assert.equal((await context.request.get(origin + reserved)).status(), 404);
    }
    assert.deepEqual(escapedRequests, []);
    assert.deepEqual(errors, []);
    assert.deepEqual(fixtureErrors, []);
    console.log(`PASS ${label}: same-origin login, session reload, deep link, logout, incremental SSE and reconnect`);
  } finally {
    await context.close();
  }
}

let browser;
try {
  await activateVerifiedArchive();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
  console.log(`Loopback preview: ${origin}; Web SHA: ${metadata.sourceSha}; tarball SHA-256: ${metadata.sha256}`);
  await smoke(browser, "candidate");
  await rm(previewRoot, { recursive: true });
  await mkdir(previewRoot);
  assert.equal((await fetch(origin)).status, 404);
  console.log("PASS invalid preview rejected: index.html missing");
  await rm(previewRoot, { recursive: true });
  await activateVerifiedArchive();
  await smoke(browser, "known-good archive restored without a rebuild");
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(workspace, { recursive: true, force: true });
}
