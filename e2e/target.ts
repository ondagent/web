// Resolución de orígenes y estados esperados de una corrida de aceptación.
// La web puede venir servida por el propio staging (SERVE_WEB=true) o por un
// proxy local; cualquier otro origen aborta antes de abrir el navegador.
import { ALLOWED_HOSTS } from "./guard.ts";

export const STAGING_ORIGIN = `https://${ALLOWED_HOSTS[0]}`;

export type Targets = {
  api: string;
  web: string;
  sameOrigin: boolean;
  servedBy: "staging" | "local-proxy";
};

const LOCAL_HOSTS = ["localhost", "127.0.0.1"];

export function resolveTargets(env: Record<string, string | undefined> = process.env): Targets {
  const api = new URL(env.ONDA_STAGING_URL ?? STAGING_ORIGIN);
  if (api.protocol !== "https:") throw new Error(`[API_PROTOCOL] ${api.protocol} no es https`);
  if (!(ALLOWED_HOSTS as readonly string[]).includes(api.host)) {
    throw new Error(`[API_HOST] ${api.host} no está en la lista blanca`);
  }
  const web = new URL(env.ONDA_WEB_URL ?? api.origin);
  const local = web.protocol === "http:" && LOCAL_HOSTS.includes(web.hostname);
  if (web.origin !== api.origin && !(local && env.ONDA_LOCAL_WEB === "1")) {
    throw new Error(`[WEB_HOST] ${web.origin} no es ${api.origin}; el proxy local se habilita con ONDA_LOCAL_WEB=1`);
  }
  const sameOrigin = web.origin === api.origin;
  return { api: api.origin, web: web.origin, sameOrigin, servedBy: sameOrigin ? "staging" : "local-proxy" };
}

// La web tiene que estar servida en ese origen: con SERVE_WEB apagado la raíz
// responde 404 y la corrida no mediría nada.
export async function checkServed(targets: Targets, get: (path: string) => Promise<Response>) {
  const res = await get("/?lang=es");
  const contentType = res.headers.get("content-type") ?? "";
  if (res.status !== 200 || !contentType.includes("text/html")) {
    throw new Error(`[WEB_NOT_SERVED] ${targets.web}/ respondió ${res.status} ${contentType}`);
  }
  return { url: `${targets.web}/?lang=es`, status: res.status };
}

export async function checkHealth(get: (path: string) => Promise<Response>) {
  const health = await (await get("/health")).json();
  for (const key of ["env", "network", "executionEnabled"]) {
    if (health[key] === undefined) throw new Error(`[UNIDENTIFIED] /health no informa ${key}`);
  }
  if (health.env !== "staging" || health.network !== "devnet" || health.executionEnabled !== false) {
    throw new Error(`[IDENTITY] /health dice env=${health.env} network=${health.network} executionEnabled=${health.executionEnabled}`);
  }
  return health;
}

const SECRET_KEYS = "csrfToken|csrf|token|accessToken|refreshToken|sessionToken|idToken|authorization|secret|apiKey|password";
const SECRETS = new RegExp(
  String.raw`(\\?)"(${SECRET_KEYS})(\\?)"(\s*:\s*)(\\?)"(?:[^"\\]|\\.)*?(\\?)"`,
  "gi",
);
const SECRET_LEFT = new RegExp(String.raw`(?:${SECRET_KEYS})(\\?)"\s*:\s*(\\?)"(?![«])`, "i");

// La evidencia de red se guarda sin credenciales: la sesión demo devuelve
// csrfToken y cualquier token de sesión tiene que quedar redactado antes de
// escribir el JSON. Los cuerpos anidados llegan con las comillas escapadas, así
// que el patrón cubre esa forma además de la normal.
export function redact(body: string): string {
  return body.replace(SECRETS, '$1"$2$3"$4$5"«redactado»$6"');
}

// Control sobre el archivo final: ningún cuerpo escrito puede quedar con un
// valor donde va una credencial.
export function findSecrets(text: string): string[] {
  const hits: string[] = [];
  const re = new RegExp(SECRET_LEFT.source, "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) hits.push(text.slice(Math.max(0, m.index - 20), m.index + 40));
  return hits;
}

const BALANCES = /\/api\/v1\/(connected-wallet|wallets\/[^/]+)\/balances$/;

// Los estados que Backend declaró esperados no cuentan como falla: los balances
// sin cadena son informativos y el portafolio paper se muestra con precios de
// referencia en vez de presentarse como error.
export function classify(call: { path: string; status: number; body: string }): "ok" | "informational" | "fail" {
  if (call.status < 400) return "ok";
  if (BALANCES.test(call.path) && call.status === 503 && call.body.includes("SIMULATED_NO_CHAIN")) return "informational";
  return "fail";
}

export type LoggedCall = { m?: string; method?: string; p: string; path?: string; s?: number; status?: number; b?: string; body?: string };

export function summarize(log: LoggedCall[]) {
  const rows = log.map((c) => {
    const call = { path: c.p ?? c.path ?? "", status: c.s ?? c.status ?? 0, body: c.b ?? c.body ?? "" };
    return { method: c.m ?? c.method ?? "", ...call, result: classify(call) };
  });
  return {
    total: rows.length,
    informational: rows.filter((r) => r.result === "informational"),
    failures: rows.filter((r) => r.result === "fail"),
    rows,
  };
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

// El contrato del puente de wallet es base58 (lo verifica el backend con
// base58Decode), así que la firma del harness no puede salir en base64.
export function base58Encode(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}
