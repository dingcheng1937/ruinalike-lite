<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { resolveAsset, useGameStore } from '@core/stores/game';
import { DepthCombatEngine, type MatchStatus } from '../engine/combat-engine';
import { VIEWPORT } from '../engine/config';
import { DEPTH_COMBAT_MODULE_ID, type DepthCombatRequest } from '../hooks';
import { WhiteboxRenderer } from '../renderer/whitebox-renderer';

const store = useGameStore();
const canvasEl = ref<HTMLCanvasElement | null>(null);
const engineRef = shallowRef<DepthCombatEngine | null>(null);
const rendererRef = shallowRef<WhiteboxRenderer | null>(null);

const isOpen = computed(() => store.activeInteraction?.channel === DEPTH_COMBAT_MODULE_ID);
const req = computed(() =>
  isOpen.value ? (store.activeInteraction?.payload as DepthCombatRequest | undefined) : undefined,
);

const matchStatus = ref<MatchStatus>('PLAYING');
const trackpadAim = ref(false);
const showHitboxes = ref(false);
const uiTick = ref(0);
let rafId: number | null = null;
let lastFrameMs = 0;

function stopLoop() {
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (__RUINALIKE_TEST_HOOK__) {
    delete (window as unknown as Record<string, unknown>).__depthCombatActive;
  }
}

function tick(nowMs: number) {
  const engine = engineRef.value;
  const renderer = rendererRef.value;
  if (!engine || !renderer || !isOpen.value) {
    stopLoop();
    return;
  }
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  engine.update(dt);
  renderer.render(engine);
  matchStatus.value = engine.matchStatus;
  uiTick.value = (uiTick.value + 1) % 100000;
  rafId = window.requestAnimationFrame(tick);
}

watch(
  [isOpen, req],
  async ([open, payload]) => {
    stopLoop();
    if (!open || !payload) {
      engineRef.value = null;
      rendererRef.value = null;
      return;
    }

    const combatCfg = store.bundle.combat;
    const engine = new DepthCombatEngine({
      wave: payload.encounter.wave,
      enemiesSnapshot: payload.enemiesSnapshot,
      weapons: combatCfg?.weapons,
      archetypes: combatCfg?.archetypes,
      tuning: {
        ...combatCfg?.tuning,
        alwaysAimTrackpad: trackpadAim.value,
        showHitboxes: showHitboxes.value,
      },
      seed: payload.encounter.seed ?? `${store.gameId}:${payload.encounterId}`,
      canEvacuate: payload.encounter.canEvacuate ?? true,
      runState: {
        hp: payload.playerHp,
        maxHp: payload.maxHp,
        knifeDurability: payload.knifeDurability,
        ammo: payload.ammo,
        availableWeapons: payload.availableWeapons,
      },
      weaponMods: payload.weaponMods,
      medicalItems: payload.medicalItems,
    });
    engineRef.value = engine;
    matchStatus.value = 'PLAYING';

    await nextTick();
    if (!canvasEl.value) return;
    const renderer = new WhiteboxRenderer(canvasEl.value);
    if (payload.encounter.backdrop) {
      renderer.setBackdropImage(resolveAsset(payload.encounter.backdrop));
    }
    rendererRef.value = renderer;

    if (__RUINALIKE_TEST_HOOK__) {
      Object.assign(window, {
        __depthCombatActive: {
          getEngine: () => engineRef.value,
          step: (dt: number) => {
            engineRef.value?.update(dt);
            if (engineRef.value && rendererRef.value) {
              rendererRef.value.render(engineRef.value);
              matchStatus.value = engineRef.value.matchStatus;
            }
          },
        },
      });
    }

    lastFrameMs = performance.now();
    rafId = window.requestAnimationFrame(tick);
  },
  { immediate: true },
);

watch(trackpadAim, (val) => {
  if (engineRef.value) engineRef.value.tuning.alwaysAimTrackpad = val;
});

watch(showHitboxes, (val) => {
  if (engineRef.value) engineRef.value.tuning.showHitboxes = val;
});

function updateMousePos(e: MouseEvent) {
  const canvas = canvasEl.value;
  const engine = engineRef.value;
  if (!canvas || !engine) return;
  const rect = canvas.getBoundingClientRect();
  const scaleX = VIEWPORT.width / Math.max(1, rect.width);
  const scaleY = VIEWPORT.height / Math.max(1, rect.height);
  engine.setMousePos((e.clientX - rect.left) * scaleX, (e.clientY - rect.top) * scaleY);
}

function onCanvasMouseDown(e: MouseEvent) {
  const engine = engineRef.value;
  if (!engine) return;
  updateMousePos(e);
  if (e.button === 0) {
    engine.pressFire();
  } else if (e.button === 2) {
    engine.setAimHeld(true);
  }
}

function onWindowMouseUp(e: MouseEvent) {
  if (!isOpen.value || !engineRef.value) return;
  if (e.button === 2) {
    engineRef.value.setAimHeld(false);
  }
}

