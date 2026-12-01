import { useEffect } from "react";
import { PrivyProvider, usePrivy } from "@privy-io/react-auth";
import { useSignMessage, useSignTransaction, useWallets } from "@privy-io/react-auth/solana";
import { PRIVY_APP_ID, challengeUiOptions, privyConfig, signUiOptions, transferUiOptions } from "./config";
import { buildTransfer, readBalance, sendAndFinalize } from "./transfer";
import { WalletOnda } from "./WalletOnda";

function Bound() {
  const { ready, authenticated, login, logout } = usePrivy();
  const { wallets } = useWallets();
  const { signTransaction } = useSignTransaction();
  const wallet = wallets[0];
  return (
    <WalletOnda adapter={{
      ready, authenticated, login, logout: () => void logout(),
      address: wallet?.address ?? null,
      readBalance,
      signAndSend: async (intent) => {
        if (!wallet) throw new Error("no embedded wallet");
        const { signedTransaction } = await signTransaction({
          transaction: await buildTransfer(intent),
          wallet,
          chain: "solana:devnet",
          options: { uiOptions: signUiOptions },
        });
        return { ...(await sendAndFinalize(signedTransaction, intent)) };
      },
    }} />
  );
}

// Publica la dirección y una firma de mensaje para la prueba de posesión.
// La firma pasa por el modal de Privy (signUiOptions mantiene showWalletUIs en
// true): sin gesto ni modal no hay firma, y el mensaje firmado es el desafío
// exacto que emitió el backend.
function Bridge() {
  const { ready, authenticated } = usePrivy();
  const { wallets } = useWallets();
  const { signMessage } = useSignMessage();
  const { signTransaction } = useSignTransaction();
  const wallet = wallets[0];
  useEffect(() => {
    const host = window as unknown as { ondaWalletBridge?: unknown };
    if (!ready || !authenticated || !wallet) { delete host.ondaWalletBridge; return; }
    host.ondaWalletBridge = {
      address: wallet.address,
      signChallenge: async (message: string) => {
        const { signature } = await signMessage({
          message: new TextEncoder().encode(message),
          wallet,
          options: { uiOptions: challengeUiOptions },
        });
        return btoa(String.fromCharCode(...signature));
      },
      signTransaction: async (transactionB64: string) => {
        const bytes = Uint8Array.from(atob(transactionB64), (c) => c.charCodeAt(0));
        const { signedTransaction } = await signTransaction({
          transaction: bytes,
          wallet,
          chain: "solana:devnet",
          options: { uiOptions: transferUiOptions },
        });
        return btoa(String.fromCharCode(...signedTransaction));
      },
    };
    return () => { delete host.ondaWalletBridge; };
  }, [ready, authenticated, wallet, signMessage, signTransaction]);
  return null;
}

export function PrivyPanel() {
  return (
    <PrivyProvider appId={PRIVY_APP_ID} config={{ ...privyConfig, loginMethods: [...privyConfig.loginMethods] }}>
      <Bound />
      <Bridge />
    </PrivyProvider>
  );
}
