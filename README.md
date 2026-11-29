English | [Español](README.es.md)

# Onda Web

**Your own personal broker.** Onda is a natural-language investing agent that buys tokenized stocks and ETFs (xStocks) from a crypto wallet behind a confirmation gate. This repository is the **web client**: the "Terminal amable" UI (Vite + TypeScript) with chat, the slide-to-sign confirmation card, portfolio, asset sheets, the paper plan screen, a guided tour and the "Connect your agent" panel.

**Version 0.13.1** · Targets **api 0.13.1** · Live preview: https://onda.wonderfulsky-b50ff12c.eastus.azurecontainerapps.io/ · Internal demo, **paper execution only** (`EXECUTION_ENABLED=false`). Nothing here is financial advice.

## How the three repositories relate

Onda used to live in one monorepo (`meschinidino/agent-trading`, last commit `6c38979`, v0.13.1); it is now three repositories with the history of each moved path preserved:

| Repository | What it holds | Version |
| --- | --- | --- |
| [`ondagent/api`](https://github.com/ondagent/api) | Go backend, Node rollback API, Dockerfiles, deploy, specs and the contract | 0.13.1 |
| [`ondagent/web`](https://github.com/ondagent/web) (this one) | Web client and the local development guide | 0.13.1 |
| [`ondagent/landing`](https://github.com/ondagent/landing) | Static landing on Cloudflare Pages | 0.1.0 |

This client calls the API and shares no code with it. The API version it targets is `onda.apiVersion` in [`package.json`](package.json), next to the URL of the published contract (`api-contract.json` at tag `v0.13.1` of `ondagent/api`). `pnpm check:contract` (and CI) verifies that every `/api/v1/…` path the code calls exists in that contract. The production image is built by `ondagent/api`, which bundles this client at a pinned tag. Raising `onda.apiVersion` is an explicit change in this repository.

## Quickstart

Requirements: Node 24+ and pnpm 12.11.2 (`corepack enable` provides it, or install pnpm 12), git and a modern browser.

```bash
git clone https://github.com/ondagent/web
cd web
pnpm install
pnpm dev          # http://localhost:5173
```

The Vite dev server proxies `/api`, `/mcp`, `/oauth`, `/.well-known` and `/health` to the public API (no CORS, no local backend). To point it at another instance, for example the local Go API from [`ondagent/api`](https://github.com/ondagent/api#quickstart-go-backend-paper-mode):

```bash
ONDA_API_TARGET=http://127.0.0.1:3001 pnpm dev
```

The full guide (session cookie behaviour, limits of testing against production, local Go backend) is [`docs/dev-setup.md`](docs/dev-setup.md), in Spanish. You will be writing to a shared paper database: use a throwaway email.

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Vite on :5173 with the API proxy |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm build` | Production build into `dist/` |
| `pnpm test` | Tests with `node --test` and JSDOM |
| `pnpm check:contract` | Checks the paths the web calls against the targeted API contract (needs network) |

There is no `VITE_API_URL` by default: the client calls relative paths and works behind the API's same-origin serving (`SERVE_WEB=true`). The `VITE_PRIVY_*` variables in [`.env.example`](.env.example) control the embedded-wallet devnet PoC (off by default).

## CI and deploy

`.github/workflows/ci.yml`: typecheck, build, tests and the contract check on pull requests and pushes to `main`. This client does not deploy on its own: `ondagent/api` builds it into its image (`ARG WEB_REF`, see its `deploy/README.md`). Production keeps running from the original monorepo until told otherwise.

## Contributing and license

See [`CONTRIBUTING.md`](CONTRIBUTING.md). Licensed under the Apache License 2.0, see [`LICENSE`](LICENSE).
