import assert from "node:assert/strict";
import { test } from "node:test";
import { ALLOWED_HOSTS, GuardError, guardedClient } from "./guard.ts";

const STAGING = `https://${ALLOWED_HOSTS[0]}`;
const PROD = "https://onda.wonderfulsky-b50ff12c.eastus.azurecontainerapps.io";

const json = (body: unknown, status = 200) =>
  ({ status, ok: status >= 200 && status < 300, headers: new Headers(), json: async () => body }) as unknown as Response;
const health = { env: "staging", network: "devnet", executionEnabled: false };
const info = { env: "staging", network: "devnet", mode: "paper", executionEnabled: false, flags: { social: true } };

function recorder(responses: Array<() => Response>) {
  const calls: string[] = [];
  const fetchImpl = async (url: string) => {
    calls.push(url);
    const next = responses.shift();
    if (!next) throw new Error("llamada inesperada a " + url);
    return next();
  };
  return { calls, fetchImpl };
}

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof GuardError ? e.code : "OTRO";
  }
  return null;
};

test("staging se acepta y la identidad se lee una sola vez", async () => {
  const { calls, fetchImpl } = recorder([() => json(health), () => json(info)]);
  const client = guardedClient(STAGING, fetchImpl);
  assert.equal(client.origin, STAGING);
  const identity = await client.checkIdentity();
  assert.deepEqual(identity, { env: "staging", network: "devnet", executionEnabled: false, mode: "paper" });
  assert.deepEqual(calls, [`${STAGING}/health`, `${STAGING}/api/v1/server-info`]);
  assert.equal(client.identity?.mode, "paper");
});

test("un host no listado aborta aunque responda identidad válida", async () => {
  const { calls, fetchImpl } = recorder([() => json(health), () => json(info)]);
  assert.equal(code(() => guardedClient(PROD, fetchImpl)), "HOST");
  assert.equal(calls.length, 0);
});

test("producción se rechaza al construir, sin hacer ninguna llamada", async () => {
  const { calls, fetchImpl } = recorder([]);
  assert.equal(code(() => guardedClient(PROD, fetchImpl)), "HOST");
  assert.equal(calls.length, 0);
});

test("ninguna variable de entorno cambia el origen aceptado", async () => {
  const { calls, fetchImpl } = recorder([]);
  process.env.ONDA_E2E_BASE = PROD;
  process.env.ONDA_API_TARGET = PROD;
  try {
    assert.equal(code(() => guardedClient(PROD, fetchImpl)), "HOST");
    assert.equal(code(() => guardedClient("http://localhost:5310", fetchImpl)), "PROTOCOL");
  } finally {
    delete process.env.ONDA_E2E_BASE;
    delete process.env.ONDA_API_TARGET;
  }
  assert.equal(calls.length, 0);
});

test("una ruta absoluta o de red hacia otro origen se rechaza antes de la llamada", async () => {
  const { calls, fetchImpl } = recorder([]);
  const client = guardedClient(STAGING, fetchImpl);
  await assert.rejects(() => client.get(`${PROD}/api/v1/me`), (e: GuardError) => e.code === "FOREIGN");
  await assert.rejects(() => client.get("//evil.example/api/v1/me"), (e: GuardError) => e.code === "FOREIGN");
  assert.equal(calls.length, 0);
});

test("un redirect a otro origen aborta la corrida", async () => {
  const { fetchImpl } = recorder([
    () => ({ status: 302, ok: false, headers: new Headers({ location: "https://evil.example/" }) }) as unknown as Response,
  ]);
  const client = guardedClient(STAGING, fetchImpl);
  await assert.rejects(() => client.checkIdentity(), (e: GuardError) => e.code === "REDIRECT");
});

test("sin env la identidad no se acepta", async () => {
  const { fetchImpl } = recorder([() => json({ network: "devnet", executionEnabled: false })]);
  const client = guardedClient(STAGING, fetchImpl);
  await assert.rejects(() => client.checkIdentity(), (e: GuardError) => e.code === "UNIDENTIFIED");
});

test("producción disfrazada aborta por env y por ejecución encendida", async () => {
  const wrongEnv = recorder([() => json({ ...health, env: "production" })]);
  await assert.rejects(() => guardedClient(STAGING, wrongEnv.fetchImpl).checkIdentity(), (e: GuardError) => e.code === "ENV");
  const wrongExec = recorder([() => json({ ...health, executionEnabled: true })]);
  await assert.rejects(() => guardedClient(STAGING, wrongExec.fetchImpl).checkIdentity(), (e: GuardError) => e.code === "EXECUTION");
});

test("si server-info informa otro env, aborta", async () => {
  const { fetchImpl } = recorder([() => json(health), () => json({ ...info, env: "production" })]);
  await assert.rejects(() => guardedClient(STAGING, fetchImpl).checkIdentity(), (e: GuardError) => e.code === "ENV");
});

test("server-info sin env se acepta porque health ya identificó el ambiente", async () => {
  const { env: _omit, ...noEnv } = info;
  const { fetchImpl } = recorder([() => json(health), () => json(noEnv)]);
  const identity = await guardedClient(STAGING, fetchImpl).checkIdentity();
  assert.equal(identity.env, "staging");
});

test("server-info que no es paper aborta", async () => {
  const { fetchImpl } = recorder([() => json(health), () => json({ ...info, mode: "real" })]);
  const client = guardedClient(STAGING, fetchImpl);
  await assert.rejects(() => client.checkIdentity(), (e: GuardError) => e.code === "MODE");
});

test("no se escribe antes de leer la identidad", async () => {
  const { calls, fetchImpl } = recorder([]);
  const client = guardedClient(STAGING, fetchImpl);
  await assert.rejects(() => client.write("POST", "/api/v1/auth/register", {}), (e: GuardError) => e.code === "NO_IDENTITY");
  assert.equal(calls.length, 0);
});

test("con identidad leída la escritura pasa y sin identidad no", async () => {
  const { calls, fetchImpl } = recorder([
    () => json(health),
    () => json(info),
    () => json({ id: "u1" }, 201),
  ]);
  const client = guardedClient(STAGING, fetchImpl);
  await client.checkIdentity();
  const res = await client.write("POST", "/api/v1/auth/register", { email: "e2e@onda.test" });
  assert.equal(res.status, 201);
  assert.deepEqual(calls, [`${STAGING}/health`, `${STAGING}/api/v1/server-info`, `${STAGING}/api/v1/auth/register`]);
});
