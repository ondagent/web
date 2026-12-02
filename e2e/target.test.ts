import assert from "node:assert/strict";
import { test } from "node:test";
import { ALLOWED_HOSTS } from "./guard.ts";
import { STAGING_ORIGIN, checkHealth, checkServed, classify, findSecrets, redact, resolveTargets, summarize } from "./target.ts";

const STAGING = `https://${ALLOWED_HOSTS[0]}`;
const PROD = "https://onda.wonderfulsky-b50ff12c.eastus.azurecontainerapps.io";

const html = (body = "<html></html>", status = 200) =>
  ({ status, headers: new Headers({ "content-type": "text/html; charset=utf-8" }), json: async () => ({}) }) as unknown as Response;
const json = (body: unknown, status = 200) =>
  ({ status, headers: new Headers({ "content-type": "application/json" }), json: async () => body }) as unknown as Response;

const errorOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return String(e).slice(0, 80);
  }
  return null;
};

test("por defecto la web se sirve desde el mismo staging", () => {
  const targets = resolveTargets({});
  assert.equal(STAGING_ORIGIN, STAGING);
  assert.deepEqual(targets, { api: STAGING, web: STAGING, sameOrigin: true, servedBy: "staging" });
});

test("ONDA_STAGING_URL mueve la API y la web al mismo origen", () => {
  const targets = resolveTargets({ ONDA_STAGING_URL: `${STAGING}/` });
  assert.equal(targets.api, STAGING);
  assert.equal(targets.web, STAGING);
  assert.equal(targets.sameOrigin, true);
});

test("un host fuera de la lista blanca aborta antes de tocar la red", () => {
  assert.match(errorOf(() => resolveTargets({ ONDA_STAGING_URL: PROD })) ?? "", /API_HOST/);
  assert.match(errorOf(() => resolveTargets({ ONDA_STAGING_URL: "https://onda-stg.example.com" })) ?? "", /API_HOST/);
});

test("sólo https para el origen de la API", () => {
  assert.match(errorOf(() => resolveTargets({ ONDA_STAGING_URL: STAGING.replace("https:", "http:") })) ?? "", /API_HOST|API_PROTOCOL/);
});

test("una web fuera de staging exige el proxy local explícito", () => {
  assert.match(errorOf(() => resolveTargets({ ONDA_WEB_URL: PROD })) ?? "", /WEB_HOST/);
  assert.match(errorOf(() => resolveTargets({ ONDA_WEB_URL: "http://localhost:5310" })) ?? "", /WEB_HOST/);
  const local = resolveTargets({ ONDA_WEB_URL: "http://localhost:5310", ONDA_LOCAL_WEB: "1" });
  assert.equal(local.web, "http://localhost:5310");
  assert.equal(local.api, STAGING);
  assert.equal(local.sameOrigin, false);
  assert.equal(local.servedBy, "local-proxy");
});

test("la página tiene que responder 200 html y sin redirects", async () => {
  const targets = resolveTargets({});
  const ok = await checkServed(targets, async () => html());
  assert.equal(ok.status, 200);
  await assert.rejects(() => checkServed(targets, async () => html("", 404)), /WEB_NOT_SERVED/);
  await assert.rejects(() => checkServed(targets, async () => json({})), /WEB_NOT_SERVED/);
});

test("/health sin env no se toma como ambiente identificado", async () => {
  await assert.rejects(() => checkHealth(async () => json({ network: "devnet", executionEnabled: false })), /UNIDENTIFIED/);
  await assert.rejects(() => checkHealth(async () => json({ env: "production", network: "devnet", executionEnabled: false })), /IDENTITY/);
  await assert.rejects(() => checkHealth(async () => json({ env: "staging", network: "devnet", executionEnabled: true })), /IDENTITY/);
  const health = await checkHealth(async () => json({ env: "staging", network: "devnet", executionEnabled: false }));
  assert.equal(health.env, "staging");
});

test("los balances sin cadena son informativos y el resto de los 5xx no", () => {
  assert.equal(classify({ path: "/api/v1/portfolio", status: 200, body: "" }), "ok");
  assert.equal(
    classify({ path: "/api/v1/connected-wallet/balances", status: 503, body: '{"code":"SIMULATED_NO_CHAIN"}' }),
    "informational",
  );
  assert.equal(classify({ path: "/api/v1/wallets/wal_1/balances", status: 503, body: "SIMULATED_NO_CHAIN" }), "informational");
  assert.equal(classify({ path: "/api/v1/connected-wallet/balances", status: 503, body: '{"code":"RPC_UNAVAILABLE"}' }), "fail");
  assert.equal(classify({ path: "/api/v1/swap/quote", status: 500, body: "" }), "fail");
});

test("los tokens no llegan a la evidencia", () => {
  const body = JSON.stringify({ email: "demo@onda.test", csrfToken: "cs_abc123", token: "tok_live", ok: true });
  const clean = redact(body);
  assert.ok(!clean.includes("cs_abc123"));
  assert.ok(!clean.includes("tok_live"));
  assert.ok(clean.includes("«redactado»"));
  assert.ok(clean.includes("demo@onda.test"));
  assert.equal(redact('{"a":1}'), '{"a":1}');
});

test("el resumen separa informativos de fallas", () => {
  const summary = summarize([
    { m: "GET", p: "/api/v1/portfolio", s: 200, b: "" },
    { m: "GET", p: "/api/v1/connected-wallet/balances", s: 503, b: '{"code":"SIMULATED_NO_CHAIN"}' },
    { m: "POST", p: "/api/v1/swap/confirm", s: 502, b: "" },
  ]);
  assert.equal(summary.total, 3);
  assert.equal(summary.informational.length, 1);
  assert.deepEqual(summary.failures.map((f) => f.path), ["/api/v1/swap/confirm"]);
});

test("un cuerpo anidado con comillas escapadas también se redacta", () => {
  const inner = JSON.stringify({ id: "u1", csrfToken: "2e252eb32b7237a7", email: "a@onda.test" });
  const nested = JSON.stringify({ step: "handle", patch: `200 ${inner}` });
  assert.equal(findSecrets(nested).length, 1);
  const clean = redact(nested);
  assert.equal(findSecrets(clean).length, 0);
  assert.ok(!clean.includes("2e252eb32b7237a7"));
  assert.equal(JSON.parse(clean).step, "handle");
});
