import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { createTour, tourSeen } from "../src/tour.ts";

const labels = { next: "Siguiente", back: "Atrás", skip: "Saltar", done: "Listo", aria: "Tour", step: (i: number, n: number) => `Paso ${i} de ${n}` };
function fixture() {
  const dom = new JSDOM('<!doctype html><body><div id="a"></div><div id="b"></div><div id="c"></div></body>');
  const doc = dom.window.document;
  const saved: Record<string, string> = {};
  const storage = { setItem: (k: string, v: string) => { saved[k] = v; }, getItem: (k: string) => saved[k] ?? null };
  const steps = ["a", "b", "c"].map((id) => ({ target: () => doc.getElementById(id), title: "T" + id, body: "B" + id }));
  const tour = createTour({ doc, steps, labels, storage });
  const click = (name: string) => (doc.querySelector(`[data-tour=${name}]`) as HTMLElement).click();
  return { dom, doc, saved, storage, tour, click };
}

test("avanza paso a paso, resalta el objetivo y termina marcando el tour como visto", () => {
  const { doc, saved, storage, tour, click } = fixture();
  assert.equal(tourSeen(storage), false);
  tour.start();
  assert.equal(doc.querySelector("#tour h2")!.textContent, "Ta");
  assert.equal(doc.querySelector(".tour-meta")!.textContent, "Paso 1 de 3");
  assert.ok(doc.getElementById("a")!.classList.contains("tour-target"));
  assert.equal((doc.querySelector("[data-tour=back]") as HTMLElement).hidden, true);
  click("next");
  assert.equal(doc.querySelector("#tour h2")!.textContent, "Tb");
  assert.ok(!doc.getElementById("a")!.classList.contains("tour-target"));
  assert.ok(doc.getElementById("b")!.classList.contains("tour-target"));
  click("back");
  assert.equal(doc.querySelector("#tour h2")!.textContent, "Ta");
  click("next"); click("next");
  assert.equal(doc.querySelector("[data-tour=next]")!.textContent, "Listo");
  click("next");
  assert.equal(doc.getElementById("tour"), null);
  assert.equal(doc.querySelector(".tour-target"), null);
  assert.equal(saved["onda-tour-v1"], "1");
  assert.equal(tourSeen(storage), true);
});

test("Saltar y Escape cierran y recuerdan; start() otra vez lo reabre desde el paso 1 (replay)", () => {
  const { dom, doc, saved, tour, click } = fixture();
  tour.start(); click("next"); click("skip");
  assert.equal(tour.isOpen(), false); assert.equal(saved["onda-tour-v1"], "1");
  tour.start();
  assert.equal(tour.index, 0); assert.equal(doc.querySelector(".tour-meta")!.textContent, "Paso 1 de 3");
  doc.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape" }));
  assert.equal(doc.getElementById("tour"), null);
});

test("accesible: dialog con título, foco en el botón principal y sin duplicar al llamar start dos veces", () => {
  const { doc, tour } = fixture();
  tour.start(); tour.start();
  assert.equal(doc.querySelectorAll("#tour").length, 1);
  const el = doc.getElementById("tour")!;
  assert.equal(el.getAttribute("role"), "dialog");
  assert.equal(el.getAttribute("aria-labelledby"), "tourTitle");
  assert.equal(doc.activeElement, doc.querySelector("[data-tour=next]"));
});

test("si el objetivo no existe el paso igual se muestra", () => {
  const dom = new JSDOM("<!doctype html><body></body>"); const doc = dom.window.document;
  const tour = createTour({ doc, labels, storage: { setItem() {} }, steps: [{ target: () => null, title: "X", body: "Y" }] });
  tour.start();
  assert.equal(doc.querySelector("#tour h2")!.textContent, "X");
});
