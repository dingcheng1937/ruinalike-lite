// Build an offline inspection copy. Nothing here is imported by the game.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const folder = dirname(fileURLToPath(import.meta.url));
const three = resolve(dirname(createRequire(import.meta.url).resolve('three')), '..');
const library = file => readFile(resolve(three, file), 'utf8');
const scripts = await Promise.all([
  library('build/three.min.js'), library('examples/js/loaders/GLTFLoader.js'),
  library('examples/js/controls/OrbitControls.js'),
]);
const glb = await readFile(resolve(folder, 'paper-scavenger.glb'));
const template = await readFile(resolve(folder, 'preview/inspector.html'), 'utf8');
const license = await library('LICENSE');
const document = template
  .replace('<!--THREE-->', () => '<script>/*\n' + license + '\n*/\n' +
    scripts.join('\n').replace(/<\/script/gi, '<\\/script') + '\n</script>')
  .replace('<!--MODEL-->', () => glb.toString('base64'));
const output = resolve(folder, '../../../../artifacts/paper-scavenger.html');
await mkdir(dirname(output), { recursive: true });
await writeFile(output, document);
console.log(output);
