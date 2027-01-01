// Offline only. Use the same GLB, skinned triangle groups and local Three version as S13.
// No network, generator model, service key or game server is needed.
import { chromium } from 'playwright';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const start = performance.now();
const here = dirname(fileURLToPath(import.meta.url));
const repository = resolve(here, '../../../..');
const scene = resolve(repository, 'apps/spectrum-breach/sector04');
const output = resolve(scene, 'paper2d/atlas');
const artifacts = resolve(repository, 'artifacts/s14');
const library = resolve(dirname(createRequire(import.meta.url).resolve('three')), '..');
const glb = await readFile(resolve(here, 'paper-scavenger.glb'));
if (!glb.equals(await readFile(resolve(scene, 'duel3d/night/paper-scavenger.glb')))) {
  throw Error('S12 and S13 GLBs differ');
}
const sha256 = createHash('sha256').update(glb).digest('hex');
const skin = stripTypeScriptTypes(await readFile(resolve(scene, 'duel3d/night/paper-skin.ts'), 'utf8'));
await mkdir(output, { recursive: true });
await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  const session = await browser.newBrowserCDPSession();
  const cpu = async () =>
    (await session.send('SystemInfo.getProcessInfo')).processInfo.reduce((n, p) => n + p.cpuTime, 0);
  const initial = await cpu();
  page.on('console', (m) => {
    if (m.type() === 'log' || m.type() === 'error') console.log(m.text());
  });
  page.on('pageerror', (e) => console.error(e.message));
  await page.addScriptTag({ path: resolve(library, 'build/three.min.js') });
  await page.addScriptTag({ path: resolve(library, 'examples/js/loaders/GLTFLoader.js') });
  await page.addScriptTag({
    content: skin
      .replace("import * as T from 'three';", 'const T = THREE;')
      .replace('export function bindPaperSkin', 'function bindPaperSkin'),
  });
  const summary = await page.evaluate(bake, { glb64: glb.toString('base64'), sha256 });
  let bytes = 0;
  for (const name of [...summary.files, 'preview.png']) {
    const data = await page.evaluate((key) => window.atlas[key], name);
    const buffer = Buffer.from(data.split(',')[1], 'base64');
    await writeFile(resolve(name === 'preview.png' ? artifacts : output, name), buffer);
    if (name !== 'preview.png') bytes += buffer.length;
  }
  const json = JSON.stringify(summary.manifest) + '\n';
  await writeFile(resolve(output, 'poses.json'), json);
  bytes += Buffer.byteLength(json);
  const report = {
    sha256,
    finished: new Date().toISOString(),
    frames: summary.count,
    pages: summary.manifest.pages,
    layers: summary.layers,
    bytes,
    seconds: (performance.now() - start) / 1000,
    browserCpuSeconds: (await cpu()) - initial,
    nodeCpuSeconds: (process.cpuUsage().user + process.cpuUsage().system) / 1e6,
  };
  console.log(report);
  await writeFile(resolve(artifacts, 'bake.json'), JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}

