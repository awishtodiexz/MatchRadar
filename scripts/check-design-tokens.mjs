#!/usr/bin/env node
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcRoot = join(root, 'src');
const failures = [];

function walk(dir, exts) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...walk(path, exts));
    else if (exts.some((ext) => entry.endsWith(ext)) && !entry.includes('.test.')) out.push(path);
  }
  return out;
}

const rel = (path) => relative(root, path).split('\\').join('/');
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

// 1. Letter-spacing must come from the --tracking-* tokens (px nudges on
//    scoreboard numerals are glyph geometry, not typography).
// 2. Single-value border-radius must be a token or <= 3px micro geometry.
// 3. Font sizes >= 11px must come from the --font-* scale; smaller literals
//    are crest-initial / pitch glyphs inside fixed-size marks.
for (const file of walk(srcRoot, ['.css'])) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/letter-spacing\s*:\s*-?[\d.]+em/g))
    failures.push(`${rel(file)}:${lineOf(text, m.index)} literal letter-spacing "${m[0]}" — use a --tracking-* token`);
  for (const m of text.matchAll(/border-radius\s*:\s*(\d+(?:\.\d+)?)px\s*;/g))
    if (parseFloat(m[1]) > 3)
      failures.push(`${rel(file)}:${lineOf(text, m.index)} literal border-radius "${m[0]}" — use a --radius-* token`);
  for (const m of text.matchAll(/font-size\s*:\s*(\d+(?:\.\d+)?)px\s*;/g))
    if (parseFloat(m[1]) >= 11)
      failures.push(`${rel(file)}:${lineOf(text, m.index)} literal font-size "${m[0]}" — use a --font-* token`);
  for (const m of text.matchAll(/:\s*-var\(/g))
    failures.push(
      `${rel(file)}:${lineOf(text, m.index)} invalid negative token shorthand "${m[0]}" — use calc(-1 * var(...))`,
    );
  // 4. Transition/animation durations must use --duration-* tokens.
  for (const m of text.matchAll(/(?:transition|animation)(?:-duration|-delay)?\s*:[^;]*?(\d+(?:\.\d+)?(?:ms|s))\b/g))
    failures.push(`${rel(file)}:${lineOf(text, m.index)} raw duration "${m[1]}" — use a --duration-* token`);
  // 5. No hardcoded colors outside token definitions or var() fallbacks.
  let stripped = text.replace(/--[\w-]+\s*:[^;]+;/gs, '');
  let prev;
  do {
    prev = stripped;
    stripped = stripped.replace(/var\((?:[^()]|\([^()]*\))*\)/g, 'var()');
  } while (stripped !== prev);
  stripped.split('\n').forEach((line, i) => {
    if (/#[0-9a-fA-F]{3,8}\b/.test(line) || /rgba?\(\s*\d/.test(line))
      failures.push(`${rel(file)}:${i + 1} hardcoded color — use a design token: ${line.trim().slice(0, 90)}`);
  });
}

// 6. Icon sizes come from one scale: 12 dense, 14 standard, 16 emphasized,
//    24 hero (9/10/11 stay reserved for pitch/event glyphs). Lucide icons
//    keep the default stroke weight; no 1.75px chrome variant.
const ICON_SIZES = new Set(['9', '10', '11', '12', '14', '16', '24']);
for (const file of walk(srcRoot, ['.tsx'])) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/\bsize=\{(\d+)\}|\bsize="(\d+)"/g)) {
    const size = m[1] ?? m[2];
    if (!ICON_SIZES.has(size))
      failures.push(`${rel(file)}:${lineOf(text, m.index)} icon size ${size} is off the 12/14/16/24 scale`);
  }
  for (const m of text.matchAll(/strokeWidth=\{1\.75\}/g))
    failures.push(`${rel(file)}:${lineOf(text, m.index)} strokeWidth 1.75 — use the default lucide stroke`);
}

if (failures.length) {
  console.error('Design token check failed:');
  for (const failure of failures) console.error(`  ${failure}`);
  process.exit(1);
}
console.log('Design tokens are centralized: no off-scale literals');
