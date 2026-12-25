#!/usr/bin/env node
// snap-pics.mjs
// Render Snap! script pics in headless Chrome, the same way "script pic..."
// does in the editor: retina (2x) canvas, blocks zoomed to 1.5x, and the
// script's XML embedded in the PNG so it can be dragged back into Snap!.
//
//   node _support/scripts/snap-pics.mjs --blocks              # blocks/images/block_*.png
//   node _support/scripts/snap-pics.mjs --blocks forward turn # ...just these selectors
//   node _support/scripts/snap-pics.mjs --page snap/10-continuations.xml
//   node _support/scripts/snap-pics.mjs --page snap/x.xml --only product-recursive
//
// Options:
//   --fonts DIR     directory with Verdana*.ttf and Arial*.ttf (see docs/snap-pics.md).
//                   REQUIRED in practice on Linux: without them Chrome substitutes
//                   other fonts and the pictures do not match ones made on a Mac.
//   --snap URL      Snap! to use (default https://snap.berkeley.edu/snap/snap.html)
//   --zoom N        block zoom (default 1.5)
//   --dpr N         device pixel ratio (default 2, i.e. "retina")
//   --dry-run       render, report sizes, write nothing
//
// Needs `playwright-core` (or `playwright`) and a Chromium it can launch:
//   npm install --no-save playwright-core && npx playwright-core install chromium
// Set PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core to reuse a copy
// that lives somewhere else.
//
// Page files (--page) are Snap! "scripts only" XML, one per manual page,
// that also load in Snap! itself (drag the file into the editor). Each
// top-level <script> carries two extra attributes Snap! ignores:
//   image="images/10-continuations/product-recursive.png"   where the picture goes
//   alt="..."                                                kept next to the script
// An optional <blocks> element inside <scriptsonly> holds custom block
// definitions the scripts need. See docs/snap-pics.md.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BLOCKS_JSON = path.join(REPO, '_support', 'scripts', 'blocks.json');
const BLOCKS_DIR = path.join(REPO, 'blocks', 'images');
const BLOCKS_PAGE = path.join(REPO, 'snap', 'blocks.xml');
// Reference pictures that were made by hand (custom or library blocks)
// and already carry their own XML: never regenerate these from a selector.
const HAND_MADE = new Set(['doDrawOn', 'reportPoll']);

function parseArgs(argv) {
  const args = { blocks: null, page: null, only: [], fonts: null, zoom: 1.5, dpr: 2, dryRun: false,
    snap: 'https://snap.berkeley.edu/snap/snap.html' };
  let list = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--blocks') { args.blocks = []; list = args.blocks; }
    else if (arg === '--only') { list = args.only; }
    else if (arg === '--page') { args.page = argv[++i]; list = null; }
    else if (arg === '--fonts') { args.fonts = argv[++i]; list = null; }
    else if (arg === '--snap') { args.snap = argv[++i]; list = null; }
    else if (arg === '--zoom') { args.zoom = Number(argv[++i]); list = null; }
    else if (arg === '--dpr') { args.dpr = Number(argv[++i]); list = null; }
    else if (arg === '--dry-run') { args.dryRun = true; list = null; }
    else if (list) list.push(arg);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!args.blocks && !args.page) throw new Error('Give --blocks or --page FILE (see the header of this script).');
  return args;
}

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = [process.env.PLAYWRIGHT_CORE, 'playwright-core', 'playwright'].filter(Boolean);
  for (const name of candidates) {
    try { return require(name); } catch { /* try the next one */ }
  }
  throw new Error('playwright-core not found. npm install --no-save playwright-core, or set PLAYWRIGHT_CORE.');
}

function fontFaces(dir) {
  if (!dir) return [];
  const faces = [];
  for (const file of fs.readdirSync(dir)) {
    const match = file.match(/^(Verdana|Arial)(.*)\.ttf$/i);
    if (!match) continue;
    faces.push({
      family: match[1][0].toUpperCase() + match[1].slice(1).toLowerCase(),
      weight: /bold/i.test(match[2]) ? 'bold' : 'normal',
      style: /italic/i.test(match[2]) ? 'italic' : 'normal',
      data: fs.readFileSync(path.join(dir, file)).toString('base64'),
    });
  }
  return faces;
}

