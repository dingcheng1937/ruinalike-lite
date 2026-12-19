<script setup lang="ts">
import { createCombatInputHost } from '@modules/depth-combat/adapter/input';
import { renderCombatFrame } from '@modules/depth-combat/adapter/render';
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { CombatLabDebugEventSchema, type CombatLabCatalog } from '@schema/combat-lab';
import {
  DepthCombatEngine,
  type DepthCombatInitOptions,
  type MatchStatus,
} from '@modules/depth-combat/engine/combat-engine';
import { CorridorScene } from '@modules/depth-combat/renderer/corridor-scene';
import { createForeground } from './foreground';
import { getPartScreenRect, VIEWPORT } from '@modules/depth-combat/engine/config';
import { findFrameCollision, resolveFrameHit } from '@modules/depth-combat/engine/collision';
import { buildCombatDebugOverlay } from '@modules/depth-combat/engine/debug-overlay';
import { resolveCombatPose } from '@modules/depth-combat/engine/pose';
import { WhiteboxRenderer } from '@modules/depth-combat/renderer/whitebox-renderer';
import { loadSpriteCollisionCatalog } from '@modules/depth-combat/renderer/sprite-collision';
import type { WeaponModMap } from '../../packages/shared/case/engine/case-board';
import {
  parseCombatCollisionCatalog,
  parseCombatLabCatalog,
  parseCombatLabScenes,
  presetToEngineOptions,
  resolveCombatLabPreset,
} from './load-presets';
import presetsRaw from './presets.yaml?raw';
import scenesRaw from './scenes.yaml?raw';
import collisionRaw from './frame-collision.yaml?raw';

const labCatalog: CombatLabCatalog = parseCombatLabCatalog(presetsRaw);
const scenesCatalog = parseCombatLabScenes(scenesRaw);
const WAVE_PRESETS = labCatalog.presets;
const collisionCatalog = parseCombatCollisionCatalog(collisionRaw);
let activeCollisionCatalog = collisionCatalog;

const canvasEl = ref<HTMLCanvasElement | null>(null);
const engineRef = shallowRef<DepthCombatEngine | null>(null);
const rendererRef = shallowRef<WhiteboxRenderer | null>(null);

const selectedPreset = ref<string>(labCatalog.defaultPreset);
const selectedScene = ref<string>(scenesCatalog.defaultScene);
const activePreset = computed(() => resolveCombatLabPreset(labCatalog, selectedPreset.value));
const activeScene = computed(() => scenesCatalog.scenes.find((scene) => scene.id === selectedScene.value) ?? scenesCatalog.scenes[0]);
const solo = computed(() => activePreset.value.id === 'solo');
const currentSeed = ref(activePreset.value.seed);
const host = ref<HTMLElement | null>(null);
const fallback = ref(false);
let scene: CorridorScene | null = null;

function draw(e: DepthCombatEngine, dt: number) {
  const renderer = rendererRef.value;
  if (renderer) renderCombatFrame(e, renderer, scene, dt);
}
const enemySpeedScale = ref(1.0);
const pistolBaseSpreadPx = ref(22);
const parryWindowSec = ref(0.28);
const attackTokenCooldownSec = ref(0.85);
const trackpadAim = ref(false);
const showHitboxes = ref(false);

const modLaser = ref(false);
const modSpeedLoader = ref(false);
const modChoke = ref(false);

const matchStatus = ref<MatchStatus>('PLAYING');
const tickCounter = ref(0);
let rafId: number | null = null;
let lastMs = 0;

function buildWeaponMods(): Partial<WeaponModMap> {
  if (solo.value) return {};
  return {
    pistol: {
      focusTimeMult: modLaser.value ? 0.68 : 1,
      spreadMult: modLaser.value ? 0.72 : 1,
      reloadTimeMult: modSpeedLoader.value ? 0.65 : 1,
      magBonus: modSpeedLoader.value ? 4 : 0,
      dmgMult: 1,
      activeLabels: [],
    },
    shotgun: {
      focusTimeMult: 1,
      spreadMult: modChoke.value ? 0.65 : 1,
      reloadTimeMult: 1,
      magBonus: 0,
      dmgMult: modChoke.value ? 1.15 : 1,
      activeLabels: [],
    },
  };
}

