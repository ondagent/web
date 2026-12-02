import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { mountAccountPanel, type AccountData, type AccountStrings } from "../src/account-panel.ts";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const strings = {
  loading: "Cargando…",
  error: "No pude leer tu cuenta.",
  expired: "Tu sesión venció.",
  retry: "Reintentar",
  sessionDemo: (h: number) => `Demo · expira en ${h} h`,
  sessionLive: "Iniciada",
  handleSave: "Guardar", handleSaved: "Guardado.",
  verified: "Verificado", unverified: "Sin verificar", resend: "Reenviar", resent: "Reenviado",
  sessionCurrent: "esta sesión", sessionRevoke: "Cerrar", sessionRevoked: "Cerrada",
  noSessions: "Sin sesiones",
  limitsUsed: (u: string, d: string) => `Usaste ${u} de ${d} hoy`, limitsPerOrder: (a: string) => `hasta ${a} por orden`,
  limitsResets: (w: string) => `se reinicia a las ${w}`,
  limitNotice: "límite provisional de USD 15, revisar antes de abrir al público",
  deleteWord: "BORRAR",
  actionFailed: "No se pudo completar.",
  needHandleAccount: "Esta función necesita una cuenta con handle.",
} as AccountStrings;

function fixture(load: () => Promise<AccountData>) {
  const { window } = new JSDOM(html);
  const find = <T extends HTMLElement = HTMLElement>(id: string) => window.document.getElementById(id)! as T;
  let logouts = 0;
  const panel = mountAccountPanel(find("appShell"), strings, { load }, () => { logouts++; }, (usd) => `US$ ${usd.toFixed(2)}`);
  const key = (el: HTMLElement, k: string, init: KeyboardEventInit = {}) => el.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, cancelable: true, bubbles: true, ...init }));
  return { find, doc: window.document, panel, key, logouts: () => logouts };
}

test("la cuenta muestra email y sesión leídos de /me", async () => {
  const { find, panel } = fixture(async () => ({ email: "dino@onda.test", demo: false, expiresAt: null }));
  assert.ok(find("accountPanel").classList.contains("hidden"));
  panel.showTrigger();
  assert.equal(find("accountBtn").classList.contains("hidden"), false);

  find("accountBtn").click();
  assert.equal(find("accountPanel").classList.contains("hidden"), false);
  assert.equal(find("accountState").textContent, strings.loading);
  assert.ok(find("accountBody").hidden);

  await new Promise((r) => setTimeout(r, 0));
  assert.equal(find("accountEmail").textContent, "dino@onda.test");
  assert.equal(find("accountSessionKind").textContent, strings.sessionLive);
  assert.equal(find("accountBody").hidden, false);
  assert.equal(find("accountState").textContent, "");
});

test("una sesión demo dice cuánto le queda y nada más", async () => {
  const expiresAt = new Date(Date.now() + 3 * 3600000).toISOString();
  const { find, panel } = fixture(async () => ({ email: "demo@onda.test", demo: true, expiresAt }));
  panel.show();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(find("accountSessionKind").textContent, strings.sessionDemo(3));
  for (const id of ["accountLimits", "accountSessions", "accountData", "accountHandleRow"]) {
    assert.equal(find(id).hidden, true, id + " no debe mostrarse sin contrato");
  }
  assert.equal(find("accountVerifiedRow").hidden, true);
});

test("un error de lectura se anuncia y se puede reintentar", async () => {
  let calls = 0;
  const { find, panel } = fixture(async () => {
    calls++;
    if (calls === 1) throw new Error("offline");
    return { email: "dino@onda.test", demo: false, expiresAt: null };
  });
  panel.show();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(find("accountMsg").textContent, strings.error);
  assert.equal(find("accountMsg").getAttribute("role"), "alert");
  assert.equal(find("accountRetry").classList.contains("hidden"), false);
  assert.ok(find("accountBody").hidden);

  find("accountRetry").click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(find("accountMsg").textContent, "");
  assert.equal(find("accountEmail").textContent, "dino@onda.test");
});

test("Escape cierra el panel y devuelve el foco al botón de cuenta", async () => {
  const { find, panel, key } = fixture(async () => ({ email: "dino@onda.test", demo: false, expiresAt: null }));
  panel.showTrigger();
  find("accountBtn").focus();
  find("accountBtn").click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(find("accountTitle").ownerDocument.activeElement, find("accountClose"));

  key(find("accountClose"), "Escape");
  assert.ok(find("accountPanel").classList.contains("hidden"));
  assert.equal(find("accountTitle").ownerDocument.activeElement, find("accountBtn"));
  assert.ok(find("accountBody").hidden);
});

test("salir desde la cuenta delega en el mismo cierre de sesión", () => {
  const { find, panel, logouts } = fixture(async () => ({ email: "a@b.test", demo: false, expiresAt: null }));
  panel.show();
  find("accountLogout").click();
  assert.equal(logouts(), 1);
});

test("una sesión vencida pide volver a entrar y ofrece salir", async () => {
  const { find, panel } = fixture(async () => { throw Object.assign(new Error("Sesión vencida"), { code: "UNAUTHORIZED" }); });
  panel.show();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(find("accountMsg").textContent, strings.expired);
  assert.ok(find("accountRetry").classList.contains("hidden"));
  assert.ok(find("accountBody").hidden);
  assert.equal(find("accountTitle").ownerDocument.activeElement, find("accountLogout"));
});

test("el foco no se escapa del diálogo abierto", async () => {
  const { find, panel, key } = fixture(async () => ({ email: "dino@onda.test", demo: false, expiresAt: null }));
  panel.showTrigger();
  find("accountBtn").focus();
  find("accountBtn").click();
  await new Promise((r) => setTimeout(r, 0));
  find("accountClose").focus();
  key(find("accountClose"), "Tab", { shiftKey: true });
  assert.equal(find("accountTitle").ownerDocument.activeElement, find("accountLogout"));
  key(find("accountLogout"), "Tab");
  assert.equal(find("accountTitle").ownerDocument.activeElement, find("accountClose"));
});

test("abrir el diálogo deja la página inerte y lo anuncia en el botón", async () => {
  const { find, panel, key } = fixture(async () => ({ email: "dino@onda.test", demo: false, expiresAt: null }));
  panel.showTrigger();
  find("accountBtn").click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(find("accountBtn").getAttribute("aria-expanded"), "true");
  const main = find("appShell").querySelector(".main");
  assert.equal(main?.hasAttribute("inert"), true);
  key(find("accountClose"), "Escape");
  assert.equal(find("accountBtn").getAttribute("aria-expanded"), "false");
  assert.equal(main?.hasAttribute("inert"), false);
});

test("en una cuenta demo el panel dice por qué no hay handle en vez de esconderlo sin más", async () => {
  const { find, panel } = fixture(async () => ({ email: "demo@onda.test", demo: true, expiresAt: new Date(Date.now() + 3600_000).toISOString() }));
  panel.showTrigger();
  find("accountBtn").click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(find("accountDemoNote").hidden, false);
  assert.equal(find("accountDemoNote").textContent, strings.needHandleAccount);
  assert.equal(find("accountHandleRow").hidden, true);
});

test("en una cuenta con handle el aviso de demo no aparece", async () => {
  const { find, panel } = fixture(async () => ({ email: "ana@onda.test", demo: false, accountV2: true, handle: "ana", expiresAt: null }));
  panel.showTrigger();
  find("accountBtn").click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(find("accountDemoNote").hidden, true);
});
