import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { mountAccountPanel, type AccountGateway, type AccountStrings } from "../src/account-panel.ts";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

const strings: AccountStrings = {
  loading: "Cargando…", error: "No pude leer tu cuenta.", expired: "Tu sesión venció.", retry: "Reintentar",
  sessionDemo: (h) => `Demo · expira en ${h} h`, sessionLive: "Iniciada",
  handleSave: "Guardar", handleSaved: "Handle actualizado.",
  verified: "Verificado", unverified: "Sin verificar", resend: "Reenviar enlace", resent: "Enlace reenviado",
  sessionCurrent: "esta sesión", sessionRevoke: "Cerrar",
  sessionRevoked: "Sesión cerrada", noSessions: "No hay otras sesiones abiertas.",
  limitsUsed: (used, daily) => `Usaste ${used} de ${daily} hoy`,
  limitsPerOrder: (amount) => `hasta ${amount} por orden`,
  limitsResets: (when) => `se reinicia a las ${when}`,
  limitNotice: "límite provisional de USD 15, revisar antes de abrir al público",
  deleteWord: "BORRAR", actionFailed: "No se pudo completar.",
};

const money = (usd: number) => `US$ ${usd.toFixed(2)}`;
const flush = () => new Promise((r) => setTimeout(r, 0));

// Shapes copied from ondagent/api#10 docs/contract/fixtures (C0, unstable).
const base = (): AccountGateway => ({
  load: async () => ({ email: "dino@example.dev", demo: false, expiresAt: null, accountV2: true, emailVerified: true, handle: "dino" }),
  limits: async () => ({
    dailyUsd: 15, perOrderUsd: 15, usedTodayUsd: 3.5, remainingTodayUsd: 11.5, provisional: true,
    notice: "límite provisional de USD 15, revisar antes de abrir al público",
    window: { resetsAt: "2026-12-02T00:00:00.000Z" },
  }),
  sessions: async () => [
    { id: "s_01", createdAt: "2026-12-01T12:00:00.000Z", ip: "190.0.0.4", userAgent: "Safari/605", current: true },
    { id: "s_02", createdAt: "2026-11-30T09:12:00.000Z", ip: "190.0.0.9", userAgent: "Chrome/140", current: false },
  ],
  revokeSession: async () => {},
  saveHandle: async () => {},
  resendVerification: async () => {},
  exportData: async () => {},
  deleteAccount: async () => {},
});

function fixture(gateway: AccountGateway = base()) {
  const { window } = new JSDOM(html);
  const find = <T extends HTMLElement = HTMLElement>(id: string) => window.document.getElementById(id)! as T;
  const panel = mountAccountPanel(find("appShell"), strings, gateway, () => {}, money);
  const key = (el: HTMLElement, k: string, init: KeyboardEventInit = {}) =>
    el.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, cancelable: true, bubbles: true, ...init }));
  return { find, panel, key, doc: window.document };
}

test("el límite se lee de /me/limits con el aviso exacto", async () => {
  const { find, panel } = fixture();
  panel.show();
  await flush(); await flush();
  assert.equal(find("accountLimits").hidden, false);
  assert.match(find("accountLimitsBody").textContent!, /Usaste US\$ 3\.50 de US\$ 15\.00 hoy/);
  assert.match(find("accountLimitsBody").textContent!, /hasta US\$ 15\.00 por orden/);
  assert.equal(find("accountLimitNotice").textContent, "límite provisional de USD 15, revisar antes de abrir al público");
  assert.equal(find("accountVerified").textContent, "Verificado");
  assert.equal((find("accountHandle") as HTMLInputElement).value, "dino");
});

test("una cuenta sin verificar ofrece reenviar el enlace una vez", async () => {
  let sent = 0;
  const gateway = base();
  gateway.load = async () => ({ email: "dino@example.dev", demo: false, expiresAt: null, accountV2: true, emailVerified: false, handle: null });
  gateway.resendVerification = async () => { sent++; };
  const { find, panel } = fixture(gateway);
  panel.show();
  await flush(); await flush();
  assert.equal(find("accountVerified").textContent, "Sin verificar");
  assert.equal(find("accountResend").classList.contains("hidden"), false);
  find("accountResend").click();
  await flush();
  assert.equal(sent, 1);
  assert.equal(find("accountResend").textContent, "Enlace reenviado");
});

test("las sesiones se listan, no se revoca la propia y se puede cerrar otra", async () => {
  const revoked: string[] = [];
  const gateway = base();
  gateway.revokeSession = async (id) => { revoked.push(id); };
  const { find, panel } = fixture(gateway);
  panel.show();
  await flush(); await flush();
  const rows = find("accountSessionList").querySelectorAll(".account-session");
  assert.equal(rows.length, 2);
  assert.equal(rows[0].querySelector("button"), null);
  assert.match(rows[0].textContent!, /esta sesión/);
  (rows[1].querySelector("button") as HTMLButtonElement).click();
  await flush();
  assert.deepEqual(revoked, ["s_02"]);
  assert.match(rows[1].textContent!, /Sesión cerrada/);
});

