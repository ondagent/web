// El modo paper corre sin RPC: las dos lecturas de saldo on-chain vuelven con
// 503 y el código SIMULATED_NO_CHAIN, que describe el modo y no una falla. Es
// distinto de RPC_UNAVAILABLE, que significa que hay RPC configurado y no
// contestó: ese sí es un corte transitorio y puede ofrecer reintento.
const SIMULATED_NO_CHAIN = "SIMULATED_NO_CHAIN";

type ReadFailure = { status?: number; code?: string } | null | undefined;

export const isSimulatedReadBlocked = (failure: ReadFailure) => failure?.code === SIMULATED_NO_CHAIN;