// Split a page file into jobs without a full XML parser: top-level
// <script ...> elements inside <scriptsonly>, plus <blocks>.
function pageJobs(file, only) {
  const text = fs.readFileSync(file, 'utf8');
  const blocks = (text.match(/<blocks[\s>][\s\S]*?<\/blocks>/) || [''])[0];
  const body = text.replace(blocks, '');
  const jobs = [];
  const open = /<script\b([^>]*)>/g;
  let match;
  while ((match = open.exec(body))) {
    // find the matching </script>, allowing nested <script> elements
    let depth = 1;
    const tag = /<script\b[^>]*>|<\/script>/g;
    tag.lastIndex = open.lastIndex;
    let inner;
    while (depth && (inner = tag.exec(body))) depth += inner[0] === '</script>' ? -1 : 1;
    if (depth) throw new Error(`${file}: unbalanced <script> near offset ${match.index}`);
    const xml = body.slice(match.index, tag.lastIndex);
    open.lastIndex = tag.lastIndex;
    const attr = (name) => (match[1].match(new RegExp(`\\b${name}="([^"]*)"`)) || [])[1];
    const image = attr('image');
    if (!image) continue;
    const name = path.basename(image).replace(/\.png$/, '');
    if (only.length && !only.includes(name)) continue;
    jobs.push({ name, out: path.join(REPO, image), xml, blocks });
  }
  return jobs;
}

function blockJobs(selectors) {
  // Every selector in blocks.json, plus any block_<selector>.png that
  // exists without an entry there (rings, extension blocks, ...).
  const labels = new Map(JSON.parse(fs.readFileSync(BLOCKS_JSON, 'utf8')).map((block) => [block.selector, block.label]));
  const onDisk = fs.readdirSync(BLOCKS_DIR).map((file) => (file.match(/^block_(.+)\.png$/) || [])[1]).filter(Boolean);
  const all = [...new Set([...labels.keys(), ...onDisk])].filter((selector) => !HAND_MADE.has(selector)).sort();
  const protectedOnes = selectors.filter((selector) => HAND_MADE.has(selector));
  if (protectedOnes.length) {
    throw new Error(`Refusing to regenerate hand-made pictures: ${protectedOnes.join(', ')} (see HAND_MADE).`);
  }
  const wanted = selectors.length ? selectors : all;
  return wanted.map((selector) => ({
    name: selector, selector, out: path.join(BLOCKS_DIR, `block_${selector}.png`),
    alt: `${(labels.get(selector) || selector).replace(/\$(\w+)/g, '$1')} block`,
  }));
}

// Record the capture zoom (device pixel ratio x block zoom) in a tEXt
// chunk, `SnapZoom`, placed before IEND. measure-images.py trusts it
// over its own estimate from the glyph heights, so pictures made here
// are sized exactly.
function withZoomChunk(png, zoom) {
  const body = Buffer.concat([Buffer.from('tEXt'), Buffer.from(`SnapZoom\0${zoom}`, 'latin1')]);
  const chunk = Buffer.alloc(body.length + 8);
  chunk.writeUInt32BE(body.length - 4, 0);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(zlib.crc32(body) >>> 0, body.length + 4);
  return Buffer.concat([png.subarray(0, png.length - 12), chunk, png.subarray(png.length - 12)]);
}

