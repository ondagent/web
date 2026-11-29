# PoC wallet embebida Privy (devnet) — AGEN-49 / DIN-41

Panel **Wallet Onda (prueba devnet)**, apagado por defecto. Se activa con `VITE_PRIVY_ENABLED=true` y `VITE_PRIVY_APP_ID` (client id público; sin secreto de app). Solo Solana devnet, tope de 0,005 SOL por transferencia. No usa Jupiter, el ledger paper ni el backend de Onda.

## Qué hace
Login por email (Privy) → wallet embebida Solana → lectura de saldo devnet → transferencia de prueba que **exige una confirmación explícita en pantalla** antes de llamar a `useSignTransaction` → recibo solo cuando la transacción queda `finalized` (`meta.err = null`). El envío lo hace el browser al RPC; si queda incierto no se reenvía.

## Integración
Onda es Vite sin React. El panel es una isla React cargada con `import()` solo si el flag está activo: con el flag apagado el bundle principal no cambia (el chunk ni se emite). Código en `apps/web/src/privy/`.

## Gate de firma: hallazgos
- **No existe un modo de firma silenciosa que Onda no controle, pero sí uno que Onda puede prender por error**: `showWalletUIs: false` (config global de `PrivyProvider` y opción por llamada de `uiOptions`) hace que `signTransaction` firme sin modal de Privy (tipos del SDK 3.52.1: "If the `config.embeddedWallets.showWalletUIs` property is set to false, the signature will..."). El PoC lo fija en `true` en ambos niveles y un test estático falla si aparece `showWalletUIs: false`. El default real depende también de la config del dashboard de Privy, que no pudimos ver sin cuenta: por eso se fuerza del lado del código.
- Onda tampoco usa signers delegados, `useHeadlessDelegatedActions`, `useSessionSigners` ni `useSignAndSendTransaction` (test estático). No hay secreto de app, y el backend y el MCP no referencian Privy (test estático).
- **Límite honesto:** el modal de Privy y el botón de Onda son controles de UX en el browser. Cualquier JS que corra en el origen de Onda con la sesión de Privy abierta puede llamar a las mismas APIs del SDK (un XSS podría saltear el botón de Onda y, solo si además cambia `showWalletUIs`, también el modal de Privy). Esto **no está probado como imposible**; no se probó que Privy imponga verificación fresca por transacción del lado del vendor. Mitigación pendiente: MFA/verificación por acto en el dashboard, CSP estricta.
- El gate propio (`gate.ts`) agrega: intent atado a origen/destino/monto, uso único, vencimiento 60 s, y rechazo de `isTrusted !== true`.

## Qué se probó de verdad y qué no
- Real: tests unitarios del gate, tests DOM del panel (jsdom + React), tests estáticos del código, build con y sin flag, carga real del SDK con el App ID desde `localhost:5173` y apertura del modal de login de Privy (email).
- Simulado: en jsdom no existen eventos `isTrusted=true`; el caso "gesto real" usa una costura de test (`gestureOf`), y el caso "script" usa la verificación real del navegador simulado por jsdom (siempre no confiable).
- **No probado (gap):** login con código de email (solo Dino puede ingresarlo), creación de wallet, saldo, firma, envío y recibo finalized live. El RPC público de devnet tampoco sirve airdrops, así que el fondeo también requiere una acción manual.
- No se afirma compatibilidad con Jupiter.

## Cómo probarlo (Dino)
```
cd apps/web && cp .env.example .env.local   # poner VITE_PRIVY_ENABLED=true
pnpm dev                                    # localhost:5173
```
Ingresar a Onda, usar el panel, entrar con el email, fondear la dirección en devnet y transferir 0,001 SOL.
