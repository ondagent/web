export const DEVNET_CLUSTER = "devnet" as const;
export const MAX_LAMPORTS = 5_000_000;
export const INTENT_TTL_MS = 60_000;

export type TransferIntent = {
  id: string;
  cluster: typeof DEVNET_CLUSTER;
  from: string;
  to: string;
  lamports: number;
  expiresAt: number;
};

export type GateState = "idle" | "awaiting-confirmation" | "signing" | "signed" | "cancelled" | "expired" | "failed";

export type Gesture = { isTrusted: boolean };

export function createTransferGate<T>(deps: {
  sign: (intent: TransferIntent) => Promise<T>;
  now?: () => number;
  onState?: (state: GateState, intent: TransferIntent | null) => void;
}) {
  const now = deps.now ?? Date.now;
  let state: GateState = "idle";
  let intent: TransferIntent | null = null;
  const set = (next: GateState) => { state = next; deps.onState?.(state, intent); };

  return {
    get state() { return state; },
    get intent() { return intent; },
    prepare(input: Omit<TransferIntent, "id" | "expiresAt" | "cluster">) {
      if (state === "signing") throw new Error("signing in progress");
      if (!Number.isSafeInteger(input.lamports) || input.lamports <= 0 || input.lamports > MAX_LAMPORTS) throw new Error("amount out of range");
      intent = { ...input, id: crypto.randomUUID(), cluster: DEVNET_CLUSTER, expiresAt: now() + INTENT_TTL_MS };
      set("awaiting-confirmation");
      return intent;
    },
    cancel() {
      if (state === "signing") return;
      intent = null;
      set("cancelled");
    },
    async confirm(gesture: Gesture, intentId: string): Promise<T> {
      if (state !== "awaiting-confirmation" || !intent) throw new Error("nothing to confirm");
      if (!gesture || gesture.isTrusted !== true) throw new Error("confirmation requires a real user gesture");
      if (intent.id !== intentId) throw new Error("intent mismatch");
      if (now() > intent.expiresAt) { set("expired"); throw new Error("intent expired"); }
      const approved = intent;
      set("signing");
      try {
        const result = await deps.sign(approved);
        intent = null;
        set("signed");
        return result;
      } catch (error) {
        intent = null;
        set("failed");
        throw error;
      }
    },
  };
}