function buildInitOptions(): DepthCombatInitOptions {
  return presetToEngineOptions(activePreset.value, {
    collisionCatalog: activeCollisionCatalog,
    tuning: {
      enemySpeedScale: enemySpeedScale.value,
      pistolBaseSpreadPx: pistolBaseSpreadPx.value,
      parryWindowSec: parryWindowSec.value,
      attackTokenCooldownSec: attackTokenCooldownSec.value,
      alwaysAimTrackpad: !solo.value && trackpadAim.value,
      showHitboxes: showHitboxes.value,
    },
    weaponMods: buildWeaponMods(),
  });
}

const input = createCombatInputHost({
  getEngine: () => engineRef.value,
  getCanvas: () => canvasEl.value,
  allowPointerLock: true,
  onRestart: () => { initEngine(); },
  onFire: () => { const e = engineRef.value; if (e && solo.value) draw(e, 0); },
  blockCodes: () => solo.value ? ['ShiftLeft', 'ShiftRight', 'Digit2', 'KeyQ', 'KeyH', 'KeyC'] : [],
});
const updateMouse = input.onMouseMove;
const onMouseDown = input.onMouseDown;
const onMouseUp = input.onMouseUp;
const onKeyDown = input.onKeyDown;
const onKeyUp = input.onKeyUp;
const resetInput = input.reset;

function initEngine() {
  resetInput();
  currentSeed.value = activePreset.value.seed;
  engineRef.value = new DepthCombatEngine(buildInitOptions());
  const renderer = rendererRef.value;
  fallback.value = false;
  if (renderer && host.value) {
    if (!solo.value) {
      scene?.dispose();
      scene = null;
    } else if (!scene) {
      try {
        scene = new CorridorScene(host.value, true);
        scene.setPs1Filter(true);
      } catch (error) {
        scene?.dispose();
        scene = null;
        console.warn('3D 廊道初始化失败', error);
        fallback.value = true;
      }
    }
    scene?.resetLighting();
    renderer.setEnvironmentMode(scene ? '3d' : '2d');
    renderer.hasArt = id => scene?.hasArt(id) ?? false;
    renderer.compactHud = solo.value;
    renderer.drawForeground = solo.value ? createForeground() : undefined;
  }
  matchStatus.value = 'PLAYING';
  lastMs = performance.now();
}

function syncTuning() {
  const e = engineRef.value;
  if (!e) return;
  e.tuning.enemySpeedScale = enemySpeedScale.value;
  e.tuning.pistolBaseSpreadPx = pistolBaseSpreadPx.value;
  e.tuning.parryWindowSec = parryWindowSec.value;
  e.tuning.attackTokenCooldownSec = attackTokenCooldownSec.value;
  e.tuning.alwaysAimTrackpad = !solo.value && trackpadAim.value;
  e.tuning.showHitboxes = showHitboxes.value;
  e.weaponMods = buildWeaponMods();
}

watch(
  [
    enemySpeedScale,
    pistolBaseSpreadPx,
    parryWindowSec,
    attackTokenCooldownSec,
    trackpadAim,
    showHitboxes,
    modLaser,
    modSpeedLoader,
    modChoke,
  ],
  syncTuning,
);

watch(selectedPreset, () => {
  initEngine();
});

watch(selectedScene, () => {
  selectedPreset.value = activeScene.value.presetId;
  initEngine();
});

function tick(now: number) {
  const e = engineRef.value;
  const r = rendererRef.value;
  if (e && r) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) / 1000));
    lastMs = now;
    e.update(dt);
    if (solo.value && e.matchStatus !== 'PLAYING' && e.input.aimHeld) resetInput();
    draw(e, dt);
    matchStatus.value = e.matchStatus;
    tickCounter.value = (tickCounter.value + 1) % 100000;
  }
  rafId = window.requestAnimationFrame(tick);
}

function onLockChange() {
  if (!solo.value) return;
  if (!document.pointerLockElement) input.controls.aim('mouse', false);
  else if (!engineRef.value?.input.aimHeld) input.releasePointer();
}

function blurEl(ev: Event) {
  (ev.target as HTMLElement | null)?.blur();
}

const elapsed = computed(() => {
  void tickCounter.value;
  return (engineRef.value?.time ?? 0).toFixed(1);
});

const tokenOwner = computed(() => {
  void tickCounter.value;
  return engineRef.value?.activeAttackTokenUid ?? '空闲';
});

