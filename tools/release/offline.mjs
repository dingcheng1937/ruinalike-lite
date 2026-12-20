// Produce an additional portable HTML edition from an audited single-chunk web release.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const base = path.resolve(process.argv[2]);
const web = path.join(base, 'web');
const read = rel => fs.readFileSync(path.join(web, rel), 'utf8');
const html = read('index.html');
const script = html.match(/<script type="module" crossorigin src="\.\/(assets\/[^"]+)"><\/script>/);
const style = html.match(/<link rel="stylesheet" crossorigin href="\.\/(assets\/[^"]+)">/);
assert.ok(script && style, 'Expected one script and one stylesheet');
let js = read(script[1]);
const css = read(style[1]);
const mime = { jpg:'image/jpeg', png:'image/png', webp:'image/webp', svg:'image/svg+xml' };
// Inline game art under img/ and module-owned sprites under assets/.
const media = fs.readdirSync(web, {recursive:true, withFileTypes:true}).filter(entry =>
  entry.isFile() && mime[path.extname(entry.name).slice(1).toLowerCase()]
);
for (const entry of media) {
  const file = path.join(entry.parentPath, entry.name);
  const rel = path.relative(web, file).replaceAll('\\','/');
  const baseName = path.basename(file);
  const type = mime[path.extname(file).slice(1).toLowerCase()];
  const dataUri = 'data:' + type + ';base64,' + fs.readFileSync(file).toString('base64');
  if (js.includes(rel)) {
    js = js.replaceAll(rel, dataUri);
  } else if (js.includes(baseName)) {
    // Vite relative-base builds resolve emitted assets via new URL(name, import.meta.url).
    js = js.replaceAll(baseName, dataUri);
  } else {
    assert.ok(type, 'Cannot inline ' + rel);
  }
}
assert.ok(!css.includes('url(') && !js.includes('import('), 'Unexpected external dependency');
const result = html.replace(script[0], () => '<script type="module">' + js.replace(/<\/script/gi, '<\\/script') + '</script>')
  .replace(style[0], () => '<style>' + css + '</style>');
fs.writeFileSync(path.join(base,'offline.html'), result);
if (process.argv.includes('--mixed')) {
  fs.writeFileSync(path.join(base,'practice.html'), result.replace('</head>', '<meta name="mixed-practice"></head>'));
}
if (process.argv.includes('--track')) {
  assert.ok(result.includes('</head>'));
  fs.writeFileSync(path.join(base,'track.html'), result.replace('</head>', '<meta name="track-practice"></head>'));
}
if (process.argv.includes('--duel')) {
  assert.ok(result.includes('</head>'));
  fs.writeFileSync(path.join(base,'duel.html'), result.replace('</head>', `<meta name="duel-practice" content='${fs.readFileSync(new URL('../combat-lab/duel.json',import.meta.url),'utf8').replaceAll("'", '&#39;')}'></head>`));
}
console.log('PASS portable HTML', Buffer.byteLength(result));
