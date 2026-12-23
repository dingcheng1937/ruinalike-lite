<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { GunRange, guns, targetLabels } from './gun-range';
import { createScene } from './gun-range-scene';

const canvas = ref<HTMLCanvasElement>();
const game = new GunRange();
const scene = createScene(game);
const names = ['G19 手枪', 'Vector 冲锋枪', 'M870 霰弹枪', 'M24 狙击枪'];
const profiles = ['半自动', '全自动', '泵动式', '栓动式'];
const shapes = [
  'M20 5H59V13H46L43 20H34L32 29H21L26 14H20ZM34 14L33 18H41L43 14Z',
  'M4 9H19V5H51V8H66V12H53L49 22H39L43 29H35L30 18H24L22 26H16L19 13H8L4 22H1V9ZM28 13V17H34V13Z',
  'M2 16L19 9H32V7H69V10H51V14H32L28 18H23L22 15L3 24ZM24 13V16H28L29 13Z',
  'M1 14L19 10H27V7H21V4H39V2H44V8H39V7H35V10H68V9H73V13H50L45 16H38V21H30V16H25L22 23H17L18 16L1 21ZM29 7V10H33V7Z',
];
const toggles = [
  { key: 'follow', label: '镜头跟随', code: 'X' },
  { key: 'feedback', label: '射击反馈', code: 'V' },
  { key: 'motion', label: '移动靶', code: 'M' },
] as const;
const root = ref<HTMLElement>();
const index = ref(0);
const stats = ref({ ...game.stats });
const impact = ref('');
const switches = ref({ follow: true, feedback: true, motion: true });
let frame = 0,
  previous = 0,
  manual = false;
let observer: ResizeObserver;
let context: CanvasRenderingContext2D;
const host = window as unknown as Record<string, unknown>;

function refresh() {
  index.value = game.index;
  if (stats.value.fired !== game.stats.fired) {
    stats.value = { ...game.stats };
    const shot = game.last;
    const hit = shot?.hits[0];
    const t = game.targets.find((t) => t.id === hit?.id);
    impact.value = !shot
      ? ''
      : t && hit
        ? t.depth +
          ' m · ' +
          targetLabels[t.type] +
          (hit.critical ? ' · 要害' : hit.armor ? ' · 跳弹' : '') +
          (shot.points.length > 1 ? ' · ' + shot.hits.length + '/8' : '')
        : '脱靶';
  }
}
function render() {
  scene.draw(context);
  refresh();
}
function resize() {
  const cv = canvas.value!;
  const { width, height } = cv.getBoundingClientRect();
  const dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = Math.round(width * dpr);
  cv.height = Math.round(height * dpr);
  context = cv.getContext('2d')!;
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  const baseScale = Math.min(width / 1120, height / 570);
  Object.assign(game.viewport, { width, height, baseScale });
  game.pointer = { x: width / 2, y: height / 2 };
  render();
}
function advance(ms: number) {
  // Short simulation steps keep the automatic trigger independent of display FPS.
  const steps = Math.ceil(ms / (1000 / 240));
  for (let i = 0; i < steps; i++) {
    const dt = ms / steps / 1000;
    game.step(dt);
    scene.vfx.step(dt, dt);
  }
  render();
}
function loop(now: number) {
  if (manual) return;
  advance(Math.max(0, Math.min(now - previous, 64)));
  previous = now;
  frame = requestAnimationFrame(loop);
}
function move(e: MouseEvent) {
  const rect = canvas.value!.getBoundingClientRect();
  game.pointer = { x: e.clientX - rect.left, y: e.clientY - rect.top };
}
function down(e: MouseEvent) {
  e.preventDefault();
  move(e);
  if (e.button === 2) game.aiming = true;
  if (e.button === 0) game.press();
  render();
}
function up(e: MouseEvent) {
  if (e.button === 2) game.lower();
  if (e.button === 0) game.trigger = false;
  render();
}
function cancel() {
  game.release();
  render();
}
function equip(i: number) {
  game.equip(i);
  scene.vfx.clear();
  render();
}
function reset() {
  game.reset();
  scene.vfx.clear();
  render();
}
function toggle(key: (typeof toggles)[number]['key']) {
  switches.value[key] = game[key] = !game[key];
  if (key === 'feedback') {
    scene.vfx.clear();
    const a = game.aim;
    a.shakePower = a.shakeX = a.shakeY = a.flashTimer = a.hitmarkerTimer = a.hitstopTimer = 0;
    for (const t of game.targets) t.hitFlash = 0;
  }
  render();
}
function fullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void root.value?.requestFullscreen();
}
function key(e: KeyboardEvent) {
  if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
  if (/^Digit[1-4]$/.test(e.code)) equip(Number(e.code.at(-1)) - 1);

  if (e.code === 'KeyA') game.left = true;
  if (e.code === 'KeyD') game.right = true;
  if (e.code === 'KeyR') game.reload();
  if (e.code === 'KeyT') reset();
  if (e.code === 'KeyF') fullscreen();
  if (e.code.startsWith('Shift')) game.breath = true;
  for (const t of toggles) if (e.code === 'Key' + t.code) toggle(t.key);
}
function keyUp(e: KeyboardEvent) {
  if (e.code === 'KeyA') game.left = false;
  if (e.code === 'KeyD') game.right = false;

  if (e.code.startsWith('Shift')) game.breath = false;
}
onMounted(() => {
  document.title = '枪械靶场 · Spectrum';
  resize();
  observer = new ResizeObserver(resize);
  observer.observe(canvas.value!);
  window.addEventListener('mouseup', up);
  window.addEventListener('blur', cancel);
  window.addEventListener('keydown', key);
  window.addEventListener('keyup', keyUp);
  host.render_game_to_text = () => JSON.stringify(game.snapshot());
  host.advanceTime = (ms: number) => {
    manual = true;
    cancelAnimationFrame(frame);
    advance(ms);
  };
  previous = performance.now();
  frame = requestAnimationFrame(loop);
});
onUnmounted(() => {
  observer.disconnect();
  cancelAnimationFrame(frame);
  window.removeEventListener('mouseup', up);
  window.removeEventListener('blur', cancel);
  window.removeEventListener('keydown', key);
  window.removeEventListener('keyup', keyUp);
  delete host.render_game_to_text;
  delete host.advanceTime;
});
</script>

