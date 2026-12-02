// El modo simulado corre sin RPC: las lecturas que dependen de la cadena —saldos
// de la wallet conectada, saldos de la wallet propia y el portfolio— vuelven sin
// datos. Eso es un estado del modo, no una falla del usuario, así que la UI lo
// cuenta como aviso informativo. El código y el mensaje exactos los fija AGEN-32
// en el backend: hasta entonces el mapeo vive acá, en un solo lugar, para que
// enchufarlo sea cambiar esta función y su test.
let simulatedReads = false;

export const noteServerMode = (info: { mode?: string; executionEnabled?: boolean } | null) => {
  simulatedReads = info?.mode === "paper" || info?.executionEnabled === false;
};

type ReadFailure = { status?: number; code?: string } | null | undefined;

export const isSimulatedReadBlocked = (failure: ReadFailure) =>
  simulatedReads && (failure?.code === "RPC_UNAVAILABLE" || failure?.status === 503);
