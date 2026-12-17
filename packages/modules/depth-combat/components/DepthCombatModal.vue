<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { resolveAsset, useGameStore } from '@core/stores/game';
import { useSettingsStore } from '@core/stores/settings';
import { DepthCombatEngine, type MatchStatus } from '../engine/combat-engine';
import { VIEWPORT } from '../engine/config';
import { DEPTH_COMBAT_MODULE_ID, type DepthCombatRequest } from '../hooks';
import { WhiteboxRenderer } from '../renderer/whitebox-renderer';

const store = useGameStore();
const settings = useSettingsStore();
const canvasEl = ref<HTMLCanvasElement | null>(null);
const engineRef = shallowRef<DepthCombatEngine | null>(null);
const rendererRef = shallowRef<WhiteboxRenderer | null>(null);

const isOpen = computed(() => store.activeInteraction?.channel === DEPTH_COMBAT_MODULE_ID);
const req = computed(() =>
  isOpen.value ? (store.activeInteraction?.payload as DepthCombatRequest | undefined) : undefined,
);

const matchStatus = ref<MatchStatus>('PLAYING');
const showHitboxes = ref(false);
const uiTick = ref(0);
const resultReveal = ref(false);
const tutorialVisible = ref(false);
const didAim = ref(false);
let rafId: number | null = null;
let lastFrameMs = 0;
let resultTimer: number | undefined;
const TUTORIAL_STORAGE_KEY = 'ruinalike-lite:tutorial:depth-combat:v1';

