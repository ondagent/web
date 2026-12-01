// Onda display-language seed (v0.3.2): UI chrome only.
// Parser/chat understanding stays es-AR (see parser.ts / apps/api) — `en`
// translates display strings and number formatting, it does NOT make the
// agent understand English orders. Precedence: ?lang= (persisted) >
// localStorage onda-app-lang > browser language > es-AR default.
// The live product defaults to Spanish today; English is opt-in via the
// switcher, ?lang=en, or an English browser locale.
export type Lang = "es" | "en";
const KEY = "onda-app-lang";
function detect(): Lang {
  try {
    const q = new URLSearchParams(location.search).get("lang");
    if (q === "en" || q === "es") { localStorage.setItem(KEY, q); return q; }
    const saved = localStorage.getItem(KEY);
    if (saved === "en" || saved === "es") return saved;
  } catch { /* storage unavailable */ }
  return (navigator.language || "es").toLowerCase().startsWith("en") ? "en" : "es";
}
export const LANG: Lang = detect();
export const IS_EN = LANG === "en";
export const LOCALE = IS_EN ? "en-US" : "es-AR";
export function setLang(l: Lang) {
  try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
  const u = new URL(location.href); u.searchParams.set("lang", l);
  location.href = u.toString();
}
// Chat orders are always composed in es-AR: the parser only understands
// Rioplatense phrasing today. Display labels may be English; sent text is not.
export const orderText = (usd: number, name: string) => `Invertí ${usd} USD en ${name}`;
const ES = {
  // header / static chrome (mirrors index.html data-i18n)
  tagline: "· Tu agente inversor", livePrices: "Precios en vivo · Jupiter", paperBadge: "Paper · sin plata real", logout: "Salir",
  authTitle: "Entrá para empezar", authBody: "Creá tu cuenta demo. No hay fondos reales ni claves: es un ledger paper con precios de verdad, de Jupiter en vivo.",
  email: "Email", password: "Contraseña", passPh: "Mínimo 8 caracteres", login: "Entrar", register: "Crear cuenta",
  composerPh: "Pedile algo a tu agente…", composerHint: "El agente propone y vos firmás. Nada se ejecuta sin tu gesto. Tope paper: US$ 25 por propuesta · US$ 50 por día.",
  workspaceTabs: "Vista del agente", overviewTab: "Inicio", conversationTab: "Chat",
  conversationTitle: "Conversación con Onda", conversationIntro: "Consultá tu saldo, revisá tu cartera paper o pedí una cotización.",
  chatLog: "Mensajes del chat", messageLabel: "Tu mensaje", sendMessage: "Enviar",
  chatYou: "Vos", chatOnda: "Onda", chatError: "Error", chatSending: "Esperando respuesta de Onda…",
  totalLabel: "Valor total · paper", sparkCap: "Valor en esta sesión · precios en vivo",
  positions: "Posiciones · paper", watch: "Para mirar", history: "Historial", quickAmounts: "Montos rápidos", tickerAria: "Precios en vivo de Jupiter",
  // dynamic chrome
  typing: "El agente está cotizando…", livePriceJupiter: "precio en vivo de Jupiter", livePrice: "precio en vivo", noPrice: "sin precio",
  held: "tenés", underlying: "subyacente", fromUsd: "desde US$ 1",
  totalDetailEmpty: "Entrá para ver tu portfolio paper", totalDetailAllUsdc: "Todo en USDC, listo para tu primera compra",
  totalDetailPos: (usdc: string, n: number) => `${usdc} en USDC · ${n} ${n === 1 ? "posición valuada" : "posiciones valuadas"} en vivo`,
  usdcAvailable: "USDC disponible", noWalletYet: "Todavía no tenés wallet paper",
  walletNoteAnon: "Tu wallet paper es un ledger demo, sin claves ni fondos reales. Los precios vienen de Jupiter en vivo.",
  walletNoteHas: "Ledger demo, sin claves ni fondos reales. Cargale USDC paper para operar.",
  walletNoteCreate: "Creala para cargar USDC paper y pedir tu primera cotización.",
  createWallet: "Crear wallet paper", deposit: "Cargar USDC paper", depAmtAria: "Monto a cargar en USD",
  walletReadTitle: "Wallet Solana", walletReadNote: "Solo lectura con Phantom. Estos saldos no se usan para operar en Onda.",
  walletNetworkLabel: "Red de consulta", walletPublicAddress: "Dirección pública",
  walletDevnetNote: "Devnet: saldos de prueba. xStocks no se consultan en esta red.",
  walletConnect: "Conectar Phantom", walletConnecting: "Conectando…", walletDisconnect: "Desconectar",
  walletDisconnecting: "Desconectando…", walletRefresh: "Actualizar", walletRetry: "Reintentar",
  walletMissing: "No detectamos la extensión oficial de Phantom. Habilitala en este navegador y volvé a intentar.",
  walletConnectingNote: "Confirmá la conexión en Phantom. No se solicita ninguna firma.",
  walletConnectFailed: "No se completó la conexión. Podés volver a intentar.",
  walletAccountLost: "La cuenta dejó de estar conectada. Conectá Phantom para volver a ver saldos.",
  walletDisconnectFailed: "Onda borró los saldos. Si Phantom aún muestra la conexión, desconectala desde la extensión.",
  walletLoading: "Consultando saldos de Solana…", walletRpcFailed: "No pudimos consultar los saldos de esta red.",
  walletSessionExpired: "La sesión de Onda venció. Volvé a entrar para ver los saldos.",
  walletUpdated: (time: string) => `Consultado a las ${time}`,
  emptyPosAnonTitle: "Entrá para ver tus posiciones", emptyPosAnon: "Cuando tengas wallet y posiciones, aparecen acá valuadas en vivo.",
  emptyPosTitle: "Todavía no tenés posiciones", emptyPos: "Cuando compres, cada activo aparece acá: cantidad, valor y precio en vivo. Pedile al agente “Invertí 10 USD en el S&P 500”.",
  emptyHist: "Sin movimientos todavía. Cada propuesta del agente — firmada, rechazada o vencida — queda registrada acá.",
  histBuy: "Compra", histSell: "Venta", histOf: "de",
  stExecuted: "ejecutada", stRejected: "rechazada", stExpired: "vencida", stSuperseded: "reemplazada", stPending: "por firmar", stProposed: "propuesta",
  // confirmation card
  confirmBuy: "Confirmá tu compra", confirmSell: "Confirmá tu venta", confirmAriaBuy: "Confirmación de compra", confirmAriaSell: "Confirmación de venta",
  expiresIn: "Vence en", expiredLabel: "Cotización vencida",
  youSell: "Vendés", youInvest: "Invertís", youReceive: "Recibís",
  balanceAfter: (v: string) => `Saldo después: ${v}`, paperUsdc: "USDC paper", creditedOnSign: "USDC paper, acreditado al firmar",
  perUnitLive: (sym: string, price: string) => `1 ${sym} = US$ ${price} · precio en vivo de Jupiter`,
  guaranteedMin: (amt: string, sym: string) => `Mínimo garantizado: ${amt} ${sym} — si no se cumple, no se ejecuta.`,
  techDetails: "Detalle técnico", maxSlippage: "Slippage máximo", priceImpact: "Impacto de precio", route: "Ruta",
  impliedPrice: "Precio implícito de la cotización", quote: "Cotización", mode: "Modalidad", modePaper: "Paper · sin plata real",
  modeReal: "Real · firmás con tu wallet",
  gasLabel: "Gas (SOL)", gasEstimate: (sol: string) => `≈ ${sol} SOL`,
  gasYouPay: "Lo paga tu wallet", gasSponsored: "Lo paga otro pagador",
  solShort: (need: string) => `Te faltan SOL para el gas: necesitás ≈ ${need} SOL en la wallet.`,
  solUnknown: "No pude leer tu saldo de SOL: verificá que tengas SOL para el gas antes de firmar.",
  walletSignsWith: (addr: string) => `Firma: ${addr}`,
  signingInPhantom: "Esperando tu firma en Phantom…",
  submittingTx: "Enviando y esperando finalidad…",
  signedNoSend: "No se envió nada.",
  receiptChainBuy: "Compra ejecutada · on-chain",
  receiptWalletLine: (sym: string) => `${sym} quedó en la wallet que firmó. Nada quedó en una wallet de Onda.`,
  receiptProcessing: "Transacción enviada · esperando finalidad",
  receiptExplorer: "Ver transacción",
  receiptExecuted: "Monto ejecutado",
  receiptWalletBalance: "En tu wallet ahora",
  receiptFee: "Gas pagado",
  receiptFinality: "Finalidad",
  receiptProcessingBody: "La firma ya está en la red. No la reenvío: el comprobante aparece acá cuando quede finalizada.",
  slideToSign: "Deslizá para firmar", slideAriaBuy: "Deslizá para firmar la compra", slideAriaSell: "Deslizá para firmar la venta",
  holdToSign: "o mantené presionado para firmar", signButton: "Firmar con botón (alternativa accesible)",
  signing: "Firmando…", rejecting: "Rechazando…", reject: "Rechazar", editInChat: "Editar en el chat",
  rejectedTitle: "Propuesta rechazada", nothingExecuted: "No se ejecutó nada.",
  tryWith: (sym: string) => `Probar con US$ 5 en ${sym}`, anotherQuote: "Armar otra cotización",
  editTitle: "Volvé a escribirla como quieras", editBody: "Dejé tu pedido en el input. Cambiá el monto o el activo y te armo una cotización nueva. Esta propuesta sigue en tu historial.",
  expiredClosed: "Esta propuesta ya no está vigente.", expiredStale: "Este precio ya no está garantizado.",
  expiredBody: "Pedí una cotización nueva y volvé a revisar antes de firmar.", newQuote: "Pedir cotización nueva", quoting: "Cotizando…",
  expiredBot: "La cotización venció antes de que firmaras, así que no se ejecutó nada. Es deliberado: un precio viejo no se firma.",
  // receipt
  receiptBuy: "Compra ejecutada · paper", receiptSell: "Venta ejecutada · paper", todayAt: (t: string) => `hoy, ${t}`,
  refPrice: "Precio implícito de la cotización", minMet: (amt: string, sym: string) => `${amt} ${sym} · cumplido`,
  status: "Estado", statusPaper: "Ejecutada en paper · simulada a quote",
  followValue: (sym: string) => `¿Cuánto vale hoy mi ${sym}?`, followBuyMore: (sym: string) => `Comprar US$ 5 más de ${sym}`, followPortfolio: "Ver mi portfolio",
  askBalance: "¿Cuánto tengo?", askPortfolio: "Mostrame mi portfolio",
  // chat / prompts / auth feedback
  greetNoWallet: "Hola. Soy tu agente paper: cotizo en vivo con Jupiter y nada se ejecuta sin que lo firmes vos. Primero creá tu wallet paper desde el panel de la derecha.",
  greetFunded: (bal: string) => `Tenés ${bal} en USDC para practicar, sin plata real. Cuando quieras, te armo una primera compra y la firmás vos antes de que se ejecute. ¿Por dónde empezamos?`,
  seeBalance: "Ver mi saldo", seePortfolio: "Ver mi portfolio",
  promptInvest10: "Quiero invertir US$ 10 en SPYx", promptBuyApple: "Comprar US$ 5 de Apple", promptBuyNvidia: "Comprar US$ 5 de Nvidia",
  watchTitle: "Activos para mirar", tokenSub: "token xStocks 1:1",
  walletCreated: "Wallet paper creada. Cargale USDC paper y pedime una cotización.",
  depositDone: (bal: string) => `Listo: tu saldo paper ahora es ${bal} USDC.`,
  needWalletFirst: "Creá tu wallet paper primero.",
  accountCreated: "Cuenta creada. Ahora entrá con tu contraseña.",
  accountBtn: "Cuenta", accountTitle: "Tu cuenta", accountClose: "Cerrar",
  accountEmailLabel: "Email de la sesión", accountSessionLabel: "Sesión",
  accountSessionLive: "Iniciada", accountSessionDemo: (h: number) => `Demo · expira en ${h} h`,
  accountModeNote: "Entorno paper. Esta cuenta no tiene dinero real ni claves.",
  accountLoadError: "No pude leer tu cuenta. Revisá la conexión e intentá de nuevo.",
  accountExpired: "Tu sesión venció. Volvé a entrar para ver tu cuenta.",
  walletBtn: "Wallet", walletTitle: "Mi wallet", walletTab: "Mi wallet", receiveTab: "Recibir",
  walletEmptyTitle: "Todavía no vinculaste una wallet",
  walletEmptyBody: "Onda no custodia claves: creás la wallet en tu propio navegador y la vinculás firmando un desafío.",
  walletBind: "Vincular wallet devnet", walletBinding: "Esperando tu firma…",
  walletBindUnavailable: "La wallet embebida no está habilitada en este entorno.",
  walletAddressLabel: "Dirección", walletCopy: "Copiar dirección", walletCopied: "Dirección copiada",
  walletBalancesTitle: "Saldos devnet", walletNoBalances: "Sin saldos de prueba todavía.",
  walletNoGas: "Esta wallet no tiene SOL: sin SOL no puede pagar el gas de un envío.",
  walletUnbind: "Desvincular", walletUnbindHint: "Desvincular no borra tu historial ni mueve fondos.",
  faucetTitle: "Fondos de prueba", faucetOnlyDevnet: "Solo en devnet: estos tokens no tienen valor.", faucetOpen: "Abrir el faucet",
  walletNetwork: (network: string) => network === "devnet" ? "DEVNET · sin dinero real" : String(network).toUpperCase(),
  walletLoadError: "No pude leer tu wallet. Revisá la conexión e intentá de nuevo.",
  walletActionFailed: "No se pudo completar. Probá de nuevo.",
  accountVerifiedLabel: "Email", accountVerified: "Verificado", accountUnverified: "Sin verificar",
  accountResend: "Reenviar enlace", accountResent: "Enlace reenviado",
  accountHandleLabel: "Handle", accountHandleSave: "Guardar", accountHandleSaved: "Handle actualizado.",
  accountLimitsTitle: "Límite de hoy",
  accountLimitsUsed: (used: string, daily: string) => `Usaste ${used} de ${daily} hoy`,
  accountLimitsPerOrder: (amount: string) => `hasta ${amount} por orden`,
  accountLimitsResets: (when: string) => `se reinicia a las ${when}`,
  accountLimitNotice: "límite provisional de USD 15, revisar antes de abrir al público",
  accountSessionsTitle: "Sesiones abiertas", accountSessionCurrent: "esta sesión", accountSessionRevoke: "Cerrar",
  accountSessionRevoked: "Sesión cerrada", accountNoSessions: "No hay otras sesiones abiertas.",
  accountDataTitle: "Tus datos", accountExport: "Exportar", accountDeleteHint: "Para borrar la cuenta escribí BORRAR.",
  accountDelete: "Borrar cuenta", accountDeleteWord: "BORRAR", accountActionFailed: "No se pudo completar. Probá de nuevo.",
  accountRetry: "Reintentar",
  creating: "Creando…", loggingIn: "Entrando…", loading: "Cargando…",
  connError: "No pude conectar con la API (¿está corriendo en :3001?).",
  stateFallback: (s: string) => `La operación quedó en estado ${s}. No se acreditó ningún activo.`,
  langSwitch: "ES",
  liveConnected: "En vivo · SSE", liveReconnecting: "Reconectando en vivo…", liveOffline: "Sin conexión en vivo · actualización manual",
  confirmUpdatedLive: "La propuesta se actualizó en vivo.",
  // asset detail (DIN-26)
  assetDetail: "Ficha del activo", assetInfo: "Info", backToRail: "Volver",
  fIssuer: "Emisor", fUnderlying: "Subyacente", fExchange: "Bolsa", fSector: "Sector",
  fIpo: "IPO", fInception: "Inception del ETF", fExpense: "Expense ratio", fType: "Tipo",
  fTypeEtf: "ETF", fTypeStock: "Acción",
  fPrice: "Precio en vivo", fChange24h: "Cambio 24 h", fVolume24h: "Volumen 24 h (token)",
  fUnderlyingMcap: "Market cap del subyacente", fHolders: "Holders del token",
  fMint: "Mint", fStandard: "Estándar", fNetwork: "Red",
  backingNote: "Onda opera en paper: precios reales, sin ejecución on-chain.",
  sourceAsOf: (name: string, date: string) => `Fuente: ${name} · al ${date}`,
  liveSource: (date: string) => `En vivo de Jupiter · ${date}`,
  investCta: (sym: string) => `Invertir US$ 10 en ${sym}`,
  viewAsset: (sym: string) => `Ver ficha de ${sym}`,
};
export type Dict = typeof ES;
const EN: Dict = {
  tagline: "· Your investing agent", livePrices: "Live prices · Jupiter", paperBadge: "Paper · no real money", logout: "Log out",
  authTitle: "Log in to start", authBody: "Create your demo account. No real funds, no keys: a paper ledger with real, live Jupiter prices.",
  email: "Email", password: "Password", passPh: "At least 8 characters", login: "Log in", register: "Create account",
  composerPh: "Ask your agent for something…", composerHint: "The agent proposes, you sign. Nothing executes without your gesture. Paper cap: US$25 per proposal · US$50 per day. Chat understands Spanish orders today (es-AR).",
  workspaceTabs: "Agent view", overviewTab: "Home", conversationTab: "Chat",
  conversationTitle: "Chat with Onda", conversationIntro: "Check your balance, review your paper portfolio, or ask for a quote.",
  chatLog: "Chat messages", messageLabel: "Your message", sendMessage: "Send",
  chatYou: "You", chatOnda: "Onda", chatError: "Error", chatSending: "Waiting for Onda to reply…",
  totalLabel: "Total value · paper", sparkCap: "Value this session · live prices",
  positions: "Positions · paper", watch: "Watchlist", history: "History", quickAmounts: "Quick amounts", tickerAria: "Live Jupiter prices",
  typing: "The agent is quoting…", livePriceJupiter: "live Jupiter price", livePrice: "live price", noPrice: "no price",
  held: "you hold", underlying: "underlying", fromUsd: "from US$1",
  totalDetailEmpty: "Log in to see your paper portfolio", totalDetailAllUsdc: "All in USDC, ready for your first buy",
  totalDetailPos: (usdc: string, n: number) => `${usdc} in USDC · ${n} live-valued position${n === 1 ? "" : "s"}`,
  usdcAvailable: "Available USDC", noWalletYet: "No paper wallet yet",
  walletNoteAnon: "Your paper wallet is a demo ledger — no keys, no real funds. Prices come live from Jupiter.",
  walletNoteHas: "Demo ledger — no keys, no real funds. Load paper USDC to trade.",
  walletNoteCreate: "Create it to load paper USDC and request your first quote.",
  createWallet: "Create paper wallet", deposit: "Load paper USDC", depAmtAria: "Amount to load in USD",
  walletReadTitle: "Solana wallet", walletReadNote: "Read only with Phantom. Onda doesn’t use these balances for trades.",
  walletNetworkLabel: "Balance network", walletPublicAddress: "Public address",
  walletDevnetNote: "Devnet: test balances. This network doesn’t show xStocks.",
  walletConnect: "Connect Phantom", walletConnecting: "Connecting…", walletDisconnect: "Disconnect",
  walletDisconnecting: "Disconnecting…", walletRefresh: "Refresh", walletRetry: "Try again",
  walletMissing: "The official Phantom extension wasn’t detected. Enable it in this browser and try again.",
  walletConnectingNote: "Confirm the connection in Phantom. No signature is requested.",
  walletConnectFailed: "The connection didn’t complete. You can try again.",
  walletAccountLost: "The account is no longer connected. Connect Phantom to see balances again.",
  walletDisconnectFailed: "Onda cleared the balances. If Phantom is still connected, disconnect from the extension.",
  walletLoading: "Reading Solana balances…", walletRpcFailed: "We couldn’t read balances on this network.",
  walletSessionExpired: "Your Onda session expired. Sign in again to view balances.",
  walletUpdated: (time: string) => `Checked at ${time}`,
  emptyPosAnonTitle: "Log in to see your positions", emptyPosAnon: "Once you have a wallet and positions, they appear here, valued live.",
  emptyPosTitle: "No positions yet", emptyPos: "When you buy, each asset appears here: amount, value and live price. Orders are phrased in Spanish today — try “Invertí 10 USD en el S&P 500”.",
  emptyHist: "No activity yet. Every agent proposal — signed, rejected or expired — is recorded here.",
  histBuy: "Buy", histSell: "Sell", histOf: "of",
  stExecuted: "executed", stRejected: "rejected", stExpired: "expired", stSuperseded: "superseded", stPending: "awaiting signature", stProposed: "proposed",
  confirmBuy: "Confirm your buy", confirmSell: "Confirm your sell", confirmAriaBuy: "Buy confirmation", confirmAriaSell: "Sell confirmation",
  expiresIn: "Expires in", expiredLabel: "Quote expired",
  youSell: "You sell", youInvest: "You invest", youReceive: "You receive",
  balanceAfter: (v: string) => `Balance after: ${v}`, paperUsdc: "Paper USDC", creditedOnSign: "Paper USDC, credited when you sign",
  perUnitLive: (sym: string, price: string) => `1 ${sym} = US$ ${price} · live Jupiter price`,
  guaranteedMin: (amt: string, sym: string) => `Guaranteed minimum: ${amt} ${sym} — if it is not met, nothing executes.`,
  techDetails: "Technical details", maxSlippage: "Max slippage", priceImpact: "Price impact", route: "Route",
  impliedPrice: "Implied quote price", quote: "Quote", mode: "Mode", modePaper: "Paper · no real money",
  modeReal: "Real · you sign with your wallet",
  gasLabel: "Gas (SOL)", gasEstimate: (sol: string) => `≈ ${sol} SOL`,
  gasYouPay: "Your wallet pays it", gasSponsored: "Another payer covers it",
  solShort: (need: string) => `Not enough SOL for gas: you need ≈ ${need} SOL in the wallet.`,
  solUnknown: "Could not read your SOL balance: check you have SOL for gas before signing.",
  walletSignsWith: (addr: string) => `Signature: ${addr}`,
  signingInPhantom: "Waiting for your signature in Phantom…",
  submittingTx: "Submitting and waiting for finality…",
  signedNoSend: "Nothing was sent.",
  receiptChainBuy: "Buy executed · on-chain",
  receiptWalletLine: (sym: string) => `${sym} landed in the wallet that signed. Nothing stayed in an Onda wallet.`,
  receiptProcessing: "Transaction submitted · waiting for finality",
  receiptExplorer: "View transaction",
  receiptExecuted: "Executed amount",
  receiptWalletBalance: "In your wallet now",
  receiptFee: "Gas paid",
  receiptFinality: "Finality",
  receiptProcessingBody: "The signature is already on the network. It is not resent: the receipt appears here once it is finalized.",
  slideToSign: "Slide to sign", slideAriaBuy: "Slide to sign the buy", slideAriaSell: "Slide to sign the sell",
  holdToSign: "or press and hold to sign", signButton: "Sign with button (accessible alternative)",
  signing: "Signing…", rejecting: "Rejecting…", reject: "Reject", editInChat: "Edit in chat",
  rejectedTitle: "Proposal rejected", nothingExecuted: "Nothing was executed.",
  tryWith: (sym: string) => `Try US$5 in ${sym}`, anotherQuote: "Build another quote",
  editTitle: "Rewrite it however you like", editBody: "Your request is back in the input. Change the amount or asset and I will build a new quote. This proposal stays in your history. Orders are understood in Spanish (es-AR) today.",
  expiredClosed: "This proposal is no longer active.", expiredStale: "This price is no longer guaranteed.",
  expiredBody: "Request a new quote and review again before signing.", newQuote: "Request a new quote", quoting: "Quoting…",
  expiredBot: "The quote expired before you signed, so nothing executed. By design: a stale price is never signed.",
  receiptBuy: "Buy executed · paper", receiptSell: "Sell executed · paper", todayAt: (t: string) => `today, ${t}`,
  refPrice: "Implied quote price", minMet: (amt: string, sym: string) => `${amt} ${sym} · met`,
  status: "Status", statusPaper: "Executed in paper · simulated at quote",
  followValue: (sym: string) => `What is my ${sym} worth today?`, followBuyMore: (sym: string) => `Buy US$5 more of ${sym}`, followPortfolio: "See my portfolio",
  askBalance: "¿Cuánto tengo?", askPortfolio: "Mostrame mi portfolio",
  greetNoWallet: "Hi. I am your paper agent: I quote live with Jupiter and nothing executes unless you sign it. First create your paper wallet from the panel on the right.",
  greetFunded: (bal: string) => `You have ${bal} in USDC to practice with — no real money. When you are ready, I will build a first buy and you sign it before anything executes. Where do we start?`,
  seeBalance: "See my balance", seePortfolio: "See my portfolio",
  promptInvest10: "Invest US$10 in SPYx", promptBuyApple: "Buy US$5 of Apple", promptBuyNvidia: "Buy US$5 of Nvidia",
  watchTitle: "Assets to watch", tokenSub: "xStocks token 1:1",
  walletCreated: "Paper wallet created. Load paper USDC and ask me for a quote (Spanish phrasing today).",
  depositDone: (bal: string) => `Done: your paper balance is now ${bal} USDC.`,
  needWalletFirst: "Create your paper wallet first.",
  accountCreated: "Account created. Now log in with your password.",
  accountBtn: "Account", accountTitle: "Your account", accountClose: "Close",
  accountEmailLabel: "Session email", accountSessionLabel: "Session",
  accountSessionLive: "Signed in", accountSessionDemo: (h: number) => `Demo · expires in ${h} h`,
  accountModeNote: "Paper environment. This account holds no real money and no keys.",
  accountLoadError: "Could not read your account. Check the connection and try again.",
  accountExpired: "Your session ended. Log in again to see your account.",
  walletBtn: "Wallet", walletTitle: "My wallet", walletTab: "My wallet", receiveTab: "Receive",
  walletEmptyTitle: "No wallet linked yet",
  walletEmptyBody: "Onda never holds your keys: you create the wallet in your own browser and link it by signing a challenge.",
  walletBind: "Link devnet wallet", walletBinding: "Waiting for your signature…",
  walletBindUnavailable: "The embedded wallet is not enabled in this environment.",
  walletAddressLabel: "Address", walletCopy: "Copy address", walletCopied: "Address copied",
  walletBalancesTitle: "Devnet balances", walletNoBalances: "No test balances yet.",
  walletNoGas: "This wallet has no SOL: without SOL it cannot pay gas for a transfer.",
  walletUnbind: "Unlink", walletUnbindHint: "Unlinking keeps your history and moves no funds.",
  faucetTitle: "Test funds", faucetOnlyDevnet: "Devnet only: these tokens have no value.", faucetOpen: "Open the faucet",
  walletNetwork: (network: string) => network === "devnet" ? "DEVNET · no real money" : String(network).toUpperCase(),
  walletLoadError: "Could not read your wallet. Check the connection and try again.",
  walletActionFailed: "That didn't work. Try again.",
  accountVerifiedLabel: "Email", accountVerified: "Verified", accountUnverified: "Unverified",
  accountResend: "Resend link", accountResent: "Link resent",
  accountHandleLabel: "Handle", accountHandleSave: "Save", accountHandleSaved: "Handle updated.",
  accountLimitsTitle: "Today's limit",
  accountLimitsUsed: (used: string, daily: string) => `You used ${used} of ${daily} today`,
  accountLimitsPerOrder: (amount: string) => `up to ${amount} per order`,
  accountLimitsResets: (when: string) => `resets at ${when}`,
  accountLimitNotice: "provisional limit of USD 15, to be reviewed before opening to the public",
  accountSessionsTitle: "Open sessions", accountSessionCurrent: "this session", accountSessionRevoke: "Sign out",
  accountSessionRevoked: "Session closed", accountNoSessions: "No other open sessions.",
  accountDataTitle: "Your data", accountExport: "Export", accountDeleteHint: "To delete the account, type DELETE.",
  accountDelete: "Delete account", accountDeleteWord: "DELETE", accountActionFailed: "That didn't work. Try again.",
  accountRetry: "Try again",
  creating: "Creating…", loggingIn: "Logging in…", loading: "Loading…",
  connError: "Could not reach the API (is it running on :3001?).",
  stateFallback: (s: string) => `The operation ended in state ${s}. No asset was credited.`,
  langSwitch: "EN",
  liveConnected: "Live · SSE", liveReconnecting: "Reconnecting live…", liveOffline: "Live connection down · manual refresh",
  confirmUpdatedLive: "The proposal was updated live.",
  assetDetail: "Asset details", assetInfo: "Info", backToRail: "Back",
  fIssuer: "Issuer", fUnderlying: "Underlying", fExchange: "Exchange", fSector: "Sector",
  fIpo: "IPO", fInception: "ETF inception", fExpense: "Expense ratio", fType: "Type",
  fTypeEtf: "ETF", fTypeStock: "Stock",
  fPrice: "Live price", fChange24h: "24h change", fVolume24h: "24h volume (token)",
  fUnderlyingMcap: "Underlying market cap", fHolders: "Token holders",
  fMint: "Mint", fStandard: "Standard", fNetwork: "Network",
  backingNote: "Onda runs in paper mode: real prices, no on-chain execution.",
  sourceAsOf: (name: string, date: string) => `Source: ${name} · as of ${date}`,
  liveSource: (date: string) => `Live from Jupiter · ${date}`,
  investCta: (sym: string) => `Invest US$10 in ${sym}`,
  viewAsset: (sym: string) => `View ${sym} details`,
};
export const S: Dict = IS_EN ? EN : ES;
// Server (apps/api) replies stay es-AR today — translating them client-side
// would fake agent output, so EN display leaves agent prose in Spanish and
// the screenshots disclose it. Only the patterns below are safe to localize:
// they are deterministic status lines, not agent reasoning.
export function localizeServerReply(text: string): string {
  if (!IS_EN || !text) return text;
  const m = text.match(/^Estás (comprando|vendiendo) ([\d.,]+) USD de (.+?) \(([A-Zx]+)\)\. Confirmá en la tarjeta para simular a quote\.$/);
  if (m) return `You are ${m[1] === "comprando" ? "buying" : "selling"} ${m[2].replace(".", "").replace(",", ".")} USD of ${m[3]} (${m[4]}). Confirm on the card to simulate at quote.`;
  return localizeAmounts(text);
}
// Server amounts arrive es-AR-formatted ("0,01355"); re-render every bare
// amount token in the active locale so EN never shows comma decimals.
export function localizeAmounts(text: string): string {
  if (!IS_EN || !text) return text;
  return text.replace(/\d{1,3}(?:\.\d{3})*,\d+|\d+,\d+/g, (tok) => {
    const n = Number(tok.replace(/\./g, "").replace(",", "."));
    return Number.isFinite(n) ? n.toLocaleString("en-US", { maximumFractionDigits: 6 }) : tok;
  });
}
export function localizeServerMessage(text: string): string {
  if (!IS_EN || !text) return text;
  if (text === "Compra cancelada. No se movió nada de tu wallet.") return "Buy cancelled. Nothing moved in your wallet.";
  const m = text.match(/^Listo\. Simulado a quote: se acreditaron ≈ ([\d.,]+) ([A-Zx]+) por ([\d.,]+) ([A-Zx]+) en tu saldo paper\. Esto no ejecutó ninguna transacción real\.$/);
  if (m) return `Done. Simulated at quote: ≈ ${m[1].replace(",", ".")} ${m[2]} credited for ${m[3]} ${m[4]} in your paper balance. No real transaction executed.`;
  return localizeAmounts(text);
}
