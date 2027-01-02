#!/usr/bin/env node
// Inject the Plausible analytics snippet into every built HTML page.
//
// The MyST book-theme has an `analytics_plausible` site option, but it
// hardcodes the plausible.io script URL, so it can't point at our
// self-hosted instance (plausible.snapblocks.app). Instead, post-process
// the static build and add the snippet to each page's <head>.
//
// Usage: node _support/scripts/inject-analytics.mjs [html-dir]
//   html-dir defaults to _build/html. Safe to run more than once.

import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const SCRIPT_URL = 'https://plausible.snapblocks.app/js/pa-gKArsragoEhkKkt3rgYBp.js';

const SNIPPET =
  '<!-- Privacy-friendly analytics by Plausible -->' +
  `<script async src="${SCRIPT_URL}"></script>` +
  '<script>' +
  'window.plausible=window.plausible||function(){(plausible.q=plausible.q||[]).push(arguments)},' +
  'plausible.init=plausible.init||function(i){plausible.o=i||{}};' +
  'plausible.init()' +
  '</script>';

const root = process.argv[2] ?? '_build/html';

async function* htmlFiles(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* htmlFiles(path);
    else if (entry.name.endsWith('.html')) yield path;
  }
}

let injected = 0;
let skipped = 0;
const missingHead = [];

for await (const file of htmlFiles(root)) {
  const html = await readFile(file, 'utf8');
  if (html.includes(SCRIPT_URL)) {
    skipped++;
    continue;
  }
  const at = html.indexOf('</head>');
  if (at === -1) {
    missingHead.push(file);
    continue;
  }
  await writeFile(file, html.slice(0, at) + SNIPPET + html.slice(at));
  injected++;
}

console.log(
  `Plausible analytics: injected into ${injected} page(s), ${skipped} already had it.`,
);

if (missingHead.length) {
  console.error(`No </head> found in ${missingHead.length} file(s):`);
  for (const file of missingHead) console.error(`  ${file}`);
  process.exit(1);
}
if (injected + skipped === 0) {
  console.error(`No HTML files found under ${root}; did the HTML build run?`);
  process.exit(1);
}
