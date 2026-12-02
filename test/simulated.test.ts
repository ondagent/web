import assert from "node:assert/strict";
import { test } from "node:test";
import { isSimulatedReadBlocked } from "../src/simulated.ts";

test("SIMULATED_NO_CHAIN es aviso del modo, no una falla", () => {
  assert.equal(isSimulatedReadBlocked({ code: "SIMULATED_NO_CHAIN", status: 503 }), true);
});

test("RPC_UNAVAILABLE sigue siendo un corte transitorio a mostrar y reintentar", () => {
  assert.equal(isSimulatedReadBlocked({ code: "RPC_UNAVAILABLE", status: 503 }), false);
});

test("otros errores tampoco se confunden con el modo simulado", () => {
  assert.equal(isSimulatedReadBlocked({ code: "INTERNAL", status: 500 }), false);
  assert.equal(isSimulatedReadBlocked({ status: 401 }), false);
  assert.equal(isSimulatedReadBlocked(null), false);
});
