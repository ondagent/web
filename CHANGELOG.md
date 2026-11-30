# Changelog

Release notes for `ondagent/web` (Spanish, the project's working language). **Version: web 0.14.0, targeting api 0.14.0.** The web client shipped together with the API in the original monorepo (`meschinidino/agent-trading`), so release notes up to 0.13.1 are shared: the full list, including the UI work of earlier versions, is in the [`ondagent/api` CHANGELOG](https://github.com/ondagent/api/blob/main/CHANGELOG.md). The two web-specific releases that closed the monorepo era are repeated below.

## [Unreleased]

### Added
- **Compra real firmada en Phantom (v0.14.0):** la tarjeta de confirmación muestra lo que cuesta el gas en SOL, la wallet que firma y un aviso en rojo cuando el saldo de SOL no alcanza para firmar. Con la ejecución real encendida, deslizar para firmar pide la firma a Phantom (`signTransaction` sobre la transacción que armó Onda), envía los bytes firmados a `POST /api/v1/confirmations/{id}/submit` y muestra el comprobante on-chain: monto ejecutado, saldo resultante en la wallet, gas pagado, finalidad y link al explorer de la red. Si el usuario rechaza en Phantom, o la wallet conectada no es la que armó la compra, no se envía nada y se dice explícitamente. La clave privada nunca sale de la extensión. Nuevo módulo `src/signed-execution.ts` con tests propios y un test de contrato que ahora apunta a api 0.14.0.

### Changed
- **Repositorio dividido en tres:** la web pasó de `apps/web` a la raíz de `ondagent/web`, con la historia de sus archivos. La versión no cambia (0.13.1).
- `package.json` declara la API que apunta (`onda.apiVersion` = 0.14.0 y la URL del contrato en el tag `v0.14.0` de `ondagent/api`). Nuevo `pnpm check:contract` (y job de CI) que verifica que cada ruta `/api/v1/…` que llama el código exista en ese contrato.
- Scripts nuevos: `pnpm typecheck` y `pnpm dev` (antes `pnpm --filter web dev`). El proxy `ONDA_API_TARGET` de `vite.config.ts` no cambia. `docs/dev-setup.md` se movió acá y su camino local en Go apunta ahora al clon de `ondagent/api`.
- `pnpm-lock.yaml` propio (la web ya no es un workspace) y `pnpm-workspace.yaml` solo con `allowBuilds`.
- CI propio: typecheck, build, tests (`node --test` con JSDOM) y verificación del contrato. Producción sigue desplegándose desde el monorepo original; la imagen la construye `ondagent/api` con `WEB_REF`.

### Removed
- El test estático "el backend y el MCP no tienen firmante ni secretos de Privy" salió de `test/privy-static.test.ts` porque lee código del backend; ahora vive en `ondagent/api` (`apps/api/test/no-privy.test.ts`). Los otros tests de la web no cambian.

## [0.13.1] - 2026-11-29

### Added
- **Desarrollo local de la web contra la API pública (DIN-54):** `apps/web/vite.config.ts` proxea `/api`, `/mcp`, `/oauth`, `/.well-known` y `/health` al origen público (`ONDA_API_TARGET`, sobreescribible), así que un frontend local funciona sin CORS y sin backend. La cookie de sesión (`localhost`, `Path=/`, `HttpOnly`, `SameSite=Lax`, sin `Secure`) sobrevive al proxy sin cambios. Nueva guía probada de punta a punta en [`docs/dev-setup.md`](docs/dev-setup.md), con el camino local en Go (`PAPER_PLAN_ENABLED=true`, `EXECUTION_ENABLED=false`) y los límites de ensayar contra producción.

## [0.12.0] - 2026-11-29

### Added
- **Pantalla de plan en la web (DIN-51, DIN-49):** `/plan` muestra el plan vigente, permite crearlo y editarlo sin pasar por el chat, lista el historial de revisiones con su vigencia UTC y renderiza el informe mensual del ledger, todo en ES/EN. Solo aparece con `paperPlanVersion: 1`; con Node muestra un aviso y no llama ninguna ruta. Las escrituras llevan `requestId` y el servidor las deduplica (nuevo `GET /api/v1/paper-plan/revisions`), y los códigos `PLAN_CHANGED` y `PLAN_DATA_UNAVAILABLE` se traducen en la UI. Las tablas del plan se crean al arrancar con reintentos dentro del presupuesto de boot y el proceso falla cerrado si el volumen sigue tomado. Sin despliegue; `PAPER_PLAN_ENABLED=false` por defecto.
