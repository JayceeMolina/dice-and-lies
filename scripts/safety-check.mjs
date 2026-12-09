// Checks the installed dependency list against the project's safety rules.
// Run with: npm run check:safe
import { readFileSync } from 'node:fs';

const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
const pkgs = Object.entries(lock.packages).filter(([path]) => path !== '');

// Licenses that are free to use, including in a commercial game.
const ALLOWED_LICENSES = new Set([
  'MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'BlueOak-1.0.0', 'CC0-1.0',
]);

// Also free to use, but only for development tools that never ship in the game.
// MPL-2.0 only asks you to share changes you make to those files themselves.
const ALLOWED_DEV_ONLY_LICENSES = new Set(['MPL-2.0']);

// Packages that are allowed to have install scripts. They never run, because
// .npmrc sets ignore-scripts=true. Anything new on this list needs a human decision.
const ALLOWED_INSTALL_SCRIPTS = new Set(['node_modules/esbuild', 'node_modules/fsevents']);

const problems = [];

for (const [path, info] of pkgs) {
  // 1. Every package must come from the official npm registry.
  if (!info.resolved || !info.resolved.startsWith('https://registry.npmjs.org/')) {
    problems.push(`${path}: not from registry.npmjs.org (${info.resolved ?? 'no source'})`);
  }

  // 2. No new install scripts.
  if (info.hasInstallScript && !ALLOWED_INSTALL_SCRIPTS.has(path)) {
    problems.push(`${path}: has an install script that is not on the reviewed list`);
  }

  // 3. Licenses must be on the allowed list (OR/AND expressions: every part must be allowed).
  const license = info.license ?? 'UNKNOWN';
  const parts = String(license).split(/\s+(?:OR|AND)\s+|[()]/).map((s) => s.trim()).filter(Boolean);
  const allowed = (p) => ALLOWED_LICENSES.has(p) || (info.dev === true && ALLOWED_DEV_ONLY_LICENSES.has(p));
  if (!parts.every(allowed)) {
    problems.push(`${path}: license "${license}" is not on the allowed list`);
  }
}

if (problems.length) {
  console.error(`Safety check FAILED (${problems.length} problem${problems.length === 1 ? '' : 's'}):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`Safety check passed: ${pkgs.length} packages, all from the official registry, all on allowed licenses, no unreviewed install scripts.`);
