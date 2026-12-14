#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const failures = [];
for (const path of ['src/app.css', 'src/base.css', 'src/scoreboard.css']) {
  if (!existsSync(join(root, path))) failures.push(`${path} is missing`);
}
if (!failures.length) {
  const app = read('src/app.css');
  const main = read('src/main.tsx');
  const layerOrder = app.indexOf('@layer base, scoreboard;');
  const baseImport = app.indexOf("@import './base.css' layer(base);");
  const scoreboardImport = app.indexOf("@import './scoreboard.css' layer(scoreboard);");
  if (layerOrder !== 0) failures.push('src/app.css must declare @layer base, scoreboard first');
  if (baseImport === -1 || scoreboardImport === -1 || baseImport > scoreboardImport)
    failures.push('src/app.css must import base.css before scoreboard.css in those layers');
  if (!main.includes("import './app.css';")) failures.push('src/main.tsx must import src/app.css');
  if (/import\s+['"]\.\/(base|scoreboard)\.css['"]/.test(main))
    failures.push('src/main.tsx must not import base.css or scoreboard.css directly');
}
if (failures.length) {
  console.error('CSS layer check failed:');
  for (const failure of failures) console.error(`  ${failure}`);
  process.exit(1);
}
console.log('CSS layers are explicit: base then scoreboard');
