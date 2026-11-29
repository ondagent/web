import { PrivyProvider, usePrivy } from "@privy-io/react-auth";
import { useSignTransaction, useWallets } from "@privy-io/react-auth/solana";
import { PRIVY_APP_ID, privyConfig, signUiOptions } from "./config";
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

export function PrivyPanel() {
  return (
    <PrivyProvider appId={PRIVY_APP_ID} config={{ ...privyConfig, loginMethods: [...privyConfig.loginMethods] }}>
      <Bound />
    </PrivyProvider>
  );
}
