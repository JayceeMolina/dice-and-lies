// Builds the playable game into dist/ using only TypeScript (already a dev dependency).
// Run with: npm run build
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('..', import.meta.url));
const src = join(root, 'src');
const out = join(root, 'dist');

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

let files = 0;
for (const file of walk(src)) {
  // Tests and type declarations are not part of the game.
  if (!file.endsWith('.ts') || file.endsWith('.test.ts') || file.endsWith('.d.ts')) continue;
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, isolatedModules: true },
  });
  // Browsers need file extensions on relative imports (static and dynamic); the source leaves them off.
  // The one outside library, three.js, is copied below and loaded from our own server.
  const code = outputText
    .replace(/(\bfrom\s+['"])(\.{1,2}\/[^'"]+)(['"])/g, '$1$2.js$3')
    .replace(/(\bimport\(\s*['"])(\.{1,2}\/[^'"]+)(['"]\s*\))/g, '$1$2.js$3')
    .replace(/(\bfrom\s+)['"]three['"]/g, "$1'/vendor/three/three.module.js'");
  const target = join(out, relative(src, file).replace(/\.ts$/, '.js'));
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, code);
  files += 1;
}

cpSync(join(root, 'web'), out, { recursive: true });

// three.js: only the two files the browser needs, plus its license (MIT asks for it to travel with the code).
const three = join(root, 'node_modules', 'three');
const vendor = join(out, 'vendor', 'three');
mkdirSync(vendor, { recursive: true });
for (const name of ['three.module.js', 'three.core.js']) cpSync(join(three, 'build', name), join(vendor, name));
cpSync(join(three, 'LICENSE'), join(vendor, 'LICENSE.txt'));
console.log(`Built ${files} scripts and the page into dist/.`);
