#!/usr/bin/env bash
set -euo pipefail

out=${1:?Usage: pnpm pack:release /path/to/new/output-directory}
sha=$(git rev-parse HEAD)
test -z "${GITHUB_SHA:-}" || test "$sha" = "$GITHUB_SHA"
test -f dist/index.html
test -d dist/assets
mkdir "$out"
tar -czf "$out/onda-web-dist.tar.gz" dist/
(cd "$out" && shasum -a 256 onda-web-dist.tar.gz > onda-web-dist.tar.gz.sha256)

node --input-type=module - "$out" "$sha" <<'JS'
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [out, sourceSha] = process.argv.slice(2);
const { version, onda } = JSON.parse(readFileSync("package.json", "utf8"));
const env = process.env;
const archive = "onda-web-dist.tar.gz";
const metadata = {
  sourceSha,
  archive,
  sha256: readFileSync(join(out, archive + ".sha256"), "utf8").split(" ")[0],
  version,
  apiVersion: onda.apiVersion,
  profile: "same-origin, Privy disabled",
  packagedAt: new Date().toISOString(),
  repository: env.GITHUB_REPOSITORY ?? "ondagent/web",
  ref: env.GITHUB_REF ?? null,
  event: env.GITHUB_EVENT_NAME ?? null,
  runUrl: env.GITHUB_RUN_ID
    ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}/attempts/${env.GITHUB_RUN_ATTEMPT}`
    : null,
};
writeFileSync(join(out, "metadata.json"), JSON.stringify(metadata, null, 2) + "\n");
JS
