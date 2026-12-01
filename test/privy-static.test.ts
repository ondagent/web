import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const dir = new URL("../src/privy/", import.meta.url);
const source = (name: string) => readFileSync(new URL(name, dir), "utf8");
const files = readdirSync(dir);

test("signing hooks are referenced only in the Privy binding, never in the gate or UI", () => {
  const using = files.filter((f) => /useSign(AndSend)?Transaction|useSendTransaction|useSignMessage|signMessage\(/.test(source(f)));
  assert.deepEqual(using, ["PrivyPanel.tsx"]);
  assert.doesNotMatch(source("PrivyPanel.tsx"), /useSignAndSendTransaction|useSendTransaction/);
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

test("la firma del desafío pasa por el modal y sólo desde el puente", () => {
  const panel = source("PrivyPanel.tsx");
  assert.match(panel, /signMessage\(\{[\s\S]*options: \{ uiOptions: challengeUiOptions \}/);
  assert.match(source("config.ts"), /challengeUiOptions[\s\S]*"Vincular esta wallet a Onda \(devnet\)/);
  assert.equal((panel.match(/await signMessage\(/g) ?? []).length, 1);
  assert.match(panel, /ondaWalletBridge/);
  assert.doesNotMatch(readFileSync(new URL("../src/mi-wallet.ts", import.meta.url), "utf8"), /signMessage|useSign/);
});

test("la firma del envío pasa por el modal con su propio texto y sólo desde el puente", () => {
  const panel = source("PrivyPanel.tsx");
  assert.match(panel, /signTransaction\(\{\s*transaction: bytes,[\s\S]*options: \{ uiOptions: transferUiOptions \}/);
  assert.match(source("config.ts"), /transferUiOptions = \{\s*showWalletUIs: true/);
  assert.doesNotMatch(panel, /signAndSendTransaction|sendTransaction/);
});

test("the only call to the signer sits behind gate.confirm", () => {
  assert.match(source("WalletOnda.tsx"), /sign: \(i: TransferIntent\) => adapterRef\.current\.signAndSend\(i\)/);
  assert.equal((source("WalletOnda.tsx").match(/signAndSend\(/g) ?? []).length, 1);
});
