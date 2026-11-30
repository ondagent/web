// signed-execution.ts is the client half of the real buy: Onda returns the
// Jupiter transaction, Phantom signs it, and the signed bytes go back so the
// server can submit and reconcile. The private key never reaches Onda and the
// app never signs by itself.

export interface TxCodec {
  /** Decodes the base64 transaction the API returned into something Phantom signs. */
  fromBase64(b64: string): unknown;
  /** Re-encodes the signed transaction Phantom handed back. */
  toBase64(signed: unknown): string;
}

export interface PhantomSigner {
  address(): string | null;
  sign(transaction: unknown): Promise<unknown>;
}

export interface SigningPayload {
  transactionB64: string;
  walletAddress: string;
  quoteId: string;
  expiresAt: string;
  network: string;
}

export interface SubmitResult {
  id: string;
  status: string;
  mode?: string;
  message?: string;
  receipt?: {
    signature?: string;
    explorerUrl?: string;
    actualOutAtomic?: string;
    finality?: string;
    solLamportsAfter?: number;
    feeLamports?: number;
  };
}

export type SubmitFn = (confirmationId: string, signedTransaction: string) => Promise<SubmitResult>;

export class SigningError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** Decodes, signs with Phantom and posts the signed bytes back. */
export async function signAndSubmit(
  confirmationId: string,
  payload: SigningPayload,
  signer: PhantomSigner,
  codec: TxCodec,
  submit: SubmitFn,
): Promise<SubmitResult> {
  const connected = signer.address();
  if (!connected) {
    throw new SigningError("WALLET_NOT_CONNECTED", "Conectá Phantom: la compra se firma en tu wallet, no en Onda.");
  }
  if (connected !== payload.walletAddress) {
    throw new SigningError(
      "WALLET_MISMATCH",
      `Esta compra está armada para ${payload.walletAddress.slice(0, 4)}…${payload.walletAddress.slice(-4)} y la wallet conectada es otra.`,
    );
  }
  if (payload.expiresAt && Date.parse(payload.expiresAt) <= Date.now()) {
    throw new SigningError("QUOTE_EXPIRED", "La cotización venció antes de firmar.");
  }
  const transaction = codec.fromBase64(payload.transactionB64);
  let signed: unknown;
  try {
    signed = await signer.sign(transaction);
  } catch {
    throw new SigningError("SIGNATURE_REJECTED", "No firmaste la transacción en Phantom.");
  }
  return submit(confirmationId, codec.toBase64(signed));
}

/** Real web3.js codec, loaded only when the user actually signs. */
export function web3Codec(): TxCodec {
  return {
    fromBase64(b64: string) {
      const tx = TransactionFrom(b64);
      return tx;
    },
    toBase64(signed: unknown) {
      const tx = signed as { serialize(config?: { requireAllSignatures?: boolean; verifySignatures?: boolean }): Uint8Array };
      const bytes = tx.serialize({ requireAllSignatures: true, verifySignatures: false });
      return bytesToBase64(bytes);
    },
  };
}

let txFrom: ((b64: string) => unknown) | null = null;

function TransactionFrom(b64: string): unknown {
  if (!txFrom) throw new SigningError("WEB3_UNAVAILABLE", "No pude preparar la transacción para firmar.");
  return txFrom(b64);
}

/** Wires the web3.js Transaction deserializer lazily, so the chat works without it. */
export async function loadWeb3Codec(): Promise<TxCodec> {
  if (!txFrom) {
    const mod = await import("@solana/web3.js");
    txFrom = (b64: string) => mod.Transaction.from(base64ToBytes(b64));
  }
  return web3Codec();
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}
