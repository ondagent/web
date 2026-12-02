import assert from "node:assert/strict";
import { test } from "node:test";
import { isSimulatedReadBlocked, noteServerMode } from "../src/simulated.ts";

test("en modo simulado una lectura sin cadena es un aviso del modo, no una falla", () => {
  noteServerMode({ executionEnabled: false });
  assert.equal(isSimulatedReadBlocked({ code: "RPC_UNAVAILABLE", status: 503 }), true);
  noteServerMode({ mode: "paper" });
  assert.equal(isSimulatedReadBlocked({ status: 503 }), true);
});

test("con ejecución real el mismo error sigue siendo una falla a mostrar", () => {
  noteServerMode({ mode: "real", executionEnabled: true });
  assert.equal(isSimulatedReadBlocked({ code: "RPC_UNAVAILABLE", status: 503 }), false);
});

test("otros errores no se confunden con el modo simulado", () => {
  noteServerMode({ executionEnabled: false });
  assert.equal(isSimulatedReadBlocked({ code: "INTERNAL", status: 500 }), false);
  assert.equal(isSimulatedReadBlocked({ status: 401 }), false);
  assert.equal(isSimulatedReadBlocked(null), false);
});