const logs = computed(() => {
  void tickCounter.value;
  return engineRef.value?.logs.slice(0, 10) ?? [];
});

const lastDebugHit = computed(() => {
  void tickCounter.value;
  const events = engineRef.value?.debugEvents ?? [];
  return events.slice().reverse().find((event) => event.type === 'HIT') ?? null;
});

const debugHitText = computed(() => {
  const hit = lastDebugHit.value;
  if (!hit) return '尚未命中';
  const x = hit.x === undefined ? '—' : hit.x.toFixed(1);
  const y = hit.y === undefined ? '—' : hit.y.toFixed(1);
  const uv = hit.u === undefined || hit.v === undefined
    ? ''
    : ` · UV ${hit.u.toFixed(2)}, ${hit.v.toFixed(2)}/${hit.collisionSource ?? 'aabb'}`;
  return `命中点 ${x}, ${y} · 纵深 ${hit.depth ?? '—'} · 横向 ${hit.lateral ?? '—'}${uv}`;
});

const debugRangeText = computed(() => {
  const range = lastDebugHit.value?.range;
  if (!range) return '暂无判定框';
  return `判定框 ${range.x.toFixed(0)}, ${range.y.toFixed(0)} · ${range.w.toFixed(0)} × ${range.h.toFixed(0)} px`;
});

const debugFootText = computed(() => {
  void tickCounter.value;
  const e = engineRef.value;
  const target = e?.enemies[0];
  if (!e || !target) return '脚底锚点 —';
  const rect = e.screenRect(target);
  return `脚底锚点 ${rect.centerX.toFixed(0)}, ${rect.footY.toFixed(0)} · 纵深 ${target.depth.toFixed(1)}`;
});

const debugOverlay = computed(() => {
  void tickCounter.value;
  const e = engineRef.value;
  return e ? buildCombatDebugOverlay(e) : null;
});

const AIM_ALPHA_LABELS = {
  opaque: '不透明',
  transparent: '透明区域',
  outside: '框外',
  'no-frame': '无帧数据',
} as const;

const debugOverlayLines = computed(() => {
  const overlay = debugOverlay.value;
  if (!overlay) return ['碰撞调试：等待引擎'];
  if (overlay.enemies.length === 0) return [`墙段 ${overlay.wallCount} · 暂无可判定目标`];
  return overlay.enemies.map((enemy) => {
    const total = enemy.transparentCells + enemy.opaqueCells;
    const alpha = AIM_ALPHA_LABELS[enemy.aimAlpha];
    const part = enemy.aimPart ? ` [${enemy.aimPart}]` : '';
    const block = enemy.wallBlocked
      ? '⛔ 墙后遮挡'
      : enemy.occludedBy
        ? `⛔ 被 ${enemy.occludedBy} 遮挡`
        : '无遮挡';
    return (
      `${enemy.uid} 姿态${enemy.pose}：透明区 ${enemy.transparentCells}/${total} 格 · ` +
      `准星${alpha}${part} · 墙段 ${overlay.wallCount} · ${block}`
    );
  });
});

