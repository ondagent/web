import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { mountPlanPage, mountPlanUnavailable, planCheckText, planErrorText } from "../src/paper-plan.ts";

const SHELL = '<!doctype html><body><div class="app"></div></body>';

const PLAN = { revision: 2, effectiveAt: "2026-11-29T17:30:00.000000000Z", targetSymbol: "SPYx", monthlyUsd: "10.00", cap: { symbol: "SPYx", bps: 1000 } };
const HISTORY = [PLAN, { ...PLAN, revision: 1, effectiveAt: "2026-11-20T09:05:00.000000000Z", monthlyUsd: "25.00", cap: null }];
const MONTH = {
  month: "2026-11", closed: false, buyUsd: "9007199254740993.000001", sellUsd: "5.000000",
  reconciledFills: 2, unreconciledFills: 0,
  revisions: [{ plan: PLAN, targetBuyUsd: "10.000000", targetReached: true }, { plan: HISTORY[1], targetBuyUsd: "0.000000", targetReached: null }],
  fees: { knownLamports: "9007199254740993", totalLamports: null, fillsWithKnownFee: 1, fillsWithoutKnownFee: 1 },
};
// The screen opens on the current UTC month, so the fixtures follow the clock
// instead of pinning a month that stops matching once the year turns.
const CURRENT = new Date().toISOString().slice(0, 7);
const FUTURE = (() => {
  const [year, month] = CURRENT.split("-").map(Number);
  return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
})();
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

function mount(opts: { plan?: any; history?: any[]; month?: any; post?: (body: any) => Promise<any>; en?: boolean; offers?: any[]; prepare?: (path: string) => Promise<any> } = {}) {
  const dom = new JSDOM(SHELL);
  const app = dom.window.document.querySelector(".app")!;
  const calls: { method: string; path: string; body?: any }[] = [];
  const api = async (method: string, path: string, body?: unknown) => {
    calls.push({ method, path, body });
    if (path.startsWith("/api/v1/paper-plan/offers/") && method === "POST") return opts.prepare ? opts.prepare(path) : { confirmationId: "c-1", signingPath: "/confirm/c-1" };
    if (method === "POST") return opts.post ? opts.post(body) : { mode: "paper", plan: PLAN };
    if (path === `/api/v1/paper-plan/month?month=${CURRENT}`) return opts.month ?? { ...MONTH, month: CURRENT };
    if (path === `/api/v1/paper-plan/month?month=${FUTURE}`) throw Object.assign(new Error("server said"), { code: "PLAN_MONTH_INVALID" });
    if (path === "/api/v1/paper-plan/month?month=2026-10") throw Object.assign(new Error("No se pudo verificar tu plan paper."), { code: "PLAN_DATA_UNAVAILABLE" });
    if (path === "/api/v1/paper-plan/revisions") return { mode: "paper", items: opts.history ?? HISTORY };
    if (path === "/api/v1/paper-plan/offers") return { mode: "paper", items: opts.offers ?? [] };
    if (path === "/api/v1/paper-plan") return { mode: "paper", plan: opts.plan === undefined ? PLAN : opts.plan, assets: ["SPYx", "AAPLx", "NVDAx"] };
    throw new Error("unexpected " + method + " " + path);
  };
  const visited: string[] = [];
  const mounted = mountPlanPage(app, 1, api, opts.en ?? true, opts.en === false ? "es-AR" : "en-US", { navigate: (path: string) => visited.push(path) });
  return { dom, app, calls, mounted, visited, q: (sel: string) => app.querySelector(sel) as HTMLElement };
}

test("a backend without the capability or an unknown version mounts nothing", () => {
  for (const version of [undefined, false, 0, 2, "1"]) {
    const dom = new JSDOM(SHELL);
    const app = dom.window.document.querySelector(".app")!;
    assert.equal(mountPlanPage(app, version, async () => assert.fail("unexpected request"), false, "es-AR"), false);
    assert.equal(app.children.length, 0);
    dom.window.close();
  }
  const dom = new JSDOM(SHELL);
  const app = dom.window.document.querySelector(".app")!;
  mountPlanUnavailable(app, true);
  assert.match(app.textContent!, /doesn’t offer the paper plan yet/);
  assert.equal(app.querySelector("a")!.getAttribute("href"), "/");
  dom.window.close();
});

