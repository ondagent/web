# Contributing

Small, reviewable PRs against `main`.

## Before you open a PR

```bash
pnpm install --frozen-lockfile
pnpm typecheck && pnpm build && pnpm test && pnpm check:contract
```

GitHub Actions runs the same four checks. `check:contract` needs network access to fetch the contract the web targets (`onda.contract` in `package.json`); to test against a local checkout of `ondagent/api` set `ONDA_CONTRACT_FILE=../api/docs/contract/api-contract.json`.

## Rules of the house

- **Paper trail in the same PR:** bump `version` in `package.json` per semver and add a `CHANGELOG.md` entry; keep `README.md` and `README.es.md` in sync.
- **API version is explicit.** When the web starts calling a new route or relies on a new field, raise `onda.apiVersion` and `onda.contract` together to the `ondagent/api` tag that publishes it, and say so in the CHANGELOG.
- **The confirmation gate is the backend's.** The UI only presents it. Signing happens behind an explicit user gesture and never silently (the static Privy tests enforce this for the PoC wallet).
- **`EXECUTION_ENABLED=false` in every example.** No real funds.
- **Never commit secrets.** No `.env` files, tokens or keys. `VITE_*` values are public by construction.
- User-facing strings: Spanish first (rioplatense-neutral) with an English display translation; docs under `docs/` are in Spanish.
- **No PR merges without the project owner's explicit word** on that PR. No auto-merge, no `--delete-branch`.
- Keep the diff honest: only claim commands and behaviors you actually ran.
