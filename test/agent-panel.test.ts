import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { buildSnippets, mountAgentPanel } from "../src/agent-panel.ts";
import { DES as D } from "../src/demo-i18n.ts";

const HTML = '<!doctype html><section id="p"><button data-agent-create></button><p data-agent-status></p><div data-agent-out hidden></div></section>';
const EP = "https://onda.example/mcp"; const TOKEN = "onda_mcp_SECRET123";
function fixture(opts: { enabled?: boolean; create?: () => Promise<any>; test?: (t: string) => Promise<any> } = {}) {
  const dom = new JSDOM(HTML); const doc = dom.window.document;
  const copied: string[] = []; const tested: string[] = [];
  mountAgentPanel(doc.getElementById("p")!, {
    endpoint: EP, enabled: opts.enabled ?? true, strings: D, fmtDate: (i) => i.slice(0, 10),
    clipboard: { writeText: async (t) => { copied.push(t); } },
    api: { create: opts.create ?? (async () => ({ secret: TOKEN, expiresAt: "2027-02-27T00:00:00Z" })), test: opts.test ?? (async (t) => { tested.push(t); return { ok: true, count: 7 }; }) },
  });
  const q = (s: string) => doc.querySelector(s) as HTMLElement;
  const tick = () => new Promise((r) => setTimeout(r, 0));
  return { doc, q, copied, tested, tick };
}

test("snippets traen el endpoint real y el token, y son JSON válido", () => {
  const s = buildSnippets(EP, TOKEN);
  const claude = JSON.parse(s.claude);
  assert.deepEqual(claude.mcpServers.onda.args.slice(0, 3), ["-y", "mcp-remote", EP]);
  assert.equal(claude.mcpServers.onda.env.ONDA_AUTH, "Bearer " + TOKEN);
  const cursor = JSON.parse(s.cursor);
  assert.equal(cursor.mcpServers.onda.url, EP); assert.equal(cursor.mcpServers.onda.headers.Authorization, "Bearer " + TOKEN);
  assert.ok(s.curl.includes(EP) && s.curl.includes("Bearer " + TOKEN) && s.curl.includes("tools/list"));
});

test("crear token muestra tres pestañas con el secreto, copiar usa el portapapeles y el aviso de una sola vez", async () => {
  const { q, doc, copied, tick } = fixture();
  q("[data-agent-create]").click(); await tick();
  assert.equal(q("[data-agent-out]").hidden, false);
  assert.deepEqual([...doc.querySelectorAll("[role=tab]")].map((t) => t.textContent), ["Claude Desktop", "Cursor", "curl"]);
  assert.ok(q("[data-agent-out]").textContent!.includes(D.agentOnce));
  assert.equal(q("[data-pane=claude]").hidden, false); assert.equal(q("[data-pane=cursor]").hidden, true);
  q("[data-tab=cursor]").click();
  assert.equal(q("[data-pane=cursor]").hidden, false); assert.equal(q("[data-tab=cursor]").getAttribute("aria-selected"), "true");
  q("[data-copy=cursor]").click(); await tick();
  assert.equal(copied.length, 1); assert.ok(copied[0].includes(TOKEN) && copied[0].includes(EP));
  assert.equal(q("[data-copy=cursor]").textContent, D.agentCopied);
});

test("probar conexión llama al backend con el token y muestra cuántas herramientas respondió", async () => {
  const { q, tested, tick } = fixture();
  q("[data-agent-create]").click(); await tick();
  q("[data-agent-test]").click(); await tick();
  assert.deepEqual(tested, [TOKEN]);
  assert.equal(q(".agent-result").textContent, D.agentTestOk(7)); assert.equal(q(".agent-result").dataset.state, "ok");
});

test("una conexión fallida se dice con claridad y no se inventa un OK", async () => {
  const { q, tick } = fixture({ test: async () => ({ ok: false, error: "UNAUTHORIZED: Token inválido" }) });
  q("[data-agent-create]").click(); await tick(); q("[data-agent-test]").click(); await tick();
  assert.equal(q(".agent-result").dataset.state, "fail"); assert.ok(q(".agent-result").textContent!.includes("UNAUTHORIZED"));
});

test("el tope de token de la demo vuelve al botón con el mensaje del servidor", async () => {
  const { q, tick } = fixture({ create: async () => { throw new Error("La demo permite un solo token de agente."); } });
  q("[data-agent-create]").click(); await tick();
  assert.equal(q("[data-agent-status]").textContent, "La demo permite un solo token de agente.");
  assert.equal((q("[data-agent-create]") as HTMLButtonElement).disabled, false); assert.equal(q("[data-agent-out]").hidden, true);
});

test("con el MCP apagado el botón queda deshabilitado y lo explica", () => {
  const { q } = fixture({ enabled: false });
  assert.equal((q("[data-agent-create]") as HTMLButtonElement).disabled, true); assert.equal(q("[data-agent-status]").textContent, D.agentOff);
});