test("the screen shows the current plan, its revisions and the month report from the ledger", async () => {
  const { app, q, dom } = mount();
  await flush();
  await flush();
  assert.match(q(".plan-hero").textContent!, /US\$ 10\.00/);
  assert.match(q(".plan-hero").textContent!, /SPYx · 10%/);
  assert.match(q(".plan-hero").textContent!, /Nov 29, 2026/);
  assert.match(q(".plan-hero").textContent!, /UTC/);
  const rows = [...app.querySelectorAll(".plan-table tbody tr")];
  assert.equal(rows.length, 2);
  assert.ok(rows[0].classList.contains("is-current"));
  assert.match(rows[0].textContent!, /current/);
  assert.match(rows[1].textContent!, /US\$ 25\.00/);
  const report = q(".plan-report-body").textContent!;
  assert.match(report, /US\$ 9,007,199,254,740,993\.00/);
  assert.match(report, /Unknown/);
  assert.match(report, /Known fee subtotal: 9,007,199\.254740993 SOL/);
  assert.match(report, /1 fill missing a fee/);
  assert.match(report, /Month in progress/);
  assert.match(report, /US\$ 10\.00 \/ US\$ 10\.00/);
  assert.match(report, /Not verifiable/);
  assert.doesNotMatch(app.textContent!, /PLAN_/);
  dom.window.close();
});

test("a server code never reaches the reader raw, in either language", async () => {
  const { q, dom } = mount();
  await flush();
  await flush();
  const year = q("[name=reportYear]") as HTMLInputElement;
  const month = q("[name=reportMonth]") as HTMLSelectElement;
  month.value = "10";
  year.value = "2026";
  year.dispatchEvent(new dom.window.Event("change"));
  await flush();
  assert.match(q(".plan-report-body").textContent!, /a balance, quote detail or current price is missing/);
  assert.doesNotMatch(q(".plan-report-body").textContent!, /No se pudo verificar/);
  month.value = FUTURE.slice(5);
  year.value = FUTURE.slice(0, 4);
  month.dispatchEvent(new dom.window.Event("change"));
  await flush();
  assert.match(q(".plan-report-body").textContent!, /Choose a valid month/);
  dom.window.close();
  const es = mount({ en: false });
  await flush();
  await flush();
  const esMonth = es.q("[name=reportMonth]") as HTMLSelectElement;
  esMonth.value = "10";
  esMonth.dispatchEvent(new es.dom.window.Event("change"));
  await flush();
  assert.match(es.q(".plan-report-body").textContent!, /No se pudo verificar tu plan paper/);
  es.dom.window.close();
});

test("saving sends one request id, reuses it after a failure and drops it once saved", async () => {
  let attempts = 0;
  const { q, calls, dom } = mount({
    post: async () => {
      attempts += 1;
      if (attempts === 1) throw Object.assign(new Error("offline"), { code: "PLAN_CHANGED" });
      return { mode: "paper", plan: PLAN };
    },
  });
  await flush();
  await flush();
  const form = q(".plan-form") as HTMLFormElement;
  (q("[name=monthlyUsd]") as HTMLInputElement).value = "12,5";
  (q("[name=capPercent]") as HTMLInputElement).value = "15";
  form.dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  await flush();
  assert.match(q(".plan-form-message").textContent!, /Your plan changed after this proposal/);
  const first = calls.filter(c => c.method === "POST")[0].body;
  assert.equal(first.monthlyUsd, "12.5");
  assert.deepEqual(first.cap, { symbol: "SPYx", bps: 1500 });
  assert.equal(first.expectedRevision, 2);
  form.dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  await flush();
  await flush();
  const posts = calls.filter(c => c.method === "POST");
  assert.equal(posts.length, 2);
  assert.equal(posts[1].body.requestId, first.requestId);
  assert.match(q(".plan-form-message").textContent!, /Plan saved/);
  form.dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  await flush();
  const third = calls.filter(c => c.method === "POST")[2].body;
  assert.notEqual(third.requestId, first.requestId);
  assert.ok(calls.some(c => c.method === "GET" && c.path === "/api/v1/paper-plan/revisions"));
  dom.window.close();
});

test("invalid input is refused before any request leaves the page", async () => {
  const { q, calls, dom } = mount();
  await flush();
  await flush();
  for (const [amount, percent] of [["12.345", "10"], ["0", "10"], ["abc", "10"], ["10", "101"]]) {
    (q("[name=monthlyUsd]") as HTMLInputElement).value = amount;
    (q("[name=capPercent]") as HTMLInputElement).value = percent;
    q(".plan-form").dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
    await flush();
    assert.match(q(".plan-form-message").textContent!, /positive USD amount/);
  }
  assert.equal(calls.filter(c => c.method === "POST").length, 0);
  dom.window.close();
});