onMounted(() => {
  Object.assign(window, {
    render_game_to_text: () => {
      const e = engineRef.value;
      if (!e) return JSON.stringify({ ready: false, presetId: activePreset.value.id });
      const target = e.enemies[0];
      const arch = target ? e.getArchetype(target.archetypeId) : null;
      const targetRect = target ? e.screenRect(target) : null;
      const targetFrame = target && e.collisionCatalog && targetRect
        ? findFrameCollision(e.collisionCatalog, target.archetypeId, resolveCombatPose(target.state))
        : undefined;
      const zones = target && arch && targetRect
        ? Object.entries(e.getHitboxes(arch)).map(([name, box]) => {
            if (targetFrame) {
              const part = name as keyof typeof targetFrame.parts;
              const partBox = targetFrame.parts[part];
              let best: [number, number] | null = null;
              let bestDist = Number.POSITIVE_INFINITY;
              for (let gy = 0; gy < targetFrame.alphaMask.height; gy += 1) {
                for (let gx = 0; gx < targetFrame.alphaMask.width; gx += 1) {
                  const u = (gx + 0.5) / targetFrame.alphaMask.width;
                  const v = (gy + 0.5) / targetFrame.alphaMask.height;
                  if (u < partBox.x || u > partBox.x + partBox.w || v < partBox.y || v > partBox.y + partBox.h) continue;
                  const x = targetRect.x + u * targetRect.w;
                  const y = targetRect.y + v * targetRect.h;
                  const hit = resolveFrameHit(targetRect, targetFrame, x, y);
                  if (!hit || hit.part !== part) continue;
                  const dist = (u - (partBox.x + partBox.w / 2)) ** 2 + (v - (partBox.y + partBox.h / 2)) ** 2;
                  if (dist < bestDist) {
                    bestDist = dist;
                    best = [x, y];
                  }
                }
              }
              if (best) return [name, best[0], best[1]];
            }
            const rect = getPartScreenRect(
              targetRect,
              box,
              target.depth,
              name as keyof typeof target.poiseAccum | 'TORSO',
            );
            return [name, rect.x + rect.w / 2, rect.y + rect.h / 2];
          })
        : [];
      const events = CombatLabDebugEventSchema.array().parse(e.debugEvents);
      const view = e.aimView;
      return JSON.stringify({
        schemaVersion: 1,
        presetId: activePreset.value.id,
        sceneId: selectedScene.value,
        tacticalVariable: activeScene.value.tacticalVariable,
        seed: currentSeed.value,
        zones,
        aim: view
          ? { yaw: view.yaw, pitch: view.pitch, raised: view.raised, zoom: view.zoom, motion: view.motion }
          : null,
        sighted: e.sighted,
        stats: e.stats,
        state: target?.state ?? null,
        depth: target?.depth ?? null,
        time: e.time,
        player: e.player.state,
        kick: !!e.getMeleeCandidate(),
        scene: !!scene,
        sceneState: e.sceneState,
        status: e.matchStatus,
        x: e.x,
        hp: e.player.hp,
        knifeDurability: e.player.knifeDurability,
        ammo: {
          pistol: { ...e.player.weapons.pistol },
          shotgun: { ...e.player.weapons.shotgun },
        },
        enemyStates: e.enemies.map((enemy) => ({
          uid: enemy.uid,
          archetypeId: enemy.archetypeId,
          state: enemy.state,
          depth: enemy.depth,
          hp: enemy.hp,
          maxHp: enemy.maxHp,
        })),
        axis: 'metres from centre, positive right',
        covers: e.covers,
        hidden: e.hidden,
        dodge: e.dodgeTime,
        cooldown: e.cooldown,
        facing: e.player.facing,
        enemies: e.enemies.length,
        debug: {
          aimHeld: e.input.aimHeld,
          tokenOwner: e.activeAttackTokenUid,
          enemyStateTimer: target?.stateTimer ?? null,
          poiseAccum: target?.poiseAccum ?? null,
          lateral: target ? (target.worldX ?? e.x) - e.x : null,
          rect: target ? e.screenRect(target) : null,
          hitEvents: events,
          lastHit: events.slice().reverse().find((event) => event.type === 'HIT') ?? null,
          viewNoise: { x: e.viewNoiseX, y: e.viewNoiseY },
          focus: e.player.focus,
          spreadPx: e.getCurrentSpreadRadiusPx(),
          overlay: debugOverlay.value,
        },
      });
    },
    advanceTime: (ms: number) => {
      const e = engineRef.value;
      if (!e) return;
      const n = Math.ceil(ms / (1000/60));
      for (let i=0; i<n; i++) e.update(ms / 1000 / n);
      draw(e, ms / 1000);
      matchStatus.value = e.matchStatus;
      tickCounter.value++;
      lastMs = performance.now();
    },
  });
  document.addEventListener('pointerlockchange', onLockChange);
  input.install();
  if (canvasEl.value) {
    rendererRef.value = new WhiteboxRenderer(canvasEl.value);
  }
  initEngine();
  void loadSpriteCollisionCatalog(collisionCatalog).then((catalog) => {
    activeCollisionCatalog = catalog;
    if (engineRef.value) engineRef.value.collisionCatalog = catalog;
  });
  lastMs = performance.now();
  rafId = window.requestAnimationFrame(tick);
});

onUnmounted(() => {
  input.dispose();
  scene?.dispose();
  Reflect.deleteProperty(window, 'advanceTime');
  Reflect.deleteProperty(window, 'render_game_to_text');
  document.removeEventListener('pointerlockchange', onLockChange);
  if (rafId !== null) window.cancelAnimationFrame(rafId);
});
</script>

