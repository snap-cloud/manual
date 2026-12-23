import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const htmlDir = process.argv[2] || '/workspace/manual/_build/html';
const marker = '__SUPERCONDUCTOR_IFRAME_STORAGE_SHIM__';

// Superconductor iframe previews can run with browser storage blocked.
// Install a safe in-memory fallback before MyST's generated scripts run.
const shim = `<script id="${marker}">(()=>{function s(){const m=new Map;return{get length(){return m.size},clear(){m.clear()},getItem(k){k=String(k);return m.has(k)?m.get(k):null},key(i){return Array.from(m.keys())[i]??null},removeItem(k){m.delete(String(k))},setItem(k,v){m.set(String(k),String(v))}}}function p(n){try{const x="__sc_storage_test__";window[n].setItem(x,x);window[n].removeItem(x)}catch(e){try{Object.defineProperty(window,n,{value:s(),configurable:true})}catch(_){}}}p("localStorage");p("sessionStorage");})();</script>`;

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      yield* walk(fullPath);
    } else if (entry.endsWith('.html')) {
      yield fullPath;
    }
  }
}

let patched = 0;
for (const file of walk(htmlDir)) {
  let html = readFileSync(file, 'utf8');
  if (html.includes(marker)) continue;

  if (html.includes('<script>')) {
    html = html.replace('<script>', `${shim}<script>`);
  } else if (html.includes('</head>')) {
    html = html.replace('</head>', `${shim}</head>`);
  } else {
    html = `${shim}${html}`;
  }

  writeFileSync(file, html);
  patched += 1;
}

console.log(`Applied Superconductor iframe storage shim to ${patched} HTML files in ${htmlDir}`);
