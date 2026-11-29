export type Snippets = { claude: string; cursor: string; curl: string };
export type AgentStrings = {
  agentTabs: { claude: string; cursor: string; curl: string };
  agentWhereClaude: string; agentWhereCursor: string; agentWhereCurl: string;
  agentCopy: string; agentCopied: string; agentCopyFail: string; agentOnce: string;
  agentTest: string; agentTesting: string; agentTestOk: (n: number) => string; agentTestFail: (m: string) => string;
  agentCreate: string; agentCreating: string; agentOff: string; agentExpires: (d: string) => string;
};
export type AgentApi = {
  create(): Promise<{ secret: string; expiresAt?: string }>;
  test(token: string): Promise<{ ok: boolean; count?: number; error?: string }>;
};

// Bloques copy-paste con el endpoint real y el token de una sola vez. El token vive solo en memoria de esta pantalla.
export function buildSnippets(endpoint: string, token: string): Snippets {
  return {
    claude: JSON.stringify({ mcpServers: { onda: { command: "npx", args: ["-y", "mcp-remote", endpoint, "--header", "Authorization:${ONDA_AUTH}"], env: { ONDA_AUTH: `Bearer ${token}` } } } }, null, 2),
    cursor: JSON.stringify({ mcpServers: { onda: { url: endpoint, headers: { Authorization: `Bearer ${token}` } } } }, null, 2),
    curl: [`curl -sS ${endpoint} \\`, `  -H "Authorization: Bearer ${token}" \\`, `  -H "Content-Type: application/json" \\`, `  -H "Accept: application/json, text/event-stream" \\`, `  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'`].join("\n"),
  };
}

export function mountAgentPanel(root: HTMLElement, o: { endpoint: string | null; enabled: boolean; strings: AgentStrings; api: AgentApi; fmtDate: (iso: string) => string; clipboard?: { writeText(t: string): Promise<void> } }) {
  const t = o.strings; const doc = root.ownerDocument;
  const create = root.querySelector<HTMLButtonElement>("[data-agent-create]")!;
  const out = root.querySelector<HTMLElement>("[data-agent-out]")!;
  const status = root.querySelector<HTMLElement>("[data-agent-status]")!;
  create.textContent = t.agentCreate;
  if (!o.enabled || !o.endpoint) { create.disabled = true; status.textContent = t.agentOff; return; }
  const endpoint = o.endpoint;

  create.addEventListener("click", async () => {
    create.disabled = true; create.textContent = t.agentCreating; status.textContent = "";
    try {
      const r = await o.api.create();
      render(r.secret, r.expiresAt);
      create.hidden = true;
    } catch (e: any) { status.textContent = e.message; create.disabled = false; create.textContent = t.agentCreate; }
  });

  function render(token: string, expiresAt?: string) {
    const snip = buildSnippets(endpoint, token);
    const where = { claude: t.agentWhereClaude, cursor: t.agentWhereCursor, curl: t.agentWhereCurl };
    out.hidden = false; out.replaceChildren();
    const tablist = doc.createElement("div"); tablist.setAttribute("role", "tablist"); tablist.className = "agent-tabs";
    const panes: HTMLElement[] = []; const tabs: HTMLButtonElement[] = [];
    (["claude", "cursor", "curl"] as const).forEach((k, i) => {
      const tab = doc.createElement("button"); tab.type = "button"; tab.setAttribute("role", "tab"); tab.dataset.tab = k; tab.textContent = t.agentTabs[k];
      const pane = doc.createElement("div"); pane.setAttribute("role", "tabpanel"); pane.dataset.pane = k; pane.className = "agent-pane";
      const note = doc.createElement("p"); note.className = "rail-note"; note.textContent = where[k];
      const pre = doc.createElement("pre"); pre.className = "agent-code"; pre.tabIndex = 0; const code = doc.createElement("code"); code.textContent = snip[k]; pre.append(code);
      const copy = doc.createElement("button"); copy.type = "button"; copy.className = "btn-ghost agent-copy"; copy.dataset.copy = k; copy.textContent = t.agentCopy;
      copy.addEventListener("click", async () => {
        try { await (o.clipboard ?? navigator.clipboard).writeText(snip[k]); copy.textContent = t.agentCopied; }
        catch { copy.textContent = t.agentCopyFail; }
        setTimeout(() => { copy.textContent = t.agentCopy; }, 2000);
      });
      pane.append(note, pre, copy); panes.push(pane); tabs.push(tab);
      tab.addEventListener("click", () => select(i));
      tab.addEventListener("keydown", (e) => { const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (d) { const n = (i + d + 3) % 3; select(n); tabs[n].focus(); } });
      tablist.append(tab);
    });
    function select(n: number) { tabs.forEach((b, j) => { b.setAttribute("aria-selected", String(j === n)); b.tabIndex = j === n ? 0 : -1; panes[j].hidden = j !== n; }); }
    select(0);
    const once = doc.createElement("p"); once.className = "rail-note agent-once"; once.textContent = t.agentOnce + (expiresAt ? " " + t.agentExpires(o.fmtDate(expiresAt)) : "");
    const test = doc.createElement("button"); test.type = "button"; test.className = "btn-ghost"; test.dataset.agentTest = ""; test.textContent = t.agentTest;
    const result = doc.createElement("p"); result.className = "rail-note agent-result"; result.setAttribute("role", "status");
    test.addEventListener("click", async () => {
      test.disabled = true; test.textContent = t.agentTesting; result.textContent = ""; result.dataset.state = "";
      try {
        const r = await o.api.test(token);
        result.dataset.state = r.ok ? "ok" : "fail";
        result.textContent = r.ok ? t.agentTestOk(r.count ?? 0) : t.agentTestFail(r.error || "?");
      } catch (e: any) { result.dataset.state = "fail"; result.textContent = t.agentTestFail(e.message); }
      test.disabled = false; test.textContent = t.agentTest;
    });
    out.append(once, tablist, ...panes, test, result);
  }
}