<template>
  <div class="lab-shell" data-testid="combat-lab-root">
    <header class="lab-header">
      <div>
        <span class="lab-tag">STANDALONE SANDBOX · DEPTH COMBAT</span>
        <h1>Ruinalike Combat Lab · 纵深战斗独立实验沙盒</h1>
      </div>
      <div class="lab-actions">
        <a class="lab-btn" href="?duel">投掷手决斗</a>
        <a class="lab-btn" href="?track">实时背包实验室</a>
        <button type="button" class="lab-btn" @click="engineRef?.refillSupplies()">
          补满血弹刀
        </button>
        <button type="button" class="lab-btn primary" data-testid="combat-lab-reset" @click="initEngine">
          {{ solo ? '重新交锋 [T]' : '重置当前波次 [T]' }}
        </button>
      </div>
    </header>

    <main class="lab-main">
      <div class="lab-canvas-wrap">
        <div ref="host" class="lab-scene" />
        <canvas
          ref="canvasEl"
          :width="VIEWPORT.width"
          :height="VIEWPORT.height"
          class="lab-canvas"
          :style="solo ? { cursor: 'none' } : undefined"
          data-testid="combat-lab-canvas"
          @mousemove="updateMouse"
          @mousedown.prevent.stop="onMouseDown"
          @contextmenu.prevent.stop
        />
        <div v-if="matchStatus !== 'PLAYING'" class="lab-end-banner">
          <strong>当前结果：{{ matchStatus }}</strong>
          <button type="button" class="lab-btn primary" @click="initEngine">再来一局</button>
        </div>
      </div>

      <aside class="lab-sidebar">
        <section class="lab-card">
          <h3>波次预设与敌人出手节奏</h3>
          <select v-model="selectedScene" class="lab-select" data-testid="combat-lab-scene-select" @change="blurEl">
            <option v-for="scene in scenesCatalog.scenes" :key="scene.id" :value="scene.id">
              {{ scene.label }}
            </option>
          </select>
          <select v-model="selectedPreset" class="lab-select" @change="blurEl">
            <option v-for="(p, id) in WAVE_PRESETS" :key="id" :value="id">
              {{ p.label }}
            </option>
          </select>
          <div v-if="fallback" class="lab-stat">WebGL 不可用，已切换白盒</div>
          <div v-if="solo" class="lab-stat">交锋 {{ elapsed }} s · {{ engineRef?.stats.meleeExecutions }} 次踢击 · {{ engineRef?.stats.parries }} 次刀反</div>
          <div v-else class="lab-stat">当前出手目标：<strong>{{ tokenOwner }}</strong></div>
        </section>

        <section v-if="solo || showHitboxes" class="lab-card">
          <h3>{{ solo ? '命中与判定调试' : '碰撞调试（透明区 / 墙后遮挡）' }}</h3>
          <template v-if="solo">
            <div class="lab-stat">预设 {{ activePreset.label }} · 种子 {{ currentSeed }}</div>
            <div class="lab-stat">事件 {{ engineRef?.debugEvents.length ?? 0 }} · 最近命中 {{ lastDebugHit?.part ?? '—' }}</div>
            <div class="lab-stat">{{ debugHitText }}</div>
            <div class="lab-stat">{{ debugRangeText }}</div>
            <div class="lab-stat">{{ debugFootText }}</div>
            <div class="lab-stat">攻击令牌 {{ tokenOwner }} · 起手计时 {{ engineRef?.enemies[0]?.stateTimer.toFixed(2) ?? '—' }}s</div>
          </template>
          <div v-for="(line, index) in debugOverlayLines" :key="index" class="lab-stat">{{ line }}</div>
        </section>

        <section v-if="!solo" class="lab-card">
          <h3>手提箱配件模拟（实时生效）</h3>
          <label class="lab-chk">
            <input v-model="modLaser" type="checkbox" @change="blurEl" />
            <span>激光瞄具（手枪缩圈 ×0.68 / 散布 ×0.72）</span>
          </label>
          <label class="lab-chk">
            <input v-model="modSpeedLoader" type="checkbox" @change="blurEl" />
            <span>快速装弹器（手枪换弹 ×0.65 / +4 弹容）</span>
          </label>
          <label class="lab-chk">
            <input v-model="modChoke" type="checkbox" @change="blurEl" />
            <span>霰弹收束器（霰弹散布 ×0.65 / 伤害 ×1.15）</span>
          </label>
        </section>

        <section class="lab-card">
          <h3>实时手感调参</h3>
          <label class="lab-slider">
            <span>敌人移速倍率：{{ enemySpeedScale.toFixed(2) }}x</span>
            <input v-model.number="enemySpeedScale" type="range" min="0.4" max="2.2" step="0.05" @change="blurEl" />
          </label>
          <label class="lab-slider">
            <span>手枪初始散布：{{ pistolBaseSpreadPx }}px</span>
            <input v-model.number="pistolBaseSpreadPx" type="range" min="8" max="36" step="1" @change="blurEl" />
          </label>
          <label class="lab-slider">
            <span>精防窗口：{{ parryWindowSec.toFixed(2) }}s</span>
            <input v-model.number="parryWindowSec" type="range" min="0.15" max="0.45" step="0.01" @change="blurEl" />
          </label>
          <label class="lab-slider">
            <span>敌人出手间隔：{{ attackTokenCooldownSec.toFixed(2) }}s</span>
            <input v-model.number="attackTokenCooldownSec" type="range" min="0" max="1.5" step="0.05" @change="blurEl" />
          </label>
          <label v-if="!solo" class="lab-chk">
            <input v-model="trackpadAim" type="checkbox" @change="blurEl" />
            <span>触控板模式（常驻举枪）</span>
          </label>
          <label class="lab-chk">
            <input v-model="showHitboxes" type="checkbox" @change="blurEl" />
            <span>显示部位判定框</span>
          </label>
        </section>

        <section class="lab-card">
          <h3>战斗日志</h3>
          <ul class="lab-logs">
            <li v-for="(l, i) in logs" :key="i">
              <span>[{{ l.time }}s]</span> <strong>{{ l.tag }}</strong>：{{ l.text }}
            </li>
          </ul>
        </section>
      </aside>
    </main>
  </div>
