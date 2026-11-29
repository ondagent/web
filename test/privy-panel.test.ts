import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { build } from "esbuild";
import { JSDOM } from "jsdom";

// jsdom never produces isTrusted=true events, so the test supplies the browser's verdict through the gestureOf seam.
// The real isTrusted check is covered by the untrusted case below (jsdom events are always untrusted) and by privy-gate.test.ts.
let gestureIsTrusted = false;
const dom = new JSDOM("<!doctype html><div id=root></div>", { pretendToBeVisual: true });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });

const cache = new URL("../node_modules/.cache/", import.meta.url).pathname;
mkdirSync(cache, { recursive: true });
const out = join(mkdtempSync(join(cache, "onda-panel-")), "panel.mjs");
await build({
  entryPoints: [new URL("../src/privy/WalletOnda.tsx", import.meta.url).pathname],
  outfile: out, bundle: true, format: "esm", platform: "node", jsx: "automatic", logLevel: "silent",
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  external: ["react", "react-dom"],
});
const React = await import("react");
const { createRoot } = await import("react-dom/client");
const { act } = React;
const { WalletOnda } = await import(pathToFileURL(out).href);

const A = "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm";
const B = "11111111111111111111111111111111";
const el = <T extends Element>(sel: string) => document.querySelector(sel) as T;

async function setup(defaultGesture = false) {
  const calls: string[] = [];
  const adapter = {
    ready: true, authenticated: true, address: A,
    login() {}, logout() {},
    readBalance: async () => 2_000_000_000,
    signAndSend: async (intent: { lamports: number }) => {
      calls.push("sign:" + intent.lamports);
      return { signature: "5igFinalized", slot: 42, finalized: true as const };
    },
  };
  const host = document.getElementById("root")!;
  host.replaceChildren();
  const root = createRoot(host);
  await act(async () => root.render(React.createElement(WalletOnda, { adapter, ...(defaultGesture ? {} : { gestureOf: (e: Event) => ({ isTrusted: gestureIsTrusted && e.type === "click" }) }) })));
  const type = async (input: HTMLInputElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!;
    await act(async () => { setter.call(input, value); input.dispatchEvent(new dom.window.Event("input", { bubbles: true })); });
  };
  const inputs = host.querySelectorAll("input");
  await type(inputs[0] as HTMLInputElement, B);
  await act(async () => { el<HTMLFormElement>("form").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })); });
  return { calls, root };
}

const click = async (button: Element, trusted: boolean) => {
  gestureIsTrusted = trusted;
  await act(async () => { button.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true })); });
};

test("preparing a transfer shows the confirmation and does not sign", async () => {
  const { calls } = await setup();
  assert.ok(el("[data-testid=confirm]"));
  assert.match(el("[data-testid=confirm]").textContent!, /0\.001 SOL/);
  assert.deepEqual(calls, []);
});

test("with the default gesture check, a script-dispatched click does not sign (real isTrusted=false)", async () => {
  const { calls } = await setup(true);
  await click(el("[data-testid=confirm-button]"), true);
  assert.deepEqual(calls, []);
  assert.match(el("[data-testid=error]").textContent!, /real user gesture/);
});

test("a synthetic (untrusted) click on Confirmar does not sign and surfaces an error", async () => {
  const { calls } = await setup();
  await click(el("[data-testid=confirm-button]"), false);
  assert.deepEqual(calls, []);
  assert.match(el("[data-testid=error]").textContent!, /real user gesture/);
  assert.equal(document.querySelector("[data-testid=receipt]"), null);
});

test("cancel never signs", async () => {
  const { calls } = await setup();
  const cancel = [...document.querySelectorAll("button")].find((b) => b.textContent === "Cancelar")!;
  await click(cancel, true);
  assert.deepEqual(calls, []);
  assert.equal(document.querySelector("[data-testid=confirm]"), null);
});

test("a trusted click signs once and shows the finalized receipt", async () => {
  const { calls } = await setup();
  await click(el("[data-testid=confirm-button]"), true);
  assert.deepEqual(calls, ["sign:1000000"]);
  assert.match(el("[data-testid=receipt]").textContent!, /finalized.*5igFinalized.*slot 42/);
  assert.equal(document.querySelector("[data-testid=confirm]"), null);
});
