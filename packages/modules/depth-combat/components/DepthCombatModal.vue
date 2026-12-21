<script setup lang="ts">
import BeltPanel from './BeltPanel.vue';
import { settleTrack,trackLoad } from '../engine/track-result';
import DuelPanel from './DuelPanel.vue';
import { createCombatInputHost } from '../adapter/input';
import { renderCombatFrame } from '../adapter/render';
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { resolveAsset, useGameStore } from '@core/stores/game';
import { useSettingsStore } from '@core/stores/settings';
import { DepthCombatEngine, type MatchStatus } from '../engine/combat-engine';
import { VIEWPORT } from '../engine/config';
import { DEPTH_COMBAT_MODULE_ID, type DepthCombatRequest } from '../hooks';
import { CorridorScene } from '../renderer/corridor-scene';
import { loadSpriteCollisionCatalog, parseSpriteCollisionCatalog } from '../renderer/sprite-collision';
import { WhiteboxRenderer } from '../renderer/whitebox-renderer';
import { collisionRaw } from '@combat-art';

const store = useGameStore();
const debugTrack=__RUINALIKE_TEST_HOOK__;
const settings = useSettingsStore();
const glHostEl = ref<HTMLDivElement | null>(null);
const canvasEl = ref<HTMLCanvasElement | null>(null);
const engineRef = shallowRef<DepthCombatEngine | null>(null);
const rendererRef = shallowRef<WhiteboxRenderer | null>(null);
const corridorRef = shallowRef<CorridorScene | null>(null);
const use3d = ref(false);

const isOpen = computed(() => store.activeInteraction?.channel === DEPTH_COMBAT_MODULE_ID);
const req = computed(() =>
  isOpen.value ? (store.activeInteraction?.payload as DepthCombatRequest | undefined) : undefined,
);

// The offline practice page owns an isolated request, never the campaign store.
const labEncounter = document.querySelector('meta[name="track-practice"]')
  ? Object.values(store.bundle.combat?.encounters ?? {}).find(enc => enc.track)
  : undefined;
const practiceData = document.querySelector<HTMLMetaElement>('meta[name="duel-practice"]')?.content;
const practice = practiceData
  ? JSON.parse(practiceData) as DepthCombatRequest['encounter']
  : undefined;
const training = shallowRef<DepthCombatRequest | undefined>(practice && {
  encounterId: practice.id, encounter: practice, playerHp: 100, maxHp: 100,
  knifeDurability: 100, hasBarrier: true, availableWeapons: ['pistol'],
  ammo: { pistol: { mag: 5, reserve: 0 }, shotgun: { mag: 0, reserve: 0 } },
  medicalItems: [{ id: 'kit', name: '急救药', healAmount: 40, count: 1 }],
  enemiesSnapshot: null,
});

const matchStatus = ref<MatchStatus>('PLAYING');
const showHitboxes = ref(false);
const litBillboards = ref(true);
const ps1Filter = ref(false);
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

const input = createCombatInputHost({
  getEngine: () => engineRef.value,
  getCanvas: () => canvasEl.value,
  isActive: () => isOpen.value && !req.value?.encounter.duel && !req.value?.encounter.track,
});
const updateMousePos = input.onMouseMove;
const onCanvasMouseDown = input.onMouseDown;

