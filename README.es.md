[English](README.md) | Español

# Onda Web

**Your own personal broker.** (*Tu broker personal.*) Onda es un agente inversor en lenguaje natural que compra acciones y ETFs tokenizados (xStocks) desde una wallet cripto detrás de una compuerta de confirmación. Este repositorio es el **cliente web**: la UI "Terminal amable" (Vite + TypeScript), con chat, tarjeta de confirmación con slide-to-sign, portfolio, fichas de activo, plan paper, tour guiado y panel "Conectá tu agente".

**Versión 0.13.1** · Apunta a **api 0.13.1** · Preview en vivo: https://onda.wonderfulsky-b50ff12c.eastus.azurecontainerapps.io/ · Demo interna, **solo ejecución paper** (`EXECUTION_ENABLED=false`). Nada de esto es asesoramiento financiero.

## Cómo se relacionan los tres repositorios

Onda vivía en un monorepo (`meschinidino/agent-trading`, último commit `6c38979`, v0.13.1); ahora son tres repositorios con la historia de cada ruta movida:

| Repositorio | Qué contiene | Versión |
| --- | --- | --- |
| [`ondagent/api`](https://github.com/ondagent/api) | Backend Go, API Node de rollback, Dockerfiles, deploy, specs y el contrato | 0.13.1 |
| [`ondagent/web`](https://github.com/ondagent/web) (este) | Cliente web y guía de desarrollo local | 0.13.1 |
| [`ondagent/landing`](https://github.com/ondagent/landing) | Landing estática en Cloudflare Pages | 0.1.0 |

Esta web llama a la API; no comparte código con ella. La versión de API que apunta está en `onda.apiVersion` de [`package.json`](package.json), junto con la URL del contrato publicado (`api-contract.json` en el tag `v0.13.1` de `ondagent/api`). `pnpm check:contract` (y el CI) verifica que cada ruta `/api/v1/…` que usa el código exista en ese contrato. La imagen de producción la construye `ondagent/api`, que incluye esta web en un tag fijo. Subir `onda.apiVersion` es un cambio explícito de este repo.

## Inicio rápido

Requisitos: Node 24+ y pnpm 12.11.2 (`corepack enable` lo habilita, o instalá pnpm 12), git y un navegador moderno.

```bash
git clone https://github.com/ondagent/web
cd web
pnpm install
pnpm dev          # http://localhost:5173
```

El dev server de Vite reenvía `/api`, `/mcp`, `/oauth`, `/.well-known` y `/health` a la API pública (sin CORS ni backend local). Para apuntar a otra instancia, por ejemplo la API Go local de [`ondagent/api`](https://github.com/ondagent/api#quickstart-go-backend-paper-mode):

```bash
ONDA_API_TARGET=http://127.0.0.1:3001 pnpm dev
```

La guía completa (cookie de sesión, límites de probar contra producción, backend Go local) está en [`docs/dev-setup.md`](docs/dev-setup.md). Estás contra una base paper compartida: usá un email descartable.

## Scripts

| Comando | Qué hace |
| --- | --- |
| `pnpm dev` | Vite en :5173 con el proxy a la API |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm build` | Build de producción en `dist/` |
| `pnpm test` | Tests con `node --test` y JSDOM |
| `pnpm check:contract` | Verifica las rutas que llama la web contra el contrato de la API que apunta (requiere red) |

La web no tiene `VITE_API_URL` por defecto: llama a rutas relativas y funciona detrás del servido same-origin de la API (`SERVE_WEB=true`). Las variables `VITE_PRIVY_*` de [`.env.example`](.env.example) controlan el PoC de wallet embebida en devnet (apagado por defecto).

## CI y deploy

`.github/workflows/ci.yml`: typecheck, build, tests y verificación del contrato en pull requests y pushes a `main`. Esta web no se despliega sola: `ondagent/api` la construye dentro de su imagen (`ARG WEB_REF`, ver su `deploy/README.md`). Producción sigue corriendo desde el monorepo original hasta nueva orden.

## Contribuir y licencia

Ver [`CONTRIBUTING.md`](CONTRIBUTING.md). Licencia Apache 2.0, ver [`LICENSE`](LICENSE).
