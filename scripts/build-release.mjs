import { build } from 'esbuild';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';

// Bundle on the development machine so a small production VPS only runs Node.
// Keep Node builtins (including SQLite) external; all npm runtime code is bundled.
await rm('release', { recursive: true, force: true });
await mkdir('release', { recursive: true });
await build({
  entryPoints: ['server/index.ts'],
  outfile: 'release/server.mjs',
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
  sourcemap: false,
  legalComments: 'eof',
  logLevel: 'info',
});
await cp('dist', 'release/dist', { recursive: true });
await writeFile(
  'release/RELEASE.txt',
  'Krikbuzz Live\nRuntime: Node.js 24\nStart: node server.mjs\nPersistent database: DATABASE_PATH\n',
);
console.log(
  'Release contains only the bundled server and public web assets. No .env or database is copied.',
);
