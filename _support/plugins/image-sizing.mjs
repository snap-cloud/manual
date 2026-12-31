// image-sizing.mjs
// Give every image a default display width that renders the text inside
// Snap! blocks at a consistent size: ~12px on the web, ~10px in the PDFs.
//
// The images in this manual were captured at many different zoom levels,
// so neither "natural pixel size" nor "N% of the page" produces
// consistent block text. `_support/scripts/measure-images.py` measures
// the zoom of each image (label font size / 10px) and records it, with
// the image's pixel dimensions, in `_support/image-sizes.json`. Here we
// turn that into a width:
//
//     width = natural width x (TARGET_TEXT_PX / 10) / zoom        [CSS px]
//
// The PDFs use the same formula with PRINT_TEXT_PX, the size the
// original printed manual used (10px = 7.5pt).
//
// Precedence for a given image, most specific first:
//
//   1. `width="..."` on the `{img}` / `{inline}` role   (in, px, pt, cm, mm, %)
//   2. a legacy sizing class (`image-2x`, `image-4x`, ...) -- left alone
//   3. zoom pinned in `_support/image-zoom-overrides.yml`
//   4. zoom measured in `_support/image-sizes.json`
//   5. inline images: sized by line height in CSS / LaTeX (icons, buttons)
//      block images:  natural pixel size
//
// `scale="0.8"` on a role multiplies whatever 3-5 came up with (not an
// authored width, which is literal), for the
// "a bit smaller, please" case. Many images carry a scale taken from
// the original manual, where they were deliberately set larger or
// smaller than the surrounding scripts.
//
// Widths are written back to the node as `Npx`. The book theme applies
// that as an inline style; `latex-shims.mjs` converts it to a fraction of
// the PDF text width (96 CSS px = 1in), multiplied by `node.printScale`
// (PRINT_TEXT_PX / TARGET_TEXT_PX) for widths computed from a zoom.
// Authored widths are the same physical size in both outputs.
//
// See docs/images.md for the authoring-side view of all this.

import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { load as loadYaml } from 'js-yaml';

// Keep in sync with _support/scripts/measure-images.py.
export const TARGET_TEXT_PX = 12; // what block labels should render at on the web
export const PRINT_TEXT_PX = 10;  // ...and in the PDFs
export const LABEL_FONT_PX = 10;  // Snap!'s label font size at 100% zoom
export const CSS_PX_PER_INCH = 96;

const MANIFEST_FILE = '_support/image-sizes.json';
const OVERRIDES_FILE = '_support/image-zoom-overrides.yml';
const RASTER_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif'];

const INLINE_CLASSES = ['image-inline', 'image-inline-tall'];
const LEGACY_SIZE_CLASSES = ['image-1-5x', 'image-2x', 'image-3x', 'image-4x'];
export const SIZED_CLASS = 'image-sized';
// Inline images with one line of label text get `image-drop-N`: the
// image hangs N half-pixels below the baseline of the sentence, which
// puts the label on that baseline (rules in snap-manual.scss).
export const DROP_CLASS = 'image-drop';
export const MAX_DROP = 80;

const UNIT_TO_PX = {
  px: 1,
  in: CSS_PX_PER_INCH,
  pt: CSS_PX_PER_INCH / 72,
  cm: CSS_PX_PER_INCH / 2.54,
  mm: CSS_PX_PER_INCH / 25.4,
};

function classList(node) {
  return String(node?.class ?? '').split(/\s+/).filter(Boolean);
}

export function isInlineImage(node) {
  const classes = classList(node);
  return INLINE_CLASSES.some((name) => classes.includes(name));
}