function onWindowKeyDown(e: KeyboardEvent) {
  if (!isOpen.value || !engineRef.value) return;
  const engine = engineRef.value;
  if (
    e.repeat &&
    ['KeyR', 'KeyE', 'KeyQ', 'Space', 'KeyF', 'Digit1', 'Digit2', 'KeyH'].includes(e.code)
  ) {
    return;
  }

  switch (e.code) {
    case 'KeyR':
      e.preventDefault();
      engine.pressReload();
      break;
    case 'KeyE':
      e.preventDefault();
      engine.pressMelee();
      break;
    case 'KeyF':
      e.preventDefault();
      engine.pressGuard();
      break;
    case 'KeyQ':
    case 'Space':
      e.preventDefault();
      engine.pressTurn180();
      break;
    case 'KeyW':
      engine.setRetreatHeld(true);
      break;
    case 'ShiftLeft':
    case 'ShiftRight':
      engine.setAimHeld(true);
      break;
    case 'Digit1':
      engine.switchWeapon('pistol');
      break;
    case 'Digit2':
      engine.switchWeapon('shotgun');
      break;
    case 'KeyH':
      e.preventDefault();
      engine.useMedicalItem();
      break;
  }
}

function onWindowKeyUp(e: KeyboardEvent) {
  if (!isOpen.value || !engineRef.value) return;
  const engine = engineRef.value;
  switch (e.code) {
    case 'KeyF':
      engine.releaseGuard();
      break;
    case 'KeyW':
      engine.setRetreatHeld(false);
      break;
    case 'ShiftLeft':
    case 'ShiftRight':
      engine.setAimHeld(false);
      break;
  }
}

const outcomeLabel = computed(() => {
  if (matchStatus.value === 'VICTORY') return '威胁已肃清 · 胜利';
  if (matchStatus.value === 'EVACUATED') return '成功撤离 · 敌伤保留';
  return '防线崩溃 · 倒地';
});

const liveLogs = computed(() => {
  void uiTick.value;
  return engineRef.value?.logs.slice(0, 6) ?? [];
});

const liveMedical = computed(() => {
  void uiTick.value;
  return (engineRef.value?.medicalItems ?? []).filter((m) => m.count > 0);
});

const liveStats = computed(() => {
  void uiTick.value;
  const e = engineRef.value;
  if (!e) return null;
  return e.exportResult();
});

function useMedical(id: string) {
  engineRef.value?.useMedicalItem(id);
}

function confirmFinish() {
  const engine = engineRef.value;
  if (!engine) return;
  const result = engine.exportResult();
  stopLoop();
  store.resolveModuleInteraction(result);
}

onMounted(() => {
  window.addEventListener('keydown', onWindowKeyDown);
  window.addEventListener('keyup', onWindowKeyUp);
  window.addEventListener('mouseup', onWindowMouseUp);
});