<template>
  <main ref="root" data-testid="gun-range" class="range" @contextmenu.prevent>
    <header>
      <h1>
        <svg viewBox="0 0 32 32">
          <circle cx="16" cy="16" r="11" />
          <circle cx="16" cy="16" r="5" />
          <path d="M16 0v9m0 14v9M0 16h9m14 0h9" /></svg
        >枪械靶场
      </h1>
      <nav>
        <button v-for="t in toggles" :key="t.key" :aria-pressed="switches[t.key]" @click="toggle(t.key)">
          <i />{{ t.label }}<kbd>{{ t.code }}</kbd>
        </button>
      </nav>
      <div class="actions">
        <button @click="reset" aria-label="重置靶场" title="重置靶场 (T)">
          <svg viewBox="0 0 24 24"><path d="M3 5v6h6M3 11a9 9 0 1 1 2 7" /></svg>重置<kbd>T</kbd>
        </button>
        <button @click="fullscreen" aria-label="全屏" title="全屏 (F)">
          <svg viewBox="0 0 24 24"><path d="M4 10V4h6m4 0h6v6m0 4v6h-6M10 20H4v-6" /></svg>
        </button>
      </div>
    </header>

    <section>
      <canvas
        ref="canvas"
        aria-label="室内实弹靶场"
        @mousemove="move"
        @mousedown="down"
        @mouseleave="cancel"
      />
      <div class="score">
        <div>
          命中
          <b
            >{{ stats.hits }}<small> / {{ stats.fired }}</small></b
          >
        </div>
        <div>
          命中率 <b>{{ stats.fired ? Math.round((stats.hits / stats.fired) * 100) + '%' : '—' }}</b>
        </div>
        <div>
          要害 <b>{{ stats.critical }}</b>
        </div>
      </div>
      <output>{{ impact }}</output>
      <div class="instructions">
        <span><kbd>A / D</kbd>横移</span> <span><kbd>右键</kbd>按住举枪</span
        ><span><kbd>左键</kbd>{{ index === 1 ? '按住连发' : '射击' }}</span> <span><kbd>R</kbd>换弹</span
        ><span v-if="index === 3"><kbd>Shift</kbd>屏息</span>
      </div>
    </section>

    <footer>
      <button v-for="(w, i) in guns" :key="w.id" :aria-pressed="index === i" @click="equip(i)">
        <kbd>{{ i + 1 }}</kbd>
        <svg viewBox="0 0 76 32" aria-hidden="true"><path :d="shapes[i]" fill-rule="evenodd" /></svg>
        <span
          >{{ names[i] }}<small>{{ profiles[i] }}　{{ w.rpm }} RPM</small></span
        >
      </button>
    </footer>
  </main>
</template>