// Convert an authored width to CSS px. Returns null for percentages and
// anything else we should pass through untouched.
export function widthToPx(width) {
  if (typeof width === 'number') return Number.isFinite(width) && width > 1 ? width : null;
  if (typeof width !== 'string') return null;
  const match = width.trim().match(/^([\d.]+)\s*(px|in|pt|cm|mm)?$/i);
  if (!match) return null;
  const value = parseFloat(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value * UNIT_TO_PX[(match[2] ?? 'px').toLowerCase()];
}

// --- Project data -------------------------------------------------------

function findProjectRoot(start) {
  let dir = path.resolve(start);
  for (;;) {
    if (existsSync(path.join(dir, MANIFEST_FILE))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function globToRegExp(glob) {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped.replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*')}$`);
}

function loadOverrides(root) {
  const file = path.join(root, OVERRIDES_FILE);
  const exact = new Map();
  const globs = [];
  if (!existsSync(file)) return { exact, globs };
  const data = loadYaml(readFileSync(file, 'utf8')) ?? {};
  for (const [key, raw] of Object.entries(data)) {
    // `none` (or 0) means "this image has no meaningful zoom; don't
    // auto-size it", which is different from having no override at all.
    const zoom = typeof raw === 'number' && raw > 0 ? raw : null;
    if (key.includes('*')) globs.push([globToRegExp(key), zoom]);
    else exact.set(key, zoom);
  }
  return { exact, globs };
}

const projects = new Map();

function mtime(file) {
  return existsSync(file) ? statSync(file).mtimeMs : 0;
}

// Cached per project, but re-read when either file changes so edits to
// the overrides show up in a running `myst start` session.
function loadProject(root) {
  const stamp = `${mtime(path.join(root, MANIFEST_FILE))}:${mtime(path.join(root, OVERRIDES_FILE))}`;
  const cached = projects.get(root);
  if (cached?.stamp === stamp) return cached;
  const manifest = JSON.parse(readFileSync(path.join(root, MANIFEST_FILE), 'utf8'));
  const project = { root, stamp, manifest, overrides: loadOverrides(root) };
  projects.set(root, project);
  return project;
}

// Map an image URL as written in a page to its key in the manifest.
function manifestKey(project, url, filePath) {
  if (typeof url !== 'string' || /^[a-z][a-z0-9+.-]*:/i.test(url)) return null;
  const absolute = url.startsWith('/')
    ? path.join(project.root, url)
    : path.resolve(path.dirname(filePath), url);
  const key = path.relative(project.root, absolute).split(path.sep).join('/');
  if (project.manifest[key]) return key;
  // MyST lets authors omit the extension.
  for (const ext of RASTER_EXTENSIONS) {
    if (project.manifest[key + ext]) return key + ext;
  }
  return null;
}

function zoomFor(project, key) {
  const { exact, globs } = project.overrides;
  if (exact.has(key)) return exact.get(key);
  for (const [pattern, zoom] of globs) {
    if (pattern.test(key)) return zoom;
  }
  return project.manifest[key]?.zoom ?? null;
}

// --- The transform ------------------------------------------------------

function walkImages(node, visit) {
  if (!node) return;
  if (node.type === 'image') visit(node);
  if (Array.isArray(node.children)) node.children.forEach((child) => walkImages(child, visit));
}

function setWidth(node, px) {
  node.width = `${Math.max(1, Math.round(px))}px`;
  // A width and a height together would distort the image as soon as
  // the column is narrower than the width.
  node.height = undefined;
  const classes = classList(node);
  if (!classes.includes(SIZED_CLASS)) node.class = [...classes, SIZED_CLASS].join(' ');
}

function sizeImage(project, node, filePath) {
  if (node._snapSized) return; // one pass per node; exports re-run transforms
  node._snapSized = true;

  const scale = Number.parseFloat(node.scale);
  const factor = Number.isFinite(scale) && scale > 0 ? scale : 1;

  if (node.width != null && node.width !== '') {
    // An authored width is literal: `scale` only adjusts computed sizes.
    const px = widthToPx(node.width);
    if (px != null) setWidth(node, px);
    return;
  }
  if (classList(node).some((name) => LEGACY_SIZE_CLASSES.includes(name))) return;

  const key = manifestKey(project, node.urlSource ?? node.url, filePath);
  if (!key) return;
  const { width: naturalWidth, baseline } = project.manifest[key];
  const zoom = zoomFor(project, key);
  if (zoom) {
    setWidth(node, ((naturalWidth * TARGET_TEXT_PX) / (LABEL_FONT_PX * zoom)) * factor);
    node.printScale = PRINT_TEXT_PX / TARGET_TEXT_PX;
    if (baseline != null && isInlineImage(node)) {
      const drop = Math.round((baseline * Number.parseFloat(node.width) * 2) / naturalWidth);
      if (drop >= 0 && drop <= MAX_DROP) node.class = `${node.class} ${DROP_CLASS}-${drop}`;
    }
  } else if (!isInlineImage(node) || factor !== 1) {
    // No measurable block text: block images are shown at their natural
    // size; inline ones stay line-height sized unless a scale asks for
    // something else.
    setWidth(node, naturalWidth * factor);
  }
}

// Exported so latex-shims.mjs can make sure sizing has happened before
// it rewrites widths for LaTeX, whatever order the plugins load in.
export function sizeImages(tree, vfile) {
  const filePath = vfile?.path ? path.resolve(vfile.path) : null;
  if (!filePath) return;
  const root = findProjectRoot(path.dirname(filePath)) ?? findProjectRoot(process.cwd());
  if (!root) return;
  const project = loadProject(root);
  walkImages(tree, (node) => sizeImage(project, node, filePath));
}

const imageSizingTransform = {
  name: 'image-sizing',
  doc: 'Size images so the text inside Snap! blocks renders at a consistent size.',
  stage: 'document',
  plugin: () => (tree, vfile) => sizeImages(tree, vfile),
};

export default {
  name: 'Snap image sizing',
  transforms: [imageSizingTransform],
};