</template>

<style scoped>
.lab-shell {
  padding: 14px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.lab-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid var(--border);
  padding-bottom: 10px;
}

.lab-tag {
  font-size: 10px;
  letter-spacing: 0.14em;
  color: var(--cyan);
}

.lab-header h1 {
  margin: 2px 0 0;
  font-size: 18px;
}

.lab-actions {
  display: flex;
  gap: 8px;
}

.lab-btn {
  padding: 6px 12px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--card);
}

.lab-btn.primary {
  background: linear-gradient(135deg, #c99438, #9b6c22);
  color: #100c05;
  font-weight: 700;
  border-color: rgba(244, 203, 114, 0.7);
}

.lab-main {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 310px;
  gap: 14px;
  align-items: start;
}

@media (max-width: 1050px) {
  .lab-main {
    grid-template-columns: 1fr;
  }
}

.lab-canvas-wrap {
  position: relative;
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
  background: #05080d;
}

.lab-scene {
  position: absolute;
  inset: 0;
  image-rendering: pixelated;
  pointer-events: none;
}

.lab-scene.pixelated::after {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse, transparent 32%, #030508bf 98%),
    repeating-linear-gradient(0deg, #120d0810 0 1px, transparent 1px 3px);
}

.lab-canvas {
  position: relative;
  display: block;
  width: 100%;
  height: auto;
  cursor: crosshair;
}

.lab-end-banner {
  position: absolute;
  inset: auto 16px 74px 16px;
  padding: 10px 14px;
  border-radius: 8px;
  background: rgba(11, 16, 25, 0.92);
  border: 1px solid var(--amber);
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.lab-sidebar {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.lab-card {
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.lab-card h3 {
  margin: 0 0 2px;
  font-size: 13px;
  color: var(--amber);
}

.lab-select {
  padding: 5px 8px;
  border-radius: 5px;
  border: 1px solid var(--border);
  background: var(--card);
  color: var(--text);
  font-size: 12px;
}

.lab-stat {
  font-size: 12px;
  color: var(--muted);
}

.lab-stat strong {
  color: var(--cyan);
}

.lab-slider,
.lab-chk {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 12px;
}

.lab-chk {
  flex-direction: row;
  align-items: center;
  gap: 7px;
  cursor: pointer;
}

.lab-logs {
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 11px;
  color: var(--muted);
  display: flex;
  flex-direction: column;
  gap: 3px;
}
</style>
