// Checks the installed dependency list against the project's safety rules.
// Run with: npm run check:safe
import { readFileSync } from 'node:fs';

const read = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const lock = read('../package-lock.json');
const manifest = read('../package.json');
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

const EXACT_VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const problems = [];

// 0. Direct dependencies must be pinned exactly, and the lockfile must agree with package.json.
const root = lock.packages[''] ?? {};
for (const kind of ['dependencies', 'devDependencies', 'optionalDependencies']) {
  const wanted = manifest[kind] ?? {};
  const locked = root[kind] ?? {};
  for (const [name, range] of Object.entries(wanted)) {
    if (!EXACT_VERSION.test(range)) problems.push(`package.json ${kind}.${name}: "${range}" is not an exact version`);
    if (locked[name] !== range) {
      problems.push(`package-lock.json is out of sync for ${name} (package.json "${range}", lock "${locked[name] ?? 'missing'}")`);
    }
  }
  for (const name of Object.keys(locked)) {
    if (!(name in wanted)) problems.push(`package-lock.json lists ${name} in ${kind} but package.json does not`);
  }
}

for (const [path, info] of pkgs) {
  // 1. Every package must come from the official npm registry.
  if (!info.resolved || !info.resolved.startsWith('https://registry.npmjs.org/')) {
    problems.push(`${path}: not from registry.npmjs.org (${info.resolved ?? 'no source'})`);
  }

  // 2. Every package must have a sha512 integrity hash, so tampered downloads are rejected.
  if (!/^sha512-/.test(info.integrity ?? '')) {
    problems.push(`${path}: missing sha512 integrity hash`);
  }

  // 3. No new install scripts.
  if (info.hasInstallScript && !ALLOWED_INSTALL_SCRIPTS.has(path)) {
    problems.push(`${path}: has an install script that is not on the reviewed list`);
  }

  // 4. Licenses must be on the allowed list (OR/AND expressions: every part must be allowed).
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
const shipped = pkgs.filter(([, i]) => i.dev !== true).length;
console.log(
  `Safety check passed: ${pkgs.length} packages (${shipped} would ship in the game), ` +
    'all pinned, from the official registry, integrity-hashed, on allowed licenses, no unreviewed install scripts.',
);
