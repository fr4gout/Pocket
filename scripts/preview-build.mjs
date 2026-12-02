// Offline preview bundle (used for QA when Vite isn't installed). Not part of the app build.
import { build } from 'esbuild';
import { writeFileSync, readFileSync } from 'node:fs';
const out = process.argv[2] ?? 'preview';
await build({
  entryPoints: ['src/main.tsx'],
  bundle: true,
  outdir: out,
  format: 'esm',
  jsx: 'automatic',
  loader: { '.svg': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"' },
  minify: false,
  sourcemap: false,
  logLevel: 'warning',
});
const html = readFileSync('index.html', 'utf8')
  .replace('<script type="module" src="/src/main.tsx"></script>', '<link rel="stylesheet" href="./main.css"><script type="module" src="./main.js"></script>')
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '');
writeFileSync(`${out}/index.html`, html);
console.log('built', out);