onUnmounted(() => {
  stopLoop();
  window.removeEventListener('keydown', onWindowKeyDown);
  window.removeEventListener('keyup', onWindowKeyUp);
  window.removeEventListener('mouseup', onWindowMouseUp);
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="isOpen && req"
      class="depth-combat-backdrop"
      data-testid="depth-combat-modal"
    >
      <section class="depth-combat-shell" aria-label="纵深交战视图">
        <header class="depth-combat-header">
          <div>
            <span class="depth-combat-eyebrow">DEPTH COMBAT</span>
            <h3>{{ req.encounter.name }}</h3>
            <p v-if="req.encounter.subtitle" class="depth-combat-sub">
              {{ req.encounter.subtitle }}
            </p>
          </div>
          <div class="depth-combat-toggles">
            <label class="depth-combat-chk">
              <input v-model="trackpadAim" type="checkbox" />
              <span>触控板常驻举枪</span>
            </label>
            <label class="depth-combat-chk">
              <input v-model="showHitboxes" type="checkbox" />
              <span>显示部位判定框</span>
            </label>
          </div>
        </header>

        <div class="depth-combat-main">
          <div class="depth-combat-stage-wrap">
            <canvas
              ref="canvasEl"
              :width="VIEWPORT.width"
              :height="VIEWPORT.height"
              class="depth-combat-canvas"
              data-testid="depth-combat-canvas"
              @mousemove="updateMousePos"
              @mousedown="onCanvasMouseDown"
              @contextmenu.prevent
            />

            <div
              v-if="matchStatus !== 'PLAYING' && liveStats"
              class="depth-combat-overlay"
              data-testid="depth-combat-result-overlay"
            >
              <div class="depth-combat-result-card">
                <h4 :data-outcome="liveStats.outcome">{{ outcomeLabel }}</h4>
                <div class="depth-combat-result-grid">
                  <span>剩余体力：{{ liveStats.nextHp }} / {{ req.maxHp }}</span>
                  <span>小刀耐久：{{ liveStats.nextKnifeDurability }}%</span>
                  <span>命中 / 开火：{{ liveStats.stats.shotsHit }} / {{ liveStats.stats.shotsFired }}</span>
                  <span>弱点 / 精防：{{ liveStats.stats.weakpointHits }} / {{ liveStats.stats.parries }}</span>
                  <span>体术处决：{{ liveStats.stats.meleeExecutions }}</span>
                  <span>击杀目标：{{ liveStats.stats.kills }}</span>
                </div>
                <button
                  type="button"
                  class="btn-primary"
                  data-testid="depth-combat-confirm-btn"
                  @click="confirmFinish"
                >
                  确认返回探索
                </button>
              </div>
            </div>
          </div>

          <aside class="depth-combat-aside">
            <div class="depth-combat-card">
              <h4>战中快捷医疗 [H]</h4>
              <div class="depth-combat-meds">
                <button
                  v-for="m in liveMedical"
                  :key="m.id"
                  type="button"
                  class="btn-mini primary"
                  :data-testid="`depth-combat-heal-${m.id}`"
                  @click="useMedical(m.id)"
                >
                  {{ m.name }} ×{{ m.count }} (+{{ m.healAmount }})
                </button>
                <span v-if="liveMedical.length === 0" class="depth-combat-muted">
                  暂无随身医疗补给
                </span>
              </div>
            </div>

            <div class="depth-combat-card">
              <h4>操作速查</h4>
              <ul class="depth-combat-keys">
                <li><strong>右键 / Shift</strong>：举枪缩圈（0.55s 稳瞄）</li>
                <li><strong>左键</strong>：开火（命中头部/膝盖/持械手破韧）</li>
                <li><strong>E</strong>：目标硬直且纵深 ≤55 时回旋踢 AoE</li>
                <li><strong>F</strong>：举刀格挡 / 青闪瞬间精防弹反</li>
                <li><strong>R / 1 / 2</strong>：换弹 / 切换手枪与霰弹枪</li>
                <li><strong>Q 或 Space + W</strong>：180° 急转身按住跑 3s 撤离</li>
              </ul>
            </div>

            <div class="depth-combat-card">
              <h4>战况记录</h4>
              <ul class="depth-combat-logs">
                <li v-for="(item, idx) in liveLogs" :key="idx">
                  <span class="log-t">[{{ item.time }}s]</span>
                  <strong>{{ item.tag }}</strong>：{{ item.text }}
                </li>
              </ul>
            </div>
          </aside>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.depth-combat-backdrop {
  position: fixed;
  inset: 0;
  z-index: 65;
  background: rgba(4, 7, 12, 0.9);
  display: grid;
  place-items: center;
  padding: 12px;
}

.depth-combat-shell {
  width: min(1240px, 98vw);
  max-height: 96vh;
  overflow: auto;
  background: #0b1019;
  border: 1px solid rgba(240, 110, 110, 0.45);
  border-radius: 10px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.depth-combat-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  border-bottom: 1px solid rgba(148, 173, 214, 0.2);
  padding-bottom: 8px;
}

.depth-combat-eyebrow {
  font-size: 10px;
  letter-spacing: 0.14em;
  color: var(--accent-danger);
}

.depth-combat-header h3 {
  margin: 2px 0 0;
  font-size: 17px;
}

.depth-combat-sub {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--text-muted);
}

.depth-combat-toggles {
  display: flex;
  gap: 14px;
  font-size: 12px;
}

.depth-combat-chk {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}

.depth-combat-main {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 260px;
  gap: 12px;
  align-items: start;
}

@media (max-width: 980px) {
  .depth-combat-main {
    grid-template-columns: 1fr;
  }
}

.depth-combat-stage-wrap {
  position: relative;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid rgba(148, 173, 214, 0.25);
  background: #06090f;
}

.depth-combat-canvas {
  display: block;
  width: 100%;
  height: auto;
  cursor: crosshair;
}

.depth-combat-overlay {
  position: absolute;
  inset: 0;
  background: rgba(6, 9, 15, 0.78);
  display: grid;
  place-items: center;
  padding: 16px;
}

.depth-combat-result-card {
  width: min(440px, 92%);
  background: #111827;
  border: 1px solid rgba(244, 203, 114, 0.55);
  border-radius: 10px;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  text-align: center;
}

.depth-combat-result-card h4 {
  margin: 0;
  font-size: 20px;
  color: var(--accent-amber);
}

.depth-combat-result-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px 12px;
  font-size: 12px;
  text-align: left;
  color: var(--text-main);
}

.depth-combat-aside {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.depth-combat-card {
  background: rgba(19, 26, 40, 0.92);
  border: 1px solid rgba(148, 173, 214, 0.18);
  border-radius: 8px;
  padding: 10px;
}

.depth-combat-card h4 {
  margin: 0 0 6px;
  font-size: 13px;
  color: var(--accent-amber);
}

.depth-combat-meds {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.depth-combat-keys,
.depth-combat-logs {
  margin: 0;
  padding-left: 16px;
  font-size: 11px;
  color: var(--text-muted);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.depth-combat-logs {
  padding-left: 0;
  list-style: none;
}

.log-t {
  color: var(--accent-cyan);
  margin-right: 4px;
}

.depth-combat-muted {
  font-size: 11px;
  color: var(--text-muted);
}
</style>