test("borrar la cuenta exige la palabra exacta y exporta a demanda", async () => {
  let deleted = 0;
  let exported = 0;
  const gateway = base();
  gateway.deleteAccount = async (password) => { assert.equal(password, "synthetic-password"); deleted++; };
  gateway.exportData = async () => { exported++; };
  const { find, panel } = fixture(gateway);
  panel.show();
  await flush(); await flush();
  const word = find<HTMLInputElement>("accountDeleteWord");
  const password = find<HTMLInputElement>("accountDeletePassword");
  password.value = "synthetic-password";
  const remove = find<HTMLButtonElement>("accountDelete");
  assert.equal(remove.disabled, true);
  word.value = "borrar";
  word.dispatchEvent(new (word.ownerDocument.defaultView as any).Event("input"));
  assert.equal(remove.disabled, true);
  word.value = "otra cosa";
  word.dispatchEvent(new (word.ownerDocument.defaultView as any).Event("input"));
  assert.equal(remove.disabled, true);
  word.value = "BORRAR";
  word.dispatchEvent(new (word.ownerDocument.defaultView as any).Event("input"));
  remove.click();
  await flush();
  find("accountExport").click();
  await flush();
  assert.equal(deleted, 1);
  assert.equal(exported, 1);
});

test("con el contrato viejo las secciones nuevas no aparecen y la cuenta sigue funcionando", async () => {
  const notFound = () => Promise.reject(Object.assign(new Error("no route"), { status: 404, code: "NOT_FOUND" }));
  const { find, panel } = fixture({
    load: async () => ({ email: "demo@onda.test", demo: true, expiresAt: new Date(Date.now() + 3600e3).toISOString() }),
    limits: notFound, sessions: notFound,
  } as AccountGateway);
  panel.show();
  await flush(); await flush();
  assert.equal(find("accountBody").hidden, false);
  assert.equal(find("accountLimits").hidden, true);
  assert.equal(find("accountSessions").hidden, true);
  assert.equal(find("accountData").hidden, true);
  assert.equal(find("accountVerifiedRow").hidden, true);
  assert.equal(find("accountEmail").textContent, "demo@onda.test");
  assert.equal(find("accountMsg").textContent, "");
});

test("el handle se guarda y el error del servidor se muestra sin códigos crudos", async () => {
  const gateway = base();
  const saved: string[] = [];
  gateway.saveHandle = async (h) => { saved.push(h); };
  const { find, panel } = fixture(gateway);
  panel.show();
  await flush(); await flush();
  const input = find<HTMLInputElement>("accountHandle");
  input.value = " dino-onda ";
  find("accountHandleSave").click();
  await flush();
  assert.deepEqual(saved, ["dino-onda"]);
  gateway.saveHandle = async () => { throw Object.assign(new Error("Ese handle ya está en uso"), { code: "HANDLE_TAKEN" }); };
  panel.close();
  panel.show();
  await flush(); await flush();
  find<HTMLInputElement>("accountHandle").value = "dino";
  find("accountHandleSave").click();
  await flush();
  assert.match(find("accountMsg").textContent!, /handle ya está en uso/);
});

test("reabrir el panel no duplica los envíos de exportar ni de borrar", async () => {
  let exported = 0;
  let deleted = 0;
  const gateway = base();
  gateway.exportData = async () => { exported++; };
  gateway.deleteAccount = async (password) => { assert.equal(password, "synthetic-password"); deleted++; };
  const { find, panel } = fixture(gateway);
  for (let i = 0; i < 3; i++) {
    panel.show();
    await flush(); await flush();
    panel.close();
  }
  panel.show();
  await flush(); await flush();
  find("accountExport").click();
  await flush();
  const word = find<HTMLInputElement>("accountDeleteWord");
  const password = find<HTMLInputElement>("accountDeletePassword");
  password.value = "synthetic-password";
  word.value = "BORRAR";
  word.dispatchEvent(new (word.ownerDocument.defaultView as any).Event("input"));
  find("accountDelete").click();
  await flush();
  assert.equal(exported, 1);
  assert.equal(deleted, 1);
});

test("un 500 en el límite o en las sesiones no tumba la sesión ya mostrada", async () => {
  const gateway = base();
  gateway.limits = async () => { throw Object.assign(new Error("boom"), { status: 500 }); };
  gateway.sessions = async () => { throw Object.assign(new Error("boom"), { status: 500 }); };
  const { find, panel } = fixture(gateway);
  panel.show();
  await flush(); await flush();
  assert.equal(find("accountBody").hidden, false);
  assert.equal(find("accountEmail").textContent, "dino@example.dev");
  assert.equal(find("accountMsg").textContent, "");
  assert.equal(find("accountLimits").hidden, true);
  assert.equal(find("accountSessions").hidden, true);
});

test("reenviar la verificación vuelve a estar disponible al reabrir", async () => {
  let resent = 0;
  const gateway = base();
  gateway.load = async () => ({ email: "dino@example.dev", demo: false, expiresAt: null, accountV2: true, emailVerified: false, handle: "dino" });
  gateway.resendVerification = async () => { resent++; };
  const { find, panel } = fixture(gateway);
  panel.show();
  await flush(); await flush();
  find("accountResend").click();
  await flush();
  assert.equal(resent, 1);
  assert.equal((find("accountResend") as HTMLButtonElement).disabled, true);
  panel.close();
  panel.show();
  await flush(); await flush();
  assert.equal((find("accountResend") as HTMLButtonElement).disabled, false);
  assert.equal(find("accountResend").textContent, "Reenviar enlace");
  find("accountResend").click();
  await flush();
  assert.equal(resent, 2);
});
