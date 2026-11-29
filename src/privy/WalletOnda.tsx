import { useRef, useState } from "react";
import { createTransferGate, MAX_LAMPORTS, type GateState, type Gesture, type TransferIntent } from "./gate";

export type WalletAdapter = {
  ready: boolean;
  authenticated: boolean;
  address: string | null;
  login: () => void;
  logout: () => void;
  readBalance: (address: string) => Promise<number>;
  signAndSend: (intent: TransferIntent) => Promise<{ signature: string; slot: number; finalized: true }>;
};

const SOL = (lamports: number) => (lamports / 1e9).toFixed(9).replace(/0+$/, "").replace(/\.$/, ".0");

export function WalletOnda({ adapter, gestureOf = (e) => e }: { adapter: WalletAdapter; gestureOf?: (event: Event) => Gesture }) {
  const [balance, setBalance] = useState<number | null>(null);
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("0.001");
  const [gateState, setGateState] = useState<GateState>("idle");
  const [intent, setIntent] = useState<TransferIntent | null>(null);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<{ signature: string; slot: number } | null>(null);
  const gate = useRef(createTransferGate({
    sign: (i: TransferIntent) => adapterRef.current.signAndSend(i),
    onState: (s, i) => { setGateState(s); setIntent(i); },
  })).current;
  const adapterRef = useRef(adapter);
  adapterRef.current = adapter;

  const run = async (fn: () => Promise<void>) => {
    setError("");
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <section aria-labelledby="walletOndaTitle" data-testid="wallet-onda">
      <h2 id="walletOndaTitle">Wallet Onda (prueba devnet)</h2>
      <p>Solo Solana devnet, monto de prueba. Onda no guarda ninguna clave y nunca firma por vos.</p>
      {!adapter.authenticated ? (
        <button disabled={!adapter.ready} onClick={() => adapter.login()}>Ingresar con email</button>
      ) : (
        <div>
          <p>Dirección: <code data-testid="address">{adapter.address ?? "creando wallet…"}</code></p>
          {adapter.address && (
            <p>
              Saldo devnet: <span data-testid="balance">{balance === null ? "—" : SOL(balance) + " SOL"}</span>{" "}
              <button onClick={() => run(async () => setBalance(await adapter.readBalance(adapter.address!)))}>Leer saldo</button>
            </p>
          )}
          {adapter.address && gateState !== "awaiting-confirmation" && gateState !== "signing" && (
            <form onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                setReceipt(null);
                gate.prepare({ from: adapter.address!, to: to.trim(), lamports: Math.round(Number(amount) * 1e9) });
              });
            }}>
              <label>Destino <input value={to} onChange={(e) => setTo(e.target.value)} required /></label>
              <label>Monto (SOL, máx {SOL(MAX_LAMPORTS)}) <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" /></label>
              <button type="submit">Revisar transferencia</button>
            </form>
          )}
          {intent && (gateState === "awaiting-confirmation" || gateState === "signing") && (
            <div role="group" aria-label="Confirmar transferencia" data-testid="confirm">
              <p>Vas a enviar <strong>{SOL(intent.lamports)} SOL</strong> en devnet a <code>{intent.to}</code>. Vence en 60 s.</p>
              <button
                data-testid="confirm-button"
                disabled={gateState === "signing"}
                onClick={(e) => void run(async () => {
                  const result = await gate.confirm(gestureOf(e.nativeEvent), intent.id);
                  setReceipt(result);
                  if (adapter.address) setBalance(await adapter.readBalance(adapter.address));
                })}
              >Confirmar y firmar</button>
              <button disabled={gateState === "signing"} onClick={() => gate.cancel()}>Cancelar</button>
            </div>
          )}
          {receipt && (
            <p data-testid="receipt">Recibo finalized: <code>{receipt.signature}</code> (slot {receipt.slot})</p>
          )}
          <button onClick={() => adapter.logout()}>Salir</button>
        </div>
      )}
      {error && <p role="alert" data-testid="error">{error}</p>}
    </section>
  );
}
