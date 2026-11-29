import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const dir = new URL("../src/privy/", import.meta.url);
const source = (name: string) => readFileSync(new URL(name, dir), "utf8");
const files = readdirSync(dir);

test("signing hooks are referenced only in the Privy binding, never in the gate or UI", () => {
  const using = files.filter((f) => /useSign(AndSend)?Transaction|useSendTransaction|signMessage/.test(source(f)));
  assert.deepEqual(using, ["PrivyPanel.tsx"]);
  assert.doesNotMatch(source("PrivyPanel.tsx"), /useSignAndSendTransaction|useSendTransaction|useSignMessage/);
});

test("no silent-sign setting: wallet UIs are never disabled and no headless/delegated signing is used", () => {
  for (const f of files) {
    const text = source(f);
    assert.doesNotMatch(text, /showWalletUIs\s*:\s*false/, f);
    assert.doesNotMatch(text, /useHeadlessDelegatedActions|useDelegatedActions|useSessionSigners|useSigners|additionalSigners|signers\s*:/, f);
  }
  assert.match(source("config.ts"), /embeddedWallets:\s*\{\s*showWalletUIs:\s*true/);
  assert.match(source("config.ts"), /signUiOptions[\s\S]*showWalletUIs:\s*true/);
  assert.match(source("PrivyPanel.tsx"), /uiOptions:\s*signUiOptions/);
  assert.doesNotMatch(source("PrivyPanel.tsx"), /gestureOf/);
});

test("the only call to the signer sits behind gate.confirm", () => {
  assert.match(source("WalletOnda.tsx"), /sign: \(i: TransferIntent\) => adapterRef\.current\.signAndSend\(i\)/);
  assert.equal((source("WalletOnda.tsx").match(/signAndSend\(/g) ?? []).length, 1);
});

test("the backend and MCP hold no Privy signer or secret", () => {
  const roots = ["../../api/src/", "../../../agent/"];
  const offenders: string[] = [];
  const walk = (url: URL) => {
    for (const entry of readdirSync(url, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === "dist") continue;
      const child = new URL(entry.name + (entry.isDirectory() ? "/" : ""), url);
      if (entry.isDirectory()) walk(child);
      else if (/\.(ts|js|mjs|json)$/.test(entry.name) && /privy/i.test(readFileSync(child, "utf8"))) offenders.push(child.pathname);
    }
  };
  for (const r of roots) walk(new URL(r, import.meta.url));
  assert.deepEqual(offenders, []);
});
