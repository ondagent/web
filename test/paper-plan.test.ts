import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { mountPaperPlan, planCheckText, planErrorText } from "../src/paper-plan.ts";

test("a legacy backend, disabled flag or unknown version never mounts or fetches a plan", () => {
  for (const version of [undefined, false, 0, 2, "1"]) {
    const doc = new JSDOM('<button class="hidden"></button>').window.document;
    const trigger = doc.querySelector("button")!;
    mountPaperPlan(trigger, version, async () => assert.fail("unexpected request"), false, "es-AR");
    trigger.click();
    assert.equal(doc.querySelector("dialog"), null);
    assert.ok(trigger.classList.contains("hidden"));
  }
});

test("the month preserves exact ledger values and separates a known fee subtotal from an unknown total", async () => {
  const dom = new JSDOM('<button class="hidden"></button>');
  const { document } = dom.window;
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  const trigger = document.querySelector("button")!;
  mountPaperPlan(trigger, 1, async (_method, path) => path.endsWith("/paper-plan") ? {
    plan: null, assets: ["SPYx"],
  } : {
    closed: true, buyUsd: "9007199254740993.000001", sellUsd: "0.000000",
    reconciledFills: 2, unreconciledFills: 0, revisions: [],
    fees: { knownLamports: "9007199254740993", totalLamports: null, fillsWithKnownFee: 1, fillsWithoutKnownFee: 1 },
  }, true, "en-US");
  trigger.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  const report = document.querySelector(".plan-report")!.textContent!;
  assert.match(report, /US\$ 9,007,199,254,740,993\.000001/);
  assert.match(report, /UnknownKnown fee subtotal: 9,007,199\.254740993 SOL/);
  assert.match(report, /1 fill missing a fee/);
  dom.window.close();
});

test("plan verdicts are localized and keep projected weight distinct from the cap", () => {
  const data = { reason: "within_cap", symbol: "SPYx", projectedBps: 1819, capBps: 1818 };
  assert.match(planCheckText(data, false, "es-AR"), /proyección 18,19% · tope 18,18%/);
  const error = Object.assign(new Error("server"), { code: "PLAN_CAP_EXCEEDED", details: data });
  assert.match(planErrorText(error, true, "en-US"), /would reach 18\.19% \(cap 18\.18%\)/);
});
