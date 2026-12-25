<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import {
  BAY,
  CorridorMovement,
  movementSnapshot,
  nearbyBoxes,
  targetAt,
} from '../../packages/combat-core/corridor-movement';
import { MovementCorridor } from '../../packages/combat-view/movement-corridor';
import { movementSurfaces } from '../../packages/combat-view/movement-surfaces';
import { CORRIDOR_TEXTURES } from '../../packages/modules/depth-combat/components/hud/combat-art/corridor';
import { SPECTRUM_ENEMY_ART } from '../../packages/modules/depth-combat/components/hud/combat-art/spectrum';
import MovementHud from '../../packages/modules/depth-combat/components/fps/MovementHud.vue';

import { useRelativeMouse } from '../../packages/modules/depth-combat/components/fps/use-relative-mouse';
import CorridorLookHud from '../../packages/modules/depth-combat/components/fps/CorridorLookHud.vue';

const emit = defineEmits<{ exit: [] }>();
const canvas = ref<HTMLCanvasElement>();
const params = new URLSearchParams(location.search);
const seed = params.has('seed') ? Number(params.get('seed')) | 0 : Math.floor(Math.random() * 2 ** 31);
const player = new CorridorMovement(seed);
const pointer = useRelativeMouse(canvas, blur);
const boxes = shallowRef(nearbyBoxes(seed, player.z));
const position = shallowRef(movementSnapshot(player));
const targets = computed(() => boxes.value.map(targetAt));
const enemies = computed(() =>
  targets.value.filter((e) => e.z >= position.value.z - 4 && e.z <= position.value.z + 12),
);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const host = window as Window & {
  render_game_to_text?: () => string;
  advanceTime?: (ms: number) => void;
};
let frame = 0;
let last = 0;
let disposed = false;
let renderer: MovementCorridor | undefined;
let surfaces: ReturnType<typeof movementSurfaces>;
let dirty = true;

function resize() {
  const el = canvas.value!;
  const scale = Math.min(1, 1152 / el.clientWidth, 720 / el.clientHeight);
  el.width = Math.max(1, Math.round(el.clientWidth * scale));
  el.height = Math.max(1, Math.round(el.clientHeight * scale));
  renderer = new MovementCorridor(el.getContext('2d', { alpha: false })!, surfaces);
  dirty = true;
}

function update(dt: number) {
  const { x, z } = player;
  if (pointer.ready()) player.step(dt);
  if (Math.floor(z / BAY) !== Math.floor(player.z / BAY)) boxes.value = nearbyBoxes(seed, player.z);
  if (dirty || player.x !== x || player.z !== z || position.value.pulse !== player.pulse) {
    renderer?.draw(player, boxes.value, reducedMotion.matches ? 0 : Math.sin(player.pulse * Math.PI));
    dirty = false;
  }
  position.value = movementSnapshot(player);
}

function tick(now: number) {
  update(last ? Math.min(0.1, Math.max(0, now - last) / 1000) : 0);
  last = now;
  frame = requestAnimationFrame(tick);
}

function key(e: KeyboardEvent) {
  if (e.repeat) return;
  if (e.type === 'keydown' && (e.code === 'Escape' || e.code === 'Tab')) {
    e.preventDefault();
    if (pointer.ready()) {
      pointer.release();
      blur();
    } else if (e.code === 'Escape') emit('exit');
    else void pointer.capture();
    return;
  }
  if (!pointer.ready()) return;
  if (e.type === 'keydown' && e.code === 'KeyQ') {
    player.yaw = 0;
    dirty = true;
    return;
  }
  if (e.type === 'keydown' && (e.metaKey || e.ctrlKey || e.altKey)) return;
  if (player.key(e.code, e.type === 'keydown')) e.preventDefault();
}

function blur() {
  player.release();
  last = 0;
}

function look(e: MouseEvent) {
  if (!pointer.canLook(e)) return;
  player.lookRelative(e.movementX, e.movementY);
  dirty = true;
}

