import assert from "node:assert/strict";
import { test } from "node:test";
import { createTransferGate, MAX_LAMPORTS, INTENT_TTL_MS, type TransferIntent } from "../src/privy/gate.ts";

const A = "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm";
const B = "11111111111111111111111111111111";

function fixture(start = 1_000) {
  let clock = start;
  const signed: TransferIntent[] = [];
  const gate = createTransferGate({
    now: () => clock,
    sign: async (intent) => { signed.push(intent); return "sig"; },
  });
  return { gate, signed, tick: (ms: number) => { clock += ms; } };
}

test("prepare alone never signs", () => {
  const { gate, signed } = fixture();
  gate.prepare({ from: A, to: B, lamports: 1000 });
  assert.equal(gate.state, "awaiting-confirmation");
  assert.equal(signed.length, 0);
});

test("confirm without a trusted gesture is rejected and does not sign", async () => {
  const { gate, signed } = fixture();
  const intent = gate.prepare({ from: A, to: B, lamports: 1000 });
  await assert.rejects(gate.confirm({ isTrusted: false }, intent.id), /real user gesture/);
  await assert.rejects(gate.confirm(undefined as never, intent.id), /real user gesture/);
  assert.equal(signed.length, 0);
  assert.equal(gate.state, "awaiting-confirmation");
});

test("confirm before prepare, with the wrong id, or after cancel never signs", async () => {
  const { gate, signed } = fixture();
  await assert.rejects(gate.confirm({ isTrusted: true }, "x"), /nothing to confirm/);
  const intent = gate.prepare({ from: A, to: B, lamports: 1000 });
  await assert.rejects(gate.confirm({ isTrusted: true }, "other"), /mismatch/);
  gate.cancel();
  await assert.rejects(gate.confirm({ isTrusted: true }, intent.id), /nothing to confirm/);
  assert.equal(signed.length, 0);
});

test("a trusted gesture signs exactly once and the approval is single-use", async () => {
  const { gate, signed } = fixture();
  const intent = gate.prepare({ from: A, to: B, lamports: 1000 });
  assert.equal(await gate.confirm({ isTrusted: true }, intent.id), "sig");
  assert.equal(signed.length, 1);
  assert.equal(signed[0].cluster, "devnet");
  await assert.rejects(gate.confirm({ isTrusted: true }, intent.id), /nothing to confirm/);
  assert.equal(signed.length, 1);
});

test("an expired intent is refused", async () => {
  const { gate, signed, tick } = fixture();
  const intent = gate.prepare({ from: A, to: B, lamports: 1000 });
  tick(INTENT_TTL_MS + 1);
  await assert.rejects(gate.confirm({ isTrusted: true }, intent.id), /expired/);
  assert.equal(gate.state, "expired");
  assert.equal(signed.length, 0);
});

test("amount is capped and must be a positive integer", () => {
  const { gate } = fixture();
  for (const lamports of [0, -1, 1.5, MAX_LAMPORTS + 1, Number.NaN]) {
    assert.throws(() => gate.prepare({ from: A, to: B, lamports }), /out of range/);
  }
  gate.prepare({ from: A, to: B, lamports: MAX_LAMPORTS });
});

test("a failing signer leaves no reusable approval", async () => {
  const gate = createTransferGate({ sign: async () => { throw new Error("rejected in modal"); } });
  const intent = gate.prepare({ from: A, to: B, lamports: 1000 });
  await assert.rejects(gate.confirm({ isTrusted: true }, intent.id), /rejected in modal/);
  assert.equal(gate.state, "failed");
  await assert.rejects(gate.confirm({ isTrusted: true }, intent.id), /nothing to confirm/);
});