async function bake({ glb64, sha256 }) {
  const T = window.THREE;
  const { scene: root, animations } = await new Promise((done, fail) =>
    new T.GLTFLoader().parse(Uint8Array.from(atob(glb64), (c) => c.charCodeAt(0)).buffer, '', done, fail),
  );
  const update = window.bindPaperSkin(root);
  const node = (name) => {
    const part = root.getObjectByName(name);
    if (!part) throw Error('Missing bone ' + name);
    return part;
  };
  const ppm = 240,
    W = 960,
    H = 864,
    pivotX = W / 2,
    pivotY = 728;
  const world = new T.Scene();
  world.add(root, new T.HemisphereLight(0xd9edff, 0x765055, 0.47));
  const light = (color, power, x, y, z) => {
    const key = new T.DirectionalLight(color, power);
    key.position.set(x, y, z);
    world.add(key);
  };
  light(0xffebcd, 1.32, -0.47, 1, 0.76);
  light(0xffefe3, 0.48, 0.15, 0.21, 1);
  light(0x25d7ff, 2.5, -1, 0.2, -0.75);
  light(0xff4f16, 2.16, 1, 0.12, -0.78);
  const camera = new T.OrthographicCamera(-pivotX / ppm, pivotX / ppm, pivotY / ppm, (pivotY - H) / ppm, 0.1, 20);
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H);
  renderer.outputEncoding = T.sRGBEncoding;
  renderer.setClearColor(0, 0);
  const ids = new T.WebGLRenderTarget(W, H, { minFilter: T.NearestFilter, magFilter: T.NearestFilter });
  const pixels = new Uint8Array(W * H * 4);
  const meshList = [],
    tags = { body: 1, legs: 2, head: 3, hand: 4, right: 5, left: 6 };
  const label = (key) =>
    new T.MeshBasicMaterial({
      color: new T.Color((tags[key] * 32) / 255, 0, 0),
      side: T.DoubleSide,
      skinning: true,
    });
  const depth = new T.MeshBasicMaterial({ side: T.DoubleSide, skinning: true, colorWrite: false });
  root.traverse((mesh) => {
    if (!mesh.isSkinnedMesh) return;
    const { zone, eye, faceZone } = mesh.userData;
    const layer = eye
      ? 'white'
      : mesh.name.startsWith('Eye_rim')
        ? mesh.name.endsWith('R')
          ? 'right'
          : 'left'
        : mesh.name.startsWith('Torn_chin')
          ? 'tear'
          : 'base';
    let mask = zone === 'weapon' ? undefined : label(eye ?? zone);
    if (faceZone) {
      const g = mesh.geometry,
        ix = g.index;
      const at = (i) => (ix ? ix.getX(i) : i);
      g.clearGroups();
      mask = [label('hand'), label('body')];
      for (let j = 0; j < (ix?.count ?? g.attributes.position.count); j += 3) {
        const hand = faceZone({ a: at(j), b: at(j + 1), c: at(j + 2) }) === 'hand';
        g.addGroup(j, 3, hand ? 0 : 1);
      }
    }
    mesh.frustumCulled = false;
    meshList.push({ mesh, paint: mesh.material, layer, mask });
  });
  const canvas = (width, height) => {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c.getContext('2d', { willReadFrequently: true });
  };
  const read = canvas(W, H);
  const frames = [],
    clips = {};
  function crop(layer, mask) {
    for (const m of meshList) {
      const base = m.layer === 'base';
      m.mesh.visible = base || m.layer === layer;
      m.mesh.renderOrder = base ? 0 : 1;
      m.mesh.material = m.layer === layer ? m.paint : depth;
    }
    renderer.render(world, camera);
    read.clearRect(0, 0, W, H);
    read.drawImage(renderer.domElement, 0, 0);
    const p = read.getImageData(0, 0, W, H).data;
    let x = W,
      y = H,
      r = 0,
      b = 0;
    for (let i = 3; i < p.length; i += 4)
      if (p[i] > 5) {
        const px = (i >> 2) % W,
          py = Math.floor((i >> 2) / W);
        if (px < x) x = px;
        if (px > r) r = px;
        if (py < y) y = py;
        if (py > b) b = py;
      }
    if (x > r) return;
    if (x < 2 || y < 2 || r > W - 3 || b > H - 3) throw Error('Cropped ' + [layer, x, y, r, b]);
    x -= 2;
    y -= 2;
    const w = r - x + 3,
      h = b - y + 3;
    const color = read.getImageData(x, y, w, h);
    const rect = { x: x - pivotX, y: y - pivotY, w, h, u: 0, v: 0, page: 0 };
    const tile = { rect, color };
    if (mask) {
      const ids = new Uint8Array(w * h);
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          const code = mask[((H - y - j - 1) * W + x + i) * 4];
          ids[j * w + i] = code / 32;
        }
      tile.mask = ids;
    }
    frames.push(tile);
    return rect;
  }
  const anchor = (name, x = 0, y = 0, z = 0) => {
    const v = node(name)
      .localToWorld(new T.Vector3(x, y, z))
      .project(camera);
    return [Math.round(((1 + v.x) * W) / 2 - pivotX), Math.round(((1 - v.y) * H) / 2 - pivotY)];
  };
  const mixer = new T.AnimationMixer(root);
  // Keep every original motion, with the densest samples at contact and split.
  const intervals = [0, 10, 14, 16, 17, 21, 8, 2, 2, 2, 2, 15, 22, 22, 28, 10];
  let count = 0;
  for (const clip of animations) {
    const id = Number(clip.name.slice(0, 2)),
      steps = intervals[id];
    const action = mixer.clipAction(clip);
    action.setLoop(T.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    action.paused = true;
    const samples = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      action.time = t * clip.duration;
      mixer.update(0);
      // Eyelids, fibre ridges and jaw damage are independent depth-tested overlays.
      for (const side of ['R', 'L'])
        for (const stem of ['Ivory', 'Fracture', 'Splinter']) node(stem + side).scale.setScalar(1);
      update();
      const lean = id === 11 ? 0.08 + 0.23 * t : id >= 12 ? 0.31 : 0.08;
      camera.position.set(0, Math.sin(lean) * 7, Math.cos(lean) * 7);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      for (const m of meshList) {
        m.mesh.visible = !!m.mask && (m.layer === 'base' || m.layer === 'white');
        m.mesh.renderOrder = 0;
        if (m.mask) m.mesh.material = m.mask;
      }
      renderer.setRenderTarget(ids);
      renderer.render(world, camera);
      renderer.readRenderTargetPixels(ids, 0, 0, W, H, pixels);
      renderer.setRenderTarget(null);
      const base = crop('base', pixels);
      if (!base) throw Error('Empty cel ' + clip.name);
      const point = (name, key, ...offset) => {
        const [px, py] = anchor(name, ...offset);
        let best = Infinity,
          result;
        const tag = tags[key] * 32;
        const matches = (x, y) => pixels[((H - pivotY - y - 1) * W + pivotX + x) * 4] === tag;
        // A joint can project onto a seam. Prefer a few pixels of surface around
        // the sight, without ever growing the hit zone or giving a hidden eye a target.
        const radius = key === 'hand' ? 5 : key === 'right' || key === 'left' ? 1 : 3;
        for (let y = base.y; y < base.y + base.h; y++)
          for (let x = base.x; x < base.x + base.w; x++) {
            let penalty = (x - px) ** 2 + (y - py) ** 2;
            if (penalty >= best || !matches(x, y)) continue;
            for (let d = 1; d <= radius; d++) {
              if (matches(x + d, y) && matches(x - d, y) && matches(x, y + d) && matches(x, y - d)) continue;
              penalty += (radius + 1 - d) ** 2 * 12;
              break;
            }
            if (penalty < best) {
              best = penalty;
              result = [x + 0.5, y + 0.5];
            }
          }
        return result;
      };
      samples.push({
        base,
        white: crop('white'),
        tear: crop('tear'),
        right: crop('right'),
        left: crop('left'),
        anchors: {
          right: point('IvoryR', 'right'),
          left: point('IvoryL', 'left'),
          head: point('ShellR', 'head', 0, 0.025, 0.013),
          other: point('ShellL', 'head', 0, 0.025, 0.013),
          body: point('Thorax', 'body', 0, 0.04),
          hand: point('HandR', 'hand', 0, 0.059),
          arm: point('ForearmR', 'hand', 0, 0.16),
          legs: point('ShinR', 'legs'),
          knee: point('ShinL', 'legs'),
          thigh: point('ThighR', 'legs', 0, 0.25),
          thighL: point('ThighL', 'legs', 0, 0.25),
          hip: point('ThighR', 'legs', 0, 0.14),
          hipL: point('ThighL', 'legs', 0, 0.14),
          edge: anchor('Fireaxe', 0, 0.76, -0.156),
          palm: anchor('HandL', 0, 0.06),
          gap: anchor('Head', 0, 0.13),
        },
      });
      count++;
    }
    clips[id] = { name: clip.name, duration: Math.round(clip.duration * 1000), samples };
    action.stop();
    console.log(clip.name + '  ' + samples.length + ' frames');
  }
  renderer.dispose();
  const files = [],
    pages = [],
    max = 4096;
  window.atlas = {};
  const output = (key, ctx, type = 'png') => {
    window.atlas[key] = ctx.canvas.toDataURL('image/' + type, 0.86);
    if (!window.atlas[key].startsWith('data:image/' + type)) throw Error('Codec ' + key);
  };
  const preview = canvas(5 * 336, 3 * 416);
  const sheet = canvas(max, max);
  let u = 2,
    v = 2,
    row = 0,
    page = 0;
  function flush() {
    const w = max,
      h = v + row + 2;
    const art = canvas(w, h);
    art.drawImage(sheet.canvas, 0, 0);
    const color = 'paper-' + page + '.webp';
    output(color, art, 'webp');
    files.push(color);
    pages.push({ color, w, h });
    sheet.clearRect(0, 0, max, max);
    u = 2;
    v = 2;
    row = 0;
    page++;
  }
  const planes = [];
  let offset = 0;
  frames.sort((a, b) => b.rect.h - a.rect.h);
  for (const tile of frames) {
    const { rect, color, mask } = tile;
    if (u + rect.w + 2 > max) {
      u = 2;
      v += row + 4;
      row = 0;
    }
    if (v + rect.h + 2 > max) flush();
    Object.assign(rect, { u, v, page });
    sheet.putImageData(color, u, v);
    if (mask) {
      rect.offset = offset;
      planes.push(mask);
      offset += mask.length;
    }
    u += rect.w + 4;
    row = Math.max(row, rect.h);
  }
  flush();
  for (const [id, clip] of Object.entries(clips)) {
    const x = ((id - 1) % 5) * 336,
      y = Math.floor((id - 1) / 5) * 416;
    preview.fillStyle = '#15252b';
    preview.fillRect(x, y, 334, 414);
    preview.fillStyle = '#dfbc78';
    preview.font = 'bold 17px monospace';
    preview.fillText(clip.name, x + 15, y + 26);
    const sample =
      clip.samples[Math.round((clip.samples.length - 1) * ([7, 8, 9, 10, 11].includes(+id) ? 1 : 0.52))];
    const ratio = Math.min(0.81, 302 / sample.base.w, 350 / sample.base.h);
    const ox = x + 168 - ratio * (sample.base.x + sample.base.w / 2),
      oy = y + 394 - ratio * (sample.base.y + sample.base.h);
    for (const part of [
      sample.base,
      id < 8 ? sample.white : id == 9 ? sample.left : sample.right,
      id == 7 || id == 10 ? sample.tear : undefined,
    ]) {
      if (!part) continue;
      const tile = frames.find((t) => t.rect === part);
      const src = canvas(part.w, part.h);
      src.putImageData(tile.color, 0, 0);
      preview.drawImage(src.canvas, ox + part.x * ratio, oy + part.y * ratio, part.w * ratio, part.h * ratio);
    }
  }
  output('preview.png', preview);
  // Single byte per pixel before compression. No RGBA mask texture or
  // canvas readback is needed when drawing and picking in the game.
  const packed = await new Response(
    new Blob(planes).stream().pipeThrough(new CompressionStream('deflate')),
  ).blob();
  window.atlas['zones.bin'] = await new Promise((done) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result);
    reader.readAsDataURL(packed);
  });
  files.push('zones.bin');
  return { manifest: { sha256, ppm, pages, clips, maskBytes: offset }, files, count, layers: frames.length };
}