function snapshot() {
  const bay = Math.floor(player.z / BAY);
  return JSON.stringify({
    mode: 'movement',
    mouseMode: pointer.mode.value,
    seed,
    axes: 'metres: +x right, +z forward; angles in degrees',
    x: player.x,
    z: player.z,
    yaw: player.yaw,
    pitch: player.pitch,
    direction: player.direction ?? null,
    dodge: player.dodging,
    cooldown: player.cooldown,
    blocked: player.blocked,
    sliding: player.sliding,
    effect: player.pulse ? player.lastDodge : null,
    boxes: boxes.value.filter((b) => b.bay >= bay - 1 && b.bay <= bay + 3).reverse(),
    enemies: enemies.value,
  });
}

onMounted(async () => {
  const images = await Promise.all(
    Object.entries({ ...CORRIDOR_TEXTURES, enemy: SPECTRUM_ENEMY_ART.latcher }).map(
      async ([name, src]) => {
        const image = new Image();
        image.src = src;
        await image.decode().catch(() => undefined);
        return [name, image] as const;
      },
    ),
  );
  if (disposed) return;
  const loaded = Object.fromEntries(images);
  surfaces = movementSurfaces({ ...loaded, enemy: loaded.enemy });
  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('keydown', key);
  window.addEventListener('keyup', key);
  if (__RUINALIKE_TEST_HOOK__) {
    host.render_game_to_text = snapshot;
    host.advanceTime = (ms) => {
      if (Number.isFinite(ms) && ms >= 0) update(ms / 1000);
      last = performance.now();
    };
  }
  tick(performance.now());
});

onBeforeUnmount(() => {
  disposed = true;
  cancelAnimationFrame(frame);
  window.removeEventListener('resize', resize);
  window.removeEventListener('keydown', key);
  window.removeEventListener('keyup', key);
  delete host.render_game_to_text;
  delete host.advanceTime;
});
</script>

<template>
  <main class="movement" data-testid="movement-drill">
    <canvas ref="canvas" aria-label="无限走廊移动训练" @mousemove="look"
      @pointerdown="pointer.startDrag" @pointercancel="pointer.cancelDrag" @mousedown.middle.prevent @contextmenu.prevent />
    <CorridorLookHud training :mode="pointer.mode.value" :yaw="position.yaw" @capture="pointer.capture" />
    <div class="overlay">
      <header>
        <strong>移动训练</strong><span class="distance">{{ position.z.toFixed(1) }} m</span>
        <button @click="emit('exit')"><kbd>Esc</kbd> 释放 / 退出</button>
      </header>
      <MovementHud :position="position" :boxes="boxes" :enemies="enemies" />
      <div class="dot" />
      <footer>
        <div class="keys">
          <span><kbd>W A S D</kbd> 行走</span>
          <span><kbd>Shift + WASD</kbd> 闪避</span>
          <span>鼠标转头 · Q 回正</span>
        </div>
      </footer>
    </div>
  </main>
</template>

<style scoped>
.movement,
canvas,
.overlay {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.overlay {
  pointer-events: none;
  user-select: none;
  color: #e5f6f4;
  font-size: 13px;
  text-shadow: 0 1px 4px #000;
  padding: clamp(16px, 3vw, 40px);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  background:
    linear-gradient(#030b11a8, transparent 17%, transparent 78%, #030b11c9),
    radial-gradient(ellipse, transparent 48%, #020c105e);
}
header,
footer,
.keys {
  display: flex;
  align-items: center;
  gap: 18px;
}
strong {
  border-left: 3px solid #8eecda;
  padding-left: 12px;
  font-size: 16px;
  letter-spacing: 0.14em;
}
.distance {
  color: #bce9e3;
  font:
    15px Consolas,
    monospace;
}
button {
  cursor: pointer;
  pointer-events: auto;
  border: 0;
  background: none;
  padding: 6px;
  color: inherit;
  margin-left: auto;
}
button:hover {
  color: #8eecda;
}
kbd {
  padding: 3px 6px;
  border: 1px solid #d7f7ff77;
  background: #0918228c;
  font:
    13px Consolas,
    monospace;
  border-radius: 3px;
  margin-right: 4px;
}
.dot {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 4px;
  height: 4px;
  background: #f2ffff;
  border-radius: 50%;
  box-shadow: 0 0 3px #000;
}
.keys {
  flex-wrap: wrap;
  gap: 12px 24px;
  padding-right: 112px;
}
</style>