function isTutorialSeen(): boolean {
  try {
    return window.localStorage.getItem(TUTORIAL_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function markTutorialSeen(): void {
  try {
    window.localStorage.setItem(TUTORIAL_STORAGE_KEY, '1');
  } catch {
    /* ignore storage restrictions */
  }
}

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
  if (engine.player.focus >= 0.9) didAim.value = true;
  renderer.render(engine);
  matchStatus.value = engine.matchStatus;
  uiTick.value = (uiTick.value + 1) % 100000;
  if (tutorialVisible.value && tutorialItems.value.every((item) => item.done)) {
    finishTutorial();
  }
  rafId = window.requestAnimationFrame(tick);
}

watch(
  [isOpen, req],
  async ([open, payload]) => {
    stopLoop();
    if (resultTimer !== undefined) {
      window.clearTimeout(resultTimer);
      resultTimer = undefined;
    }
    resultReveal.value = false;
    if (!open || !payload) {
      engineRef.value = null;
      rendererRef.value = null;
      return;
    }

    didAim.value = false;
    tutorialVisible.value = !isTutorialSeen();
    const combatCfg = store.bundle.combat;
    const engine = new DepthCombatEngine({
      wave: payload.encounter.wave,
      enemiesSnapshot: payload.enemiesSnapshot,
      weapons: combatCfg?.weapons,
      archetypes: combatCfg?.archetypes,
      tuning: {
        ...combatCfg?.tuning,
        alwaysAimTrackpad: settings.combatInputScheme === 'trackpad',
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
    renderer.setAccessibility({
      highContrast: settings.highContrast,
      colorBlindSafe: settings.colorBlindSafe,
    });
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

watch(
  () => settings.combatInputScheme,
  (val) => {
    if (engineRef.value) engineRef.value.tuning.alwaysAimTrackpad = val === 'trackpad';
  },
);

watch(showHitboxes, (val) => {
  if (engineRef.value) engineRef.value.tuning.showHitboxes = val;
});

watch(
  [() => settings.highContrast, () => settings.colorBlindSafe],
  ([highContrast, colorBlindSafe]) => {
    rendererRef.value?.setAccessibility({ highContrast, colorBlindSafe });
  },
);

watch(matchStatus, (status) => {
  if (resultTimer !== undefined) {
    window.clearTimeout(resultTimer);
    resultTimer = undefined;
  }
  if (status === 'PLAYING') {
    resultReveal.value = false;
    return;
  }
  resultReveal.value = false;
  const delay = settings.effectiveReducedMotion ? 120 : 700;
  resultTimer = window.setTimeout(() => {
    resultTimer = undefined;
    resultReveal.value = true;
  }, delay);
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

const outcomeShortLabel = computed(() => {
  if (matchStatus.value === 'VICTORY') return '威胁肃清';
  if (matchStatus.value === 'EVACUATED') return '撤离成功';
  return '防线崩溃';
});

const tutorialItems = computed(() => {
  void uiTick.value;
  const e = engineRef.value;
  const stats = e?.stats;
  return [
    { key: 'aim', label: '举枪稳瞄', done: didAim.value },
    { key: 'hit', label: '开火命中', done: (stats?.shotsHit ?? 0) > 0 },
    {
      key: 'parry',
      label: '格挡 / 精防',
      done: (stats?.parries ?? 0) + (stats?.blocks ?? 0) > 0,
    },
    { key: 'melee', label: '破韧处决', done: (stats?.meleeExecutions ?? 0) > 0 },
    {
      key: 'turn',
      label: '转身撤离',
      done: e?.player.facing === 'BACK' || e?.matchStatus === 'EVACUATED',
    },
  ];
});

function finishTutorial() {
  if (!tutorialVisible.value) return;
  tutorialVisible.value = false;
  markTutorialSeen();
}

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
  if (resultTimer !== undefined) {
    window.clearTimeout(resultTimer);
    resultTimer = undefined;
  }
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
            <div class="depth-combat-scheme" role="group" aria-label="战斗输入方案">
              <span class="depth-combat-scheme-label">输入方案</span>
              <button
                type="button"
                class="btn-mini"
                :class="{ active: settings.combatInputScheme === 'mouse' }"
                data-testid="depth-combat-scheme-mouse"
                @click="settings.combatInputScheme = 'mouse'"
              >
                键鼠
              </button>
              <button
                type="button"
                class="btn-mini"
                :class="{ active: settings.combatInputScheme === 'trackpad' }"
                data-testid="depth-combat-scheme-trackpad"
                @click="settings.combatInputScheme = 'trackpad'"
              >
                触控板
              </button>
            </div>
            <label class="depth-combat-chk">
              <input v-model="showHitboxes" type="checkbox" />
              <span>显示部位判定框</span>
            </label>
          </div>
        </header>

        <div v-if="tutorialVisible" class="depth-combat-tutorial" data-testid="depth-combat-tutorial">
          <strong class="depth-combat-tutorial-title">首次交战指引</strong>
          <span
            v-for="step in tutorialItems"
            :key="step.key"
            class="depth-combat-tutorial-step"
            :class="{ done: step.done }"
          >
            {{ step.done ? '✓' : '○' }} {{ step.label }}
          </span>
          <button
            type="button"
            class="btn-mini"
            data-testid="depth-combat-tutorial-skip"
            @click="finishTutorial"
          >
            跳过引导
          </button>
        </div>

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
              v-if="matchStatus !== 'PLAYING' && !resultReveal"
              class="depth-combat-outcome-flash"
              :data-outcome="liveStats?.outcome ?? 'defeated'"
              data-testid="depth-combat-outcome-flash"
            >
              <span>{{ outcomeShortLabel }}</span>
            </div>

            <div
              v-if="matchStatus !== 'PLAYING' && resultReveal && liveStats"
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
                <li>
                  <strong>右键 / Shift</strong>：举枪缩圈（0.55s 稳瞄）{{
                    settings.combatInputScheme === 'trackpad' ? ' · 触控板方案常驻举枪' : ''
                  }}
                </li>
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
  align-items: center;
  flex-wrap: wrap;
  gap: 14px;
  font-size: 12px;
}

.depth-combat-scheme {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.depth-combat-scheme-label {
  color: var(--text-muted);
}

.depth-combat-scheme .btn-mini.active {
  border-color: var(--accent-amber);
  color: var(--accent-amber);
  background: rgba(244, 203, 114, 0.14);
}

.depth-combat-tutorial {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid rgba(111, 227, 242, 0.35);
  background: rgba(12, 30, 42, 0.78);
  font-size: 12px;
}

.depth-combat-tutorial-title {
  color: var(--accent-cyan);
  letter-spacing: 0.04em;
}

.depth-combat-tutorial-step {
  color: var(--text-muted);
}

.depth-combat-tutorial-step.done {
  color: var(--accent-emerald);
  font-weight: 600;
}

.depth-combat-tutorial .btn-mini {
  margin-left: auto;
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

.depth-combat-outcome-flash {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  pointer-events: none;
  background: radial-gradient(circle at 50% 45%, rgba(244, 203, 114, 0.2), rgba(6, 9, 15, 0.25) 70%);
  animation: depthCombatOutcomePop 620ms ease-out both;
}

.depth-combat-outcome-flash[data-outcome='victory'] {
  background: radial-gradient(circle at 50% 45%, rgba(244, 203, 114, 0.26), rgba(6, 9, 15, 0.28) 72%);
}

.depth-combat-outcome-flash[data-outcome='evacuated'] {
  background: radial-gradient(circle at 50% 45%, rgba(52, 211, 153, 0.24), rgba(6, 9, 15, 0.28) 72%);
}

.depth-combat-outcome-flash[data-outcome='defeated'] {
  background: radial-gradient(circle at 50% 45%, rgba(239, 68, 68, 0.28), rgba(6, 9, 15, 0.34) 72%);
}

.depth-combat-outcome-flash span {
  font-size: clamp(26px, 4vw, 44px);
  font-weight: 800;
  letter-spacing: 0.16em;
  color: #fff7e6;
  text-shadow: 0 4px 18px rgba(0, 0, 0, 0.8);
  animation: depthCombatOutcomeText 620ms ease-out both;
}

@keyframes depthCombatOutcomePop {
  0% {
    opacity: 0;
  }
  18% {
    opacity: 1;
  }
  100% {
    opacity: 0.92;
  }
}

@keyframes depthCombatOutcomeText {
  0% {
    transform: scale(0.82);
    opacity: 0;
  }
  35% {
    transform: scale(1.06);
    opacity: 1;
  }
  100% {
    transform: scale(1);
    opacity: 1;
  }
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
  animation: depthCombatCardPop 180ms ease-out;
}

@keyframes depthCombatCardPop {
  from {
    transform: scale(0.96);
  }
  to {
    transform: scale(1);
  }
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
