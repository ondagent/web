import { Connection, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { DEVNET_GENESIS, DEVNET_RPC } from "./config";
import type { TransferIntent } from "./gate";

export const connection = () => new Connection(DEVNET_RPC, "finalized");

export async function readBalance(address: string): Promise<number> {
  return connection().getBalance(new PublicKey(address));
}

export async function assertDevnet(conn: Connection) {
  if ((await conn.getGenesisHash()) !== DEVNET_GENESIS) throw new Error("RPC is not Solana devnet");
}

export async function buildTransfer(intent: TransferIntent): Promise<Uint8Array> {
  const conn = connection();
  await assertDevnet(conn);
  const from = new PublicKey(intent.from);
  const { blockhash } = await conn.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: from, recentBlockhash: blockhash }).add(
    SystemProgram.transfer({ fromPubkey: from, toPubkey: new PublicKey(intent.to), lamports: intent.lamports }),
  );
  return tx.serialize({ requireAllSignatures: false, verifySignatures: false });
}

export type Receipt = { signature: string; slot: number; lamports: number; to: string; finalized: true };

export async function sendAndFinalize(signed: Uint8Array, intent: TransferIntent): Promise<Receipt> {
  const conn = connection();
  const signature = await conn.sendRawTransaction(signed, { maxRetries: 3 });
  for (let i = 0; i < 60; i++) {
    const { value } = await conn.getSignatureStatuses([signature]);
    const status = value[0];
    if (status?.err) throw new Error("transaction failed on-chain");
    if (status?.confirmationStatus === "finalized") {
      const tx = await conn.getTransaction(signature, { commitment: "finalized", maxSupportedTransactionVersion: 0 });
      if (!tx || tx.meta?.err) throw new Error("finalized transaction missing or failed");
      return { signature, slot: tx.slot, lamports: intent.lamports, to: intent.to, finalized: true };
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error("not finalized yet; signature " + signature + " (no resend)");
}
