import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");

// El portafolio paper se valúa con precios de referencia fijos del modo simulado:
// ningún texto puede prometer precios de mercado ni datos de Jupiter.
test("la UI no promete precios de mercado en el portafolio paper", () => {
  const files: [string, string][] = [
    ["i18n.ts", read("i18n.ts")],
    ["demo-i18n.ts", read("demo-i18n.ts")],
    ["index.html", readFileSync(new URL("../index.html", import.meta.url), "utf8")],
  ];
  const forbidden = /\bJupiter\b|precios reales|real prices|live prices|precio en vivo de/i;
  for (const [name, text] of files) {
    const hit = text.split("\n").find((line) => forbidden.test(line) && !/liveConnected|liveReconnecting|liveOffline|confirmUpdatedLive/.test(line));
    assert.equal(hit, undefined, `${name}: ${hit}`);
  }
});

test("el portafolio dice que los precios son de referencia", () => {
  const es = read("i18n.ts");
  assert.match(es, /portfolioReferencePrices: "Precios de referencia fijos del modo simulado\."/);
  assert.match(es, /portfolioReferencePrices: "Fixed reference prices from the simulated mode\."/);
});
