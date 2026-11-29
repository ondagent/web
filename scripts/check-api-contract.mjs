// Verifies that every /api/v1 path the web client calls exists in the API contract it
// declares in package.json ("onda.apiVersion" / "onda.contract"). Coarse on purpose: it
// catches a renamed or removed route, not a changed payload.
import { readFileSync, readdirSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const { apiVersion, contract: contractUrl } = pkg.onda ?? {};
if (!apiVersion || !contractUrl) throw new Error('package.json needs "onda": { "apiVersion", "contract" }');

const source = process.env.ONDA_CONTRACT_FILE
  ? readFileSync(process.env.ONDA_CONTRACT_FILE, "utf8")
  : await fetch(contractUrl).then((r) => {
      if (!r.ok) throw new Error(`cannot fetch ${contractUrl}: HTTP ${r.status}`);
      return r.text();
    });
const contract = JSON.parse(source);
if (contract.apiVersion !== apiVersion) {
  throw new Error(`web targets api ${apiVersion} but the contract says ${contract.apiVersion}`);
}

const segments = (path) => path.split("/").filter(Boolean);
const isParam = (seg) => /^\{.*\}$/.test(seg) || seg === "*";
const routes = contract.routes.map((r) => ({ ...r, segs: segments(r.path) }));

const calls = new Map();
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
    if (entry.isDirectory()) walk(path);
    else if (/\.(ts|tsx)$/.test(entry.name)) {
      const text = readFileSync(path, "utf8");
      for (const m of text.matchAll(/["'`](\/api\/v1\/[^"'`?]*)/g)) {
        const literal = m[1].replace(/\$\{[^}]*\}/g, "*").replace(/\$\{.*$/, "*");
        calls.set(literal, entry.name);
      }
    }
  }
};
walk(new URL("../src/", import.meta.url));

const missing = [];
for (const [literal, file] of calls) {
  const want = segments(literal);
  const ok = routes.some(
    (r) => want.length <= r.segs.length && want.every((seg, i) => isParam(seg) || isParam(r.segs[i]) || seg === r.segs[i]),
  );
  if (!ok) missing.push(`${literal} (${file})`);
}
if (missing.length) {
  console.error(`Paths the web calls that api ${apiVersion} does not publish:\n  ${missing.join("\n  ")}`);
  process.exit(1);
}
console.log(`ok: ${calls.size} api paths used by the web exist in the api ${apiVersion} contract`);
