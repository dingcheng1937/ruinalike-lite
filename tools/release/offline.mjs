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
const images = fs.readdirSync(path.join(web,'img'), {recursive:true, withFileTypes:true});
for (const entry of images) {
  if (!entry.isFile()) continue;
  const file = path.join(entry.parentPath, entry.name);
  const rel = path.relative(web, file).replaceAll('\\','/');
  const type = mime[path.extname(file).slice(1)];
  assert.ok(type && js.includes(rel), 'Cannot inline ' + rel);
  js = js.replaceAll(rel, 'data:' + type + ';base64,' + fs.readFileSync(file).toString('base64'));
}
assert.ok(!css.includes('url(') && !js.includes('import('), 'Unexpected external dependency');
const result = html.replace(script[0], () => '<script type="module">' + js.replace(/<\/script/gi, '<\\/script') + '</script>')
  .replace(style[0], () => '<style>' + css + '</style>');
fs.writeFileSync(path.join(base,'offline.html'), result);
console.log('PASS portable HTML', Buffer.byteLength(result));