<style scoped>
.range {
  --gold: #ffc15c;
  --muted: #a0aebb;
  display: grid;
  grid-template-rows: 62px minmax(0, 1fr) 88px;
  width: 100%;
  height: 100dvh;
  color: #ecf1f5;
  background: #0a1016;
  font:
    14px 'Microsoft YaHei',
    sans-serif;
  user-select: none;
  overflow: hidden;
}
header,
nav,
button,
h1,
.actions,
.instructions,
.instructions span,
.score {
  display: flex;
  align-items: center;
}
header {
  padding: 0 24px;
  border-bottom: 1px solid #303b46;
  justify-content: space-between;
  gap: 12px;
}
h1 {
  font-size: 18px;
  letter-spacing: 2px;
  gap: 12px;
  margin: 0;
  white-space: nowrap;
}
header svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
}
h1 svg {
  width: 28px;
  height: 28px;
  color: var(--gold);
}
button {
  background: none;
  border: none;
  gap: 9px;
  color: var(--muted);
  padding: 9px 13px;
  white-space: nowrap;
  font-size: 13px;
}
button:hover {
  background: #ffffff0a;
  color: white;
}
button:focus-visible {
  outline: 1px solid var(--gold);
  outline-offset: -2px;
}
button[aria-pressed='true'] {
  color: #f2f5f7;
}
i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #475562;
}
[aria-pressed='true'] i {
  background: var(--gold);
  box-shadow: 0 0 8px #ffb04263;
}
kbd {
  display: inline-grid;
  place-items: center;
  font:
    12px Consolas,
    'Microsoft YaHei';
  padding: 2px 5px;
  min-width: 20px;
  border: 1px solid #8792a34d;
  border-radius: 4px;
  color: #b4c0cd;
}
section {
  position: relative;
  isolation: isolate;
  min-height: 0;
}
canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  cursor: none;
  display: block;
}
section:after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(#03090fe0, transparent 22%, transparent 75%, #03090fe0);
  z-index: 1;
}
section > *:not(canvas),
section:after {
  pointer-events: none;
}
.score,
output,
.instructions {
  position: absolute;
  z-index: 2;
  text-shadow: 0 1px 4px #000;
}
.score {
  top: 20px;
  left: 28px;
  gap: 22px;
  color: #c0cbd4;
  font-size: 12px;
}
b {
  margin-left: 6px;
  color: white;
  font:
    600 18px Consolas,
    monospace;
}
small {
  color: var(--muted);
  font:
    14px Consolas,
    monospace;
}
output {
  right: 28px;
  top: 22px;
  color: var(--gold);
  font-size: 14px;
}
.instructions {
  left: 28px;
  bottom: 26px;
  gap: 22px;
  font-size: 13px;
  color: #d3d9df;
}
.instructions span {
  gap: 7px;
}
.instructions kbd {
  color: #f1f4f6;
  border-color: #acbccc73;
}
footer {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  border-top: 1px solid #303942;
  padding: 0 max(0px, (100vw - 1320px)/2);
}
footer button {
  position: relative;
  justify-content: center;
  gap: clamp(10px, 1.5vw, 24px);
  border-right: 1px solid #212a33;
  font-weight: 600;
  font-size: 15px;
  text-align: left;
}
footer button[aria-pressed='true'] {
  box-shadow: inset 0 3px var(--gold);
  background: linear-gradient(#ffc15c1c, #ffc15c06);
  color: var(--gold);
}
footer button[aria-pressed='true'] kbd {
  color: #161819;
  background: var(--gold);
}
footer svg {
  width: clamp(54px, 7vw, 99px);
  fill: currentColor;
}
footer small {
  display: block;
  font:
    12px 'Microsoft YaHei',
    sans-serif;
  margin-top: 6px;
}
@media (max-width: 1000px) {
  header {
    padding: 0 10px;
  }
  header kbd {
    display: none;
  }
  footer button {
    gap: 8px;
    font-size: 13px;
  }
  footer small {
    font-size: 11px;
  }
  .instructions {
    gap: 10px;
    left: 14px;
  }
}
@media (max-width: 820px) {
  footer button {
    padding: 0;
    gap: 6px;
    flex-direction: column;
  }
  footer svg {
    width: 54px;
    height: 26px;
  }
  footer kbd,
  footer small {
    display: none;
  }
  h1 {
    font-size: 15px;
    gap: 6px;
  }
  header button {
    font-size: 12px;
    gap: 5px;
    padding: 7px;
  }
  .range {
    grid-template-rows: 50px minmax(0, 1fr) 68px;
  }
  .score {
    left: 14px;
    gap: 8px;
  }
  output {
    font-size: 12px;
    right: 14px;
  }
  .instructions {
    bottom: 14px;
    font-size: 11px;
  }
}
@media (max-width: 590px) {
  header {
    flex-wrap: wrap;
    gap: 0;
  }
  nav {
    order: 3;
    width: 100%;
    justify-content: center;
  }
  .range {
    grid-template-rows: 76px minmax(0, 1fr) 60px;
  }
  .instructions {
    bottom: 70px;
    width: 100%;
    justify-content: center;
    left: 0;
    flex-wrap: wrap;
  }
  .score {
    top: 12px;
  }
  output {
    top: 42px;
  }
  footer button {
    font-size: 11px;
  }
}
</style>
