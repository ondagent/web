export const PRIVY_ENABLED = import.meta.env.VITE_PRIVY_ENABLED === "true";
export const PRIVY_APP_ID = (import.meta.env.VITE_PRIVY_APP_ID as string | undefined) ?? "";
export const DEVNET_RPC = (import.meta.env.VITE_PRIVY_DEVNET_RPC as string | undefined) || "https://api.devnet.solana.com";
export const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

export const privyConfig = {
  loginMethods: ["email"],
  embeddedWallets: {
    showWalletUIs: true,
    solana: { createOnLogin: "users-without-wallets" },
  },
} as const;

export const signUiOptions = {
  showWalletUIs: true,
  isCancellable: true,
  description: "Transferencia de prueba en Solana devnet",
  buttonText: "Aprobar y firmar",
} as const;

// La prueba de posesión firma un mensaje, no una transferencia: el modal tiene
// que decir exactamente eso para que nadie apruebe algo distinto de lo que lee.
export const transferUiOptions = {
  showWalletUIs: true,
  isCancellable: true,
  description: "Enviar fondos de prueba en Solana devnet",
  buttonText: "Aprobar y firmar",
} as const;

export const challengeUiOptions = {
  showWalletUIs: true,
  isCancellable: true,
  description: "Vincular esta wallet a Onda (devnet). No mueve fondos.",
  buttonText: "Firmar vínculo",
} as const;