test("an empty plan invites a first target and still renders an empty history", async () => {
  const { q, dom } = mount({ plan: null, history: [], month: { ...MONTH, revisions: [], reconciledFills: 0, fees: { knownLamports: null, totalLamports: null, fillsWithKnownFee: 0, fillsWithoutKnownFee: 0 } } });
  await flush();
  await flush();
  assert.match(q(".plan-hero").textContent!, /No plan yet/);
  assert.match(q(".plan-history-body").textContent!, /No revisions yet/);
  assert.match(q(".plan-report-body").textContent!, /No fills/);
  assert.equal((q("[name=monthlyUsd]") as HTMLInputElement).value, "");
  dom.window.close();
});

test("plan verdicts stay localized and keep projected weight distinct from the cap", () => {
  const data = { reason: "within_cap", symbol: "SPYx", projectedBps: 1819, capBps: 1818 };
  assert.match(planCheckText(data, false, "es-AR"), /proyección 18,19% · tope 18,18%/);
  const error = Object.assign(new Error("server"), { code: "PLAN_CAP_EXCEEDED", details: data });
  assert.match(planErrorText(error, true, "en-US"), /would reach 18\.19% \(cap 18\.18%\)/);
  assert.match(planErrorText(Object.assign(new Error("x"), { code: "PLAN_DATA_UNAVAILABLE" }), true, "en-US"), /No trade was authorized/);
  assert.equal(planErrorText(new Error("boom"), true, "en-US", "generic"), "generic");
});

test("scheduled contributions show their status and only a due one offers to prepare", async () => {
  const now = new Date().toISOString().slice(0, 7);
  const offers = [
    { id: "o-1", period: now, dueDate: "2026-11-20", amountUsd: "10.00", boughtUsd: "0.000000", shortfallUsd: "10.000000", status: "due" },
    { id: "o-2", period: "2026-10", dueDate: "2026-10-20", amountUsd: "10.00", boughtUsd: "10.000000", shortfallUsd: "0.000000", status: "covered" },
    { id: "o-3", period: "2026-09", dueDate: "2026-09-20", amountUsd: "10.00", boughtUsd: "0.000000", shortfallUsd: "10.000000", status: "upcoming" },
  ];
  const { q, calls, visited, dom } = mount({ offers });
  await flush();
  await flush();
  const rows = [...q(".plan-schedule-body").querySelectorAll(".plan-offer")];
  assert.equal(rows.length, 3);
  assert.match(rows[0].textContent!, /Due/);
  assert.match(rows[1].textContent!, /Covered/);
  assert.match(rows[2].textContent!, /Scheduled/);
  const buttons = [...q(".plan-schedule-body").querySelectorAll("button.plan-prepare")] as HTMLButtonElement[];
  assert.equal(buttons.length, 1);
  buttons[0].click();
  await flush();
  const prepare = calls.filter(c => c.method === "POST" && c.path.includes("/offers/"));
  assert.equal(prepare.length, 1);
  assert.equal(prepare[0].path, "/api/v1/paper-plan/offers/o-1/prepare");
  assert.deepEqual(visited, ["/confirm/c-1"]);
  dom.window.close();
});

test("a due contribution explains a closed gate instead of pretending it prepared", async () => {
  const now = new Date().toISOString().slice(0, 7);
  const { q, dom } = mount({
    offers: [{ id: "o-1", period: now, dueDate: "2026-11-20", amountUsd: "10.00", boughtUsd: "0.000000", shortfallUsd: "10.000000", status: "due" }],
    prepare: async () => { throw Object.assign(new Error("blocked"), { code: "PLAN_DATA_UNAVAILABLE" }); },
  });
  await flush();
  await flush();
  (q("button.plan-prepare") as HTMLButtonElement).click();
  await flush();
  const text = q(".plan-schedule").textContent!;
  assert.match(text, /No trade was authorized/);
  assert.equal((q("button.plan-prepare") as HTMLButtonElement).disabled, false);
  dom.window.close();
});

test("the contribution day travels with the plan save", async () => {
  const { q, calls, dom } = mount();
  await flush();
  await flush();
  (q("[name=monthlyUsd]") as HTMLInputElement).value = "10";
  (q("[name=contributionDay]") as HTMLInputElement).value = "20";
  q(".plan-form").dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  await flush();
  const body = calls.filter(c => c.method === "POST")[0].body;
  assert.equal(body.contributionDay, 20);
  dom.window.close();
});
