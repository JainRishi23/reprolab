// Checks that every package a workspace imports is declared in that
// workspace's own package.json.
//
// Why: npm puts shared packages in one top-level node_modules folder. So a
// workspace can import a package it never declared, and everything works on
// your computer. On a server that installs only some workspaces, the package
// is missing and the build fails. This check catches that before a deploy.
import { readFileSync, readdirSync } from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';

const root = JSON.parse(readFileSync('package.json', 'utf8'));
const builtin = new Set(builtinModules);
const rootDev = new Set(Object.keys(root.devDependencies ?? {}));

/** Files that never run in production: tests, test helpers, build configs. */
const isDevFile = (file) =>
  /\.test\.tsx?$|[\\/]test[\\/]|[\\/]e2e[\\/]|vite\.config\.ts$|[\\/]dev\.ts$/.test(file);

/** "@scope/name/sub" -> "@scope/name", "name/sub" -> "name". */
const packageOf = (specifier) =>
  specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0];

function* sourceFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!['node_modules', 'dist', '.runs', 'public'].includes(entry.name)) yield* sourceFiles(full);
    } else if (/\.tsx?$/.test(entry.name)) {
      yield full;
    }
  }
}

// An import statement, not the word "from" inside a string: the line must
// start with `import` or with the `} from` that closes a multi-line import.
const IMPORT = /^\s*(?:import\b[^'"]*?|\}\s*from\s*|export\b[^'"]*?from\s*)['"]([^'"]+)['"]/gm;

let problems = 0;
for (const workspace of root.workspaces) {
  const pkg = JSON.parse(readFileSync(path.join(workspace, 'package.json'), 'utf8'));
  const runtime = new Set(Object.keys(pkg.dependencies ?? {}));
  const dev = new Set(Object.keys(pkg.devDependencies ?? {}));

  for (const file of sourceFiles(workspace)) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(IMPORT)) {
      const specifier = match[1];
      if (specifier.startsWith('.') || specifier.startsWith('node:') || builtin.has(specifier)) continue;
      const name = packageOf(specifier);
      const typeOnly = /^\s*import\s+type\b/.test(match[0]);
      const where = `${file}: "${name}"`;

      if (isDevFile(file) || typeOnly) {
        // Tests and types may come from this workspace or from the root.
        if (!runtime.has(name) && !dev.has(name) && !rootDev.has(name)) {
          console.error(`${where} is imported but declared nowhere.`);
          problems += 1;
        }
      } else if (!runtime.has(name)) {
        console.error(
          dev.has(name)
            ? `${where} is used at runtime but is only a devDependency.`
            : `${where} is used at runtime but is not in this workspace's dependencies.`,
        );
        problems += 1;
      }
    }
  }
}

if (problems > 0) {
  console.error(`\n${String(problems)} undeclared import(s).`);
  process.exit(1);
}
console.log('Every import is declared in its own workspace.');