// Runs inside the Snap! page.
function renderInPage(job) {
  /* global world, SyntaxElementMorph, embedMetadataPNG, StageMorph */
  const ide = world.children[0];
  const sprite = ide.currentSprite;
  let block;
  if (job.selector) {
    block = sprite.blockForSelector(job.selector, true)
      || StageMorph.prototype.blockForSelector.call(ide.stage, job.selector, true);
    if (!block) return { error: `no block for selector ${job.selector}` };
  } else {
    if (job.blocks && window.__snapPicsBlocks !== job.blocks) {
      // Snap!'s own "import blocks" path, without the dialog.
      ide.rawOpenBlocksString(job.blocks, null, true);
      window.__snapPicsBlocks = job.blocks;
    }
    block = ide.deserializeScriptString(job.xml);
    if (!block) return { error: 'script XML did not produce a block' };
  }
  // Blocks built outside a scripting area never get their zebra
  // colouring (same-colour blocks nested in each other alternate
  // light/dark); Snap! applies it when a script is dropped or loaded.
  block.fixBlockColor(null, true);
  block.fixLayout?.();
  const pic = block.scriptPic();
  // Unattached blocks need to be told which sprite they belong to.
  const xml = block.toXMLString(sprite);
  if (typeof xml !== 'string' || xml.indexOf('<') !== 0) return { error: 'could not serialize the script' };
  const url = embedMetadataPNG(pic, xml);
  return { png: url.slice(url.indexOf(',') + 1), xml };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const jobs = args.page ? pageJobs(path.resolve(args.page), args.only) : blockJobs(args.blocks);
  if (!jobs.length) throw new Error('Nothing to render.');
  const faces = fontFaces(args.fonts);
  if (!faces.some((face) => face.family === 'Verdana' && face.weight === 'bold')) {
    console.warn('WARNING: no Verdana Bold given (--fonts DIR). Block labels will use a substitute font\n'
      + '         and will not match pictures exported on macOS. See docs/snap-pics.md.');
  }

  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  const context = await browser.newContext({ deviceScaleFactor: args.dpr, viewport: { width: 1600, height: 1000 } });
  const page = await context.newPage();
  await page.goto(args.snap, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => typeof world !== 'undefined' && world.children[0]?.currentSprite, null, { timeout: 120000 });

  await page.evaluate(async ({ faces, zoom }) => {
    for (const face of faces) {
      const font = new FontFace(face.family, `url(data:font/ttf;base64,${face.data})`, { weight: face.weight, style: face.style });
      document.fonts.add(await font.load());
    }
    if (faces.some((face) => face.family === 'Arial')) {
      // Input slots use the generic `sans-serif`, which is Helvetica on a
      // Mac. Arial has the same metrics; ask for it by name.
      /* global StringMorph, TextMorph */
      for (const proto of [StringMorph.prototype, TextMorph.prototype]) {
        const original = proto.font;
        proto.font = function font() { return original.call(this).replace(/(^|[ ,])sans-serif$/, '$1Arial, sans-serif'); };
      }
    }
    const ide = world.children[0];
    ide.setBlocksScale(zoom, true);
  }, { faces, zoom: args.zoom });
  // Some default inputs are random (colour slots). Reseed before every
  // picture so re-running the script reproduces the same files.
  const reseed = () => page.evaluate(() => {
    let state = 20260101;
    Math.random = () => { state = (state * 1664525 + 1013904223) % 4294967296; return state / 4294967296; };
  });
  await page.waitForTimeout(500);

  let failed = 0;
  let y = 20;
  const pageScripts = [];
  for (const job of jobs) {
    await reseed();
    const result = await page.evaluate(renderInPage, job);
    if (result.error) { failed += 1; console.error(`FAILED ${job.name}: ${result.error}`); continue; }
    const data = withZoomChunk(Buffer.from(result.png, 'base64'), args.dpr * args.zoom);
    const width = data.readUInt32BE(16);
    const height = data.readUInt32BE(20);
    if (!args.dryRun) {
      fs.mkdirSync(path.dirname(job.out), { recursive: true });
      fs.writeFileSync(job.out, data);
    }
    console.log(`${path.relative(REPO, job.out)}\t${width}x${height}`);
    if (args.blocks) {
      // Collect every block into one page file, stacked down the
      // scripting area, so the whole set can be opened in Snap!.
      const inner = result.xml.replace(/^<script\b[^>]*>\s*<script>/, '').replace(/<\/script>\s*<\/script>$/, '');
      const escape = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      pageScripts.push(`<script x="20" y="${y}" image="${path.relative(REPO, job.out)}" alt="${escape(job.alt)}">${inner}</script>`);
      y += Math.round(height / (args.dpr * args.zoom)) + 12;
    }
  }
  if (args.blocks && !args.blocks.length && !args.dryRun && !failed) {
    const version = await page.evaluate(() => [world.children[0].serializer.app, world.children[0].serializer.version]);
    fs.mkdirSync(path.dirname(BLOCKS_PAGE), { recursive: true });
    fs.writeFileSync(BLOCKS_PAGE, `<scriptsonly app="${version[0]}" version="${version[1]}">\n${pageScripts.join('\n')}\n</scriptsonly>\n`);
    console.log(path.relative(REPO, BLOCKS_PAGE));
  }
  // The page file must also open in Snap! itself: import it the way a
  // drag-and-drop does and count what arrives.
  const pageFile = args.page ? path.resolve(args.page) : (pageScripts.length && !args.blocks.length && !args.dryRun ? BLOCKS_PAGE : null);
  if (pageFile && !failed) {
    const text = fs.readFileSync(pageFile, 'utf8');
    const expected = pageJobs(pageFile, []).length;
    const imported = await page.evaluate((xml) => {
      /* global BlockMorph */
      const ide = world.children[0];
      const scripts = ide.currentSprite.scripts;
      const count = () => scripts.children.filter((morph) => morph instanceof BlockMorph).length;
      const before = count();
      ide.rawOpenScriptsOnlyString(xml);
      return count() - before;
    }, text);
    if (imported < expected) {
      failed += 1;
      console.error(`FAILED import check: Snap! loaded ${imported} of ${expected} scripts from ${path.relative(REPO, pageFile)}`);
    } else {
      console.log(`Snap! imports all ${imported} scripts from ${path.relative(REPO, pageFile)}`);
    }
  }
  await browser.close();
  if (failed) process.exitCode = 1;
}

main().catch((error) => { console.error(error.message || error); process.exit(1); });