function stopLoop() {
  input.reset();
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
  renderCombatFrame(engine, renderer, corridorRef.value, dt);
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
    corridorRef.value?.dispose();
    corridorRef.value = null;
    if (!open || !payload || payload.encounter.duel || payload.encounter.track) {
      engineRef.value = null;
      rendererRef.value = null;
      return;
    }

    didAim.value = false;
    tutorialVisible.value = !isTutorialSeen();
    const combatCfg = store.bundle.combat;
    const isV2 = payload.encounter.runtimeProfile === 'v2';
    const parsedCollision = isV2 ? parseSpriteCollisionCatalog(collisionRaw) : undefined;
    const collisionCatalog = parsedCollision
      ? await loadSpriteCollisionCatalog(parsedCollision)
      : undefined;
    const engine = new DepthCombatEngine({
      wave: payload.encounter.wave,
      railIntro: payload.encounter.railIntro,
      tactical: payload.tactical,
      shoulderAim: isV2,
      enemiesSnapshot: payload.enemiesSnapshot,
      weapons: combatCfg?.weapons,
      archetypes: combatCfg?.archetypes,
      tuning: {
        ...combatCfg?.tuning,
        ...(isV2 ? payload.encounter.runtimeTuning : {}),
        alwaysAimTrackpad: settings.combatInputScheme === 'trackpad',
        showHitboxes: showHitboxes.value,
      },
      collisionCatalog,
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

    use3d.value = false;
    const host = glHostEl.value;
    if (host) {
      try {
        const corridor = new CorridorScene(host);
        corridor.setAccessibility({
          highContrast: settings.highContrast,
          colorBlindSafe: settings.colorBlindSafe,
        });
        corridor.setBillboardLit(litBillboards.value);
        corridor.setPs1Filter(ps1Filter.value);
        corridorRef.value = corridor;
        renderer.hasArt = id => corridor.hasArt(id);
        renderer.setEnvironmentMode('3d');
        use3d.value = true;
      } catch {
        corridorRef.value = null;
        renderer.setEnvironmentMode('2d');
      }
    }

    if (__RUINALIKE_TEST_HOOK__) {
      Object.assign(window, {
        __depthCombatActive: {
          getEngine: () => engineRef.value,
          step: (dt: number) => {
            engineRef.value?.update(dt);
            if (engineRef.value && rendererRef.value) {
              renderCombatFrame(engineRef.value, rendererRef.value, corridorRef.value, dt);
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
    input.reset();
    if (engineRef.value) engineRef.value.tuning.alwaysAimTrackpad = val === 'trackpad';
  },
);

watch(showHitboxes, (val) => {
  if (engineRef.value) engineRef.value.tuning.showHitboxes = val;
});

watch(litBillboards, (val) => {
  corridorRef.value?.setBillboardLit(val);
});

watch(ps1Filter, (val) => {
  corridorRef.value?.setPs1Filter(val);
});

watch(
  [() => settings.highContrast, () => settings.colorBlindSafe],
  ([highContrast, colorBlindSafe]) => {
    rendererRef.value?.setAccessibility({ highContrast, colorBlindSafe });
    corridorRef.value?.setAccessibility({ highContrast, colorBlindSafe });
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

const outcomeLabel = computed(() => {
  if (matchStatus.value === 'VICTORY') return '威胁已肃清 · 胜利';
  if (matchStatus.value === 'EVACUATED') return '成功撤离 · 敌伤保留';
  return '生命耗尽 · 倒地';
});

const outcomeShortLabel = computed(() => {
  if (matchStatus.value === 'VICTORY') return '威胁肃清';
  if (matchStatus.value === 'EVACUATED') return '撤离成功';
  return '生命耗尽';
});

const tutorialItems = computed(() => {
  void uiTick.value;
  const e = engineRef.value;
  const stats = e?.stats;
  const steps = [
    { key: 'aim', label: '按住 Shift 或右键稳瞄', done: didAim.value },
    { key: 'hit', label: '左键开火 · R 换弹', done: (stats?.shotsHit ?? 0) > 0 },
  ];
  return steps;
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
  input.install();
});

onUnmounted(() => {
  input.dispose();
  stopLoop();
  corridorRef.value?.dispose();
  corridorRef.value = null;
  if (resultTimer !== undefined) {
    window.clearTimeout(resultTimer);
    resultTimer = undefined;
  }
});
</script>

<template>
  <Teleport to="body">
    <BeltPanel v-if="labEncounter && store.bundle.gridCase" :enc="labEncounter" :catalog="store.bundle.gridCase" />
    <div v-else-if="req?.report" class="track-report" data-testid="track-report">
      <article>
        <small>{{req.encounter.name}}　 /　 战损清单</small>
        <h2>{{ {victory:'威胁已清除',defeated:'重伤倒地',evacuated:'已脱离战斗'}[req.report.outcome] }}</h2>
        <p>生命 {{req.playerHp}} → {{req.report.nextHp}}　·　刀具消耗 {{req.report.stats.knifeSpent}}　·　防御刀剩余 {{req.report.nextKnifeDurability}}</p>
        <p>手枪弹 −{{req.report.stats.pistolShots}}　余 {{req.report.nextAmmo.pistol.mag+req.report.nextAmmo.pistol.reserve}}　·　霰弹 −{{req.report.stats.shotgunShots}}　余 {{req.report.nextAmmo.shotgun.mag+req.report.nextAmmo.shotgun.reserve}}</p>
        <p>用药 {{req.report.stats.healsUsed}}　·　格挡 {{req.report.stats.blocks}}（完美 {{req.report.stats.parries}}）　·　处决 {{req.report.stats.meleeExecutions}}　·　打断 {{req.report.summary.interrupts}}　·　用时 {{(req.report.summary.elapsed/1000).toFixed(1)}}s</p>
        <p v-if="req.report.summary.activations"><small>配件触发次数</small>　精准 {{req.report.summary.activations.precision}}　·　截击 {{req.report.summary.activations.interrupt}}　·　耐用刀柄 {{req.report.summary.activations.guard}}</p>
        <p v-if="req.report.outcome==='evacuated'">残敌 {{req.report.remainingEnemies.map(e=>e.uid+' · '+e.hp+' HP').join(' / ')}}</p>

        <button data-testid="track-close" @click="store.resolveModuleInteraction(true)">返回现场</button>
      </article>
    </div>
    <BeltPanel v-else-if="req?.encounter.track && store.bundle.gridCase" :enc="req.encounter" :catalog="store.bundle.gridCase"
      :load="trackLoad(req)" :initial="req.layout" :supplied="req.suppliesReceived" :debug="debugTrack"
      @finish="store.resolveModuleInteraction(settleTrack($event,req!))" />
    <DuelPanel v-else-if="training" :key="training.receipt ? 'score' : 'practice'" :req="training" practice
      @finish="training = { ...training, receipt: $event }" />
    <DuelPanel v-else-if="req?.encounter.duel" :key="req.receipt ? 'bill' : 'fight'" :req="req" :backdrop="resolveAsset(req.encounter.backdrop ?? '')" @finish="store.resolveModuleInteraction($event ?? true)" />
    <div
      v-else-if="isOpen && req"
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
            <template v-if="use3d">
              <div data-testid="depth-combat-3d">
                <label class="depth-combat-chk">
                  <input v-model="litBillboards" type="checkbox" data-testid="depth-combat-lit-toggle" />
                  <span>纸片受光</span>
                </label>
                <label class="depth-combat-chk">
                  <input v-model="ps1Filter" type="checkbox" data-testid="depth-combat-ps1-toggle" />
                  <span>PS1 滤镜</span>
                </label>
              </div>
            </template>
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
          <div class="depth-combat-stage-wrap" @contextmenu.prevent.stop>
            <div
              ref="glHostEl"
              class="depth-combat-gl"
              :class="{ pixelated: ps1Filter }"
              data-testid="depth-combat-gl"
            />
            <div v-if="use3d && ps1Filter" class="depth-combat-crt" aria-hidden="true" />
            <canvas
              ref="canvasEl"
              :width="VIEWPORT.width"
              :height="VIEWPORT.height"
              class="depth-combat-canvas"
              data-testid="depth-combat-canvas"
              @mousemove="updateMousePos"
              @mousedown.prevent.stop="onCanvasMouseDown"
              @contextmenu.prevent.stop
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
                <p v-if="matchStatus === 'DEFEATED'">{{ engineRef?.logs.find(entry => entry.tag === '阵亡')?.text }}</p>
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
                  <strong>Shift / 右键</strong>：举枪缩圈（{{ engineRef?.getEffectiveFocusTimeSec().toFixed(2) }}s 稳瞄）{{
                    settings.combatInputScheme === 'trackpad' ? ' · 触控板方案常驻举枪' : ''
                  }}
                </li>
                <li><strong>左键</strong>：开火（命中头部/膝盖/持械手破韧）</li>
                <li><strong>E</strong>：目标硬直且纵深 ≤55 时回旋踢 AoE</li>
                <li><strong>F</strong>：举刀格挡 / 青闪瞬间精防弹反</li>
                <li><strong>R / 1 / 2</strong>：换弹 / 切换手枪与霰弹枪</li>
                <li><strong>A/D</strong> 横移 · 方向 + Space 闪避红光 · C 路障</li>
                <li><strong>Q</strong>：转身后按住 W 跑向出口</li>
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
.track-report{position:fixed;z-index:10010;inset:0;display:grid;place-items:center;background:#070e11ee;color:#e8ede9;font:16px/1.6 system-ui}
.track-report article{background:#152227;border:1px solid #4a6668;padding:36px;max-width:95vw}
.track-report small{color:#edcb8d}
.track-report button{border:0;padding:12px 24px;color:#10241d;background:#addeca;cursor:pointer}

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

.depth-combat-gl {
  position: absolute;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  transform-origin: 50% 50%;
  will-change: transform;
  pointer-events: none;
}

.depth-combat-gl.pixelated canvas {
  image-rendering: pixelated;
  image-rendering: crisp-edges;
}

.depth-combat-crt {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  background: repeating-linear-gradient(
    0deg,
    rgba(0, 0, 0, 0.22) 0px,
    rgba(0, 0, 0, 0.22) 1px,
    transparent 1px,
    transparent 3px
  );
}

.depth-combat-canvas {
  position: relative;
  z-index: 2;
  display: block;
  width: 100%;
  height: auto;
  cursor: crosshair;
}

.depth-combat-overlay {
  position: absolute;
  inset: 0;
  z-index: 3;
  background: rgba(6, 9, 15, 0.78);
  display: grid;
  place-items: center;
  padding: 16px;
}

.depth-combat-outcome-flash {
  position: absolute;
  inset: 0;
  z-index: 3;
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

.depth-combat-aside { max-height: calc(96vh - 166px); overflow: auto; }
.depth-combat-main { grid-template-columns: minmax(0, 1fr) clamp(210px, 21vw, 270px); }
.depth-combat-stage-wrap { width: min(100%, calc((96vh - 155px) * 1.655)); justify-self: center; }
.depth-combat-shell { width: min(1240px, 97vw); }
.depth-combat-keys, .depth-combat-logs, .depth-combat-sub { font-size: calc(12px * var(--ui-scale, 1)); }
.depth-combat-canvas { cursor: none; }
@media (max-height: 680px) {
  .depth-combat-shell { padding: 8px; gap: 6px; }
  .depth-combat-eyebrow { display: none; }
  .depth-combat-overlay { overflow: auto; place-items: safe center; }
}
</style>
