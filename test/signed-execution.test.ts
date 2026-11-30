import assert from "node:assert/strict";
import { test } from "node:test";
import { SigningError, signAndSubmit, type PhantomSigner, type SigningPayload, type TxCodec } from "../src/signed-execution.ts";

const WALLET = "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm";
const PAYLOAD: SigningPayload = {
  transactionB64: "AQID",
  walletAddress: WALLET,
  quoteId: "q1",
  expiresAt: new Date(Date.now() + 30_000).toISOString(),
  network: "mainnet",
};

function fixture(over: { address?: string | null; sign?: (tx: unknown) => Promise<unknown> } = {}) {
  const signed: unknown[] = [];
  const submitted: { id: string; signed: string }[] = [];
  const signer: PhantomSigner = {
    address: () => (over.address === undefined ? WALLET : over.address),
    sign: over.sign ?? (async (tx) => {
      signed.push(tx);
      return { ...(tx as object), signature: "sig" };
    }),
  };
  const codec: TxCodec = {
    fromBase64: (b64) => ({ decoded: b64 }),
    toBase64: (tx) => `signed:${JSON.stringify(tx)}`,
  };
  const submit = async (id: string, signedTransaction: string) => {
    submitted.push({ id, signed: signedTransaction });
    return { id, status: "executed", receipt: { signature: "sig" } };
  };
  return { signer, codec, submit, signed, submitted };
}

test("firma con Phantom y manda los bytes firmados, no la transacción original", async () => {
  const f = fixture();
  const result = await signAndSubmit("c1", PAYLOAD, f.signer, f.codec, f.submit);
  assert.equal(result.status, "executed");
  assert.deepEqual(f.signed, [{ decoded: "AQID" }]);
  assert.deepEqual(f.submitted, [{ id: "c1", signed: 'signed:{"decoded":"AQID","signature":"sig"}' }]);
});

test("sin wallet conectada no se firma ni se envía nada", async () => {
  const f = fixture({ address: null });
  await assert.rejects(() => signAndSubmit("c1", PAYLOAD, f.signer, f.codec, f.submit), (e: unknown) => {
    assert.ok(e instanceof SigningError);
    assert.equal((e as SigningError).code, "WALLET_NOT_CONNECTED");
    return true;
  });
  assert.deepEqual([f.signed.length, f.submitted.length], [0, 0]);
});

test("una wallet distinta de la atada no puede firmar la compra", async () => {
  const f = fixture({ address: "11111111111111111111111111111111" });
  await assert.rejects(() => signAndSubmit("c1", PAYLOAD, f.signer, f.codec, f.submit), (e: unknown) => {
    assert.equal((e as SigningError).code, "WALLET_MISMATCH");
    return true;
  });
  assert.equal(f.submitted.length, 0);
});

test("una cotización vencida no llega a Phantom", async () => {
  const f = fixture();
  const expired = { ...PAYLOAD, expiresAt: new Date(Date.now() - 1000).toISOString() };
  await assert.rejects(() => signAndSubmit("c1", expired, f.signer, f.codec, f.submit), (e: unknown) => {
    assert.equal((e as SigningError).code, "QUOTE_EXPIRED");
    return true;
  });
  assert.deepEqual([f.signed.length, f.submitted.length], [0, 0]);
});

test("si el usuario rechaza en Phantom no se envía nada", async () => {
  const f = fixture({ sign: async () => { throw new Error("User rejected"); } });
  await assert.rejects(() => signAndSubmit("c1", PAYLOAD, f.signer, f.codec, f.submit), (e: unknown) => {
    assert.equal((e as SigningError).code, "SIGNATURE_REJECTED");
    return true;
  });
  assert.equal(f.submitted.length, 0);
});
