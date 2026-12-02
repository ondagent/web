// Cliente para corridas de punta a punta contra staging devnet.
// Fija el origen al construirse, no acepta overrides por entorno y exige la
// identidad del servidor antes de cualquier escritura.
export const ALLOWED_HOSTS = ["onda-stg.salmonstone-e1f2276b.centralus.azurecontainerapps.io"] as const;
export const IDENTITY = { env: "staging", network: "devnet", executionEnabled: false, mode: "paper" } as const;

export type Identity = { env: string; network: string; executionEnabled: boolean; mode: string };
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
export type WriteMethod = "POST" | "PUT" | "PATCH" | "DELETE";

export class GuardError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(`[${code}] ${message}`);
    this.code = code;
    this.name = "GuardError";
  }
}

const isRedirect = (status: number) => status >= 300 && status < 400;

export function guardedClient(base: string, fetchImpl: FetchLike = fetch) {
  const root = new URL(base);
  if (root.protocol !== "https:") throw new GuardError("PROTOCOL", `${root.protocol} no es https`);
  if (!(ALLOWED_HOSTS as readonly string[]).includes(root.host)) {
    throw new GuardError("HOST", `${root.host} no está en la lista blanca`);
  }
  let identity: Identity | null = null;

  function resolve(path: string): URL {
    if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith("//")) {
      throw new GuardError("FOREIGN", `${path} no es una ruta de este origen`);
    }
    const url = new URL(path, root);
    if (url.origin !== root.origin) throw new GuardError("FOREIGN", `${url.origin} no es ${root.origin}`);
    return url;
  }

  async function send(method: string, path: string, body?: unknown): Promise<Response> {
    const url = resolve(path);
    const res = await fetchImpl(url.toString(), {
      method,
      redirect: "manual",
      headers: body === undefined ? { accept: "application/json" } : { accept: "application/json", "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (isRedirect(res.status)) {
      throw new GuardError("REDIRECT", `${method} ${path} redirige a ${res.headers.get("location") ?? "otro origen"}`);
    }
    return res;
  }

  async function readJson(path: string): Promise<any> {
    const res = await send("GET", path);
    if (!res.ok) throw new GuardError("STATUS", `${path} respondió ${res.status}`);
    try {
      return await res.json();
    } catch {
      throw new GuardError("BAD_JSON", `${path} no devolvió JSON`);
    }
  }

  async function checkIdentity(): Promise<Identity> {
    const health = await readJson("/health");
    for (const key of ["env", "network", "executionEnabled"]) {
      if (health[key] === undefined) throw new GuardError("UNIDENTIFIED", `/health no informa ${key}`);
    }
    if (health.env !== IDENTITY.env) throw new GuardError("ENV", `/health dice env=${health.env}`);
    if (health.network !== IDENTITY.network) throw new GuardError("NETWORK", `/health dice network=${health.network}`);
    if (health.executionEnabled !== IDENTITY.executionEnabled) {
      throw new GuardError("EXECUTION", `/health dice executionEnabled=${health.executionEnabled}`);
    }

    const info = await readJson("/api/v1/server-info");
    for (const key of ["network", "mode", "executionEnabled"]) {
      if (info[key] === undefined) throw new GuardError("UNIDENTIFIED", `/server-info no informa ${key}`);
    }
    if (info.env !== undefined && info.env !== IDENTITY.env) throw new GuardError("ENV", `/server-info dice env=${info.env}`);
    if (info.network !== IDENTITY.network) throw new GuardError("NETWORK", `/server-info dice network=${info.network}`);
    if (info.mode !== IDENTITY.mode) throw new GuardError("MODE", `/server-info dice mode=${info.mode}`);
    if (info.executionEnabled !== IDENTITY.executionEnabled) {
      throw new GuardError("EXECUTION", `/server-info dice executionEnabled=${info.executionEnabled}`);
    }

    identity = { env: info.env ?? health.env, network: info.network, executionEnabled: info.executionEnabled, mode: info.mode };
    return identity;
  }

  async function write(method: WriteMethod, path: string, body?: unknown): Promise<Response> {
    if (!identity) throw new GuardError("NO_IDENTITY", `${method} ${path} antes de leer la identidad`);
    return send(method, path, body);
  }

  return {
    origin: root.origin,
    get identity(): Identity | null {
      return identity;
    },
    get: (path: string) => send("GET", path),
    checkIdentity,
    write,
  };
}
