<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import art from '@combat-art';
import type { HudIntent, HudSnapshot } from '../../packages/modules/depth-combat/hud';
import { labels, type Part } from '../../packages/modules/depth-combat/engine/track';
import HudItemIcon from './HudItemIcon.vue';
import {
  StrikeTracker,
  buildCaseItemLayouts,
  clamp,
  defenseResultText,
  distanceBandHint,
  formatSeconds,
  isUnknownEnemy,
  layoutPartButtons,
  partAnchor,
  projectEnemy,
  resolveEnemyVisual,
  resolveWeaponVisual,
  windupRatio,
  windupTone,
  type CaseItemCategory,
  type HudEnemy,
  type PartButtonLayout,
} from './hudProjection';
import './hud-view.css';

const props = withDefaults(
  defineProps<{ state: HudSnapshot; backdrop?: 'ps2' | 'realistic' }>(),
  { backdrop: 'ps2' },
);
const emit = defineEmits<{ intent: [HudIntent] }>();

const backdropMode = computed(() => props.backdrop);
const isPs2 = computed(() => backdropMode.value !== 'realistic');

const stageEl = ref<HTMLElement | null>(null);
const stageSize = ref({ width: 1180, height: 580 });
const lightPos = ref({ x: 0.5, y: 0.45 });
const hoverTarget = ref<{ enemy: string; part?: Part } | null>(null);
const selectedCaseUid = ref('');
const reducedMotion = ref(false);
let withdrawCaptured = false;
let resizeObserver: ResizeObserver | null = null;

const tracker = new StrikeTracker();
const activeStrikes = computed(() => tracker.sync(props.state));

watch(
  () => props.state.outcome,
  (outcome, prev) => {
    if (!outcome && prev) tracker.reset();
  },
);

const stageAspect = computed(() =>
  stageSize.value.height > 0 ? stageSize.value.width / stageSize.value.height : 2.0,
);

const spriteUrls: Record<'default' | 'brute', string> = {
  default: art.default,
  brute: art.brute,
};
const handsUrl = (art as Record<string, string>).hands ?? '';
const backdropUrl = computed(() => {
  const map = art as Record<string, string>;
  return isPs2.value ? (map.corridorPs2 ?? '') : (map.corridorRealistic ?? '');
});

const livingEnemies = computed(() => props.state.enemies);

const projectedList = computed(() => {
  const total = livingEnemies.value.length;
  return livingEnemies.value.map((enemy, index) =>
    projectEnemy(enemy, index, total, stageAspect.value, reducedMotion.value),
  );
});

const projectedMap = computed(() => {
  const map = new Map<string, (typeof projectedList.value)[number]>();
  for (const item of projectedList.value) map.set(item.uid, item);
  return map;
});

const partLayouts = computed<PartButtonLayout[]>(() =>
  layoutPartButtons(
    livingEnemies.value,
    projectedMap.value,
    stageSize.value.width,
    stageSize.value.height,
  ),
);

const partLayoutMap = computed(() => {
  const map = new Map<string, PartButtonLayout>();
  for (const item of partLayouts.value) map.set(item.key, item);
  return map;
});

const focusedEnemyUid = computed(
  () => hoverTarget.value?.enemy ?? props.state.preselected?.enemy ?? null,
);

const hpPct = computed(() =>
  props.state.maxHp > 0 ? clamp((props.state.hp / props.state.maxHp) * 100, 0, 100) : 0,
);
const staminaPct = computed(() =>
  props.state.maxStamina > 0
    ? clamp((props.state.stamina / props.state.maxStamina) * 100, 0, 100)
    : 0,
);
const isLowHp = computed(() => hpPct.value <= 35);
const ecgTone = computed<'fine' | 'caution' | 'danger'>(() => {
  if (hpPct.value <= 35) return 'danger';
  if (hpPct.value <= 60) return 'caution';
  return 'fine';
});

const maxThreatTone = computed<'idle' | 'warm' | 'hot' | 'critical'>(() => {
  if (props.state.paused || props.state.outcome) return 'idle';
  let rank = 0;
  for (const enemy of livingEnemies.value) {
    const tone = windupTone(enemy);
    if (tone === 'critical') rank = Math.max(rank, 3);
    else if (tone === 'hot') rank = Math.max(rank, 2);
    else if (tone === 'warm') rank = Math.max(rank, 1);
  }
  return (['idle', 'warm', 'hot', 'critical'] as const)[rank];
});

const urgentEnemy = computed(() => {
  if (props.state.paused || props.state.outcome) return null;
  let best: HudEnemy | null = null;
  let bestScore = 0;
  for (const enemy of livingEnemies.value) {
    if (enemy.charge <= 0 || enemy.defended) continue;
    const ratio = windupRatio(enemy);
    const score = ratio + (enemy.pursuing ? 0.5 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = enemy;
    }
  }
  return best;
});

const recentInjury = computed(() =>
  !props.state.paused &&
  activeStrikes.value.some((item) => item.strike.kind === 'hurt' && item.strike.hp > 0 && item.age < 380),
);

const weaponVisual = computed(() =>
  props.state.weapon ? resolveWeaponVisual(props.state.weapon) : null,
);

const weaponRecentShot = computed(() => {
  const uid = props.state.weapon?.uid;
  if (!uid) return null;
  return activeStrikes.value.find(
    (item) =>
      item.strike.weapon === uid &&
      item.strike.kind !== 'hurt' &&
      item.age < 320,
  );
});

const weaponProgressPct = computed(() => {
  const w = props.state.weapon;
  if (!w) return 0;
  if (w.draw > 0) return clamp((1 - w.draw / Math.max(1, 350)) * 100, 0, 100);
  if (w.cooldown <= 0) return 100;
  return clamp(((w.cooldown - w.remaining) / w.cooldown) * 100, 0, 100);
});

const isWeaponEmpty = computed(() => props.state.weapon?.ammo === 0);
const isWeaponReady = computed(() => {
  const w = props.state.weapon;
  if (!w) return false;
  return w.ammo !== 0 && w.draw <= 0 && w.remaining <= 0 && w.status === '就绪';
});

/** Only show a leader line for the active hovered or preselected part (zero cobweb noise). */
const activeLeader = computed(() => {
  const pre = props.state.preselected;
  const hov = hoverTarget.value;
  const key = hov?.part
    ? `${hov.enemy}-${hov.part}`
    : pre
      ? `${pre.enemy}-${pre.part}`
      : null;
  if (!key) return null;
  const item = partLayoutMap.value.get(key);
  if (!item) return null;
  return {
    x1: item.x * stageSize.value.width,
    y1: item.y * stageSize.value.height,
    x2: item.anchorX * stageSize.value.width,
    y2: item.anchorY * stageSize.value.height,
  };
});

const laserLine = computed(() => {
  const wv = weaponVisual.value;
  if (!wv || wv.kind === 'knife' || props.state.paused || props.state.outcome) return null;
  const pre = props.state.preselected;
  const hov = hoverTarget.value;
  const key = pre ? `${pre.enemy}-${pre.part}` : hov?.part ? `${hov.enemy}-${hov.part}` : null;
  if (!key) return null;
  const target = partLayoutMap.value.get(key);
  if (!target) return null;
  return {
    x1: wv.muzzleX * stageSize.value.width,
    y1: wv.muzzleY * stageSize.value.height,
    x2: target.anchorX * stageSize.value.width,
    y2: target.anchorY * stageSize.value.height,
  };
});

const gripStyle = computed(() => {
  const w = props.state.weapon;
  const wv = weaponVisual.value;
  if (!handsUrl || !w || !wv) return null;
  const guarding = props.state.guardRemaining > 0;
  const shot = weaponRecentShot.value;
  const recoilT = !reducedMotion.value && shot ? 1 - clamp(shot.age / 320, 0, 1) : 0;
  const lowerPct =
    (w.draw > 0 ? 14 : 0) +
    (props.state.withdrawing ? 24 : 0) +
    (w.ammo === 0 ? 10 : 0) +
    recoilT * 5;
  const rotateDeg = guarding
    ? -18
    : recoilT * (wv.kind === 'spread' ? 12 : wv.kind === 'knife' ? 24 : 8);
  return {
    backgroundImage: `url(${handsUrl})`,
    left: `${wv.x * 100}%`,
    width: `${wv.width * 100}%`,
    transform: guarding
      ? undefined
      : `translate(-50%, ${lowerPct}%) rotate(${rotateDeg}deg)`,
  };
});

const pct = (n: number) => `${(n * 100).toFixed(2)}%`;

function isHoveredPart(enemyUid: string, part: Part): boolean {
  return hoverTarget.value?.enemy === enemyUid && hoverTarget.value?.part === part;
}

function isPreselectedPart(enemyUid: string, part: Part): boolean {
  return (
    props.state.preselected?.enemy === enemyUid &&
    props.state.preselected?.part === part
  );
}

function enemyHasRecentHit(enemyUid: string): boolean {
  return activeStrikes.value.some(
    (item) =>
      item.strike.enemy === enemyUid &&
      item.strike.kind !== 'hurt' &&
      item.age < 260,
  );
}

function enemyVisual(enemy: HudEnemy) {
  return resolveEnemyVisual(enemy, enemyHasRecentHit(enemy.uid));
}

function enemyActorStyle(enemy: HudEnemy) {
  const p = projectedMap.value.get(enemy.uid);
  const v = enemyVisual(enemy);
  if (!p) return {};
  const hitFlash = !reducedMotion.value && enemyHasRecentHit(enemy.uid);
  return {
    left: pct(p.x),
    top: pct(p.y),
    height: pct(p.height),
    zIndex: p.zIndex,
    backgroundImage: `url(${spriteUrls[v.sheet]})`,
    backgroundPosition: `${v.pose * 25}% bottom`,
    filter: hitFlash ? 'brightness(1.85) contrast(1.15)' : undefined,
  };
}

function enemyBadgeStyle(enemy: HudEnemy) {
  const p = projectedMap.value.get(enemy.uid);
  if (!p) return {};
  return {
    left: pct(clamp(p.baseX, 0.16, 0.84)),
    top: pct(clamp(p.headY - 0.015, 0.18, 0.62)),
    zIndex: 96 + Math.round(p.zIndex / 30),
  };
}

function unknownMarkStyle(enemy: HudEnemy) {
  const p = projectedMap.value.get(enemy.uid);
  if (!p) return {};
  return {
    left: pct(p.x),
    top: pct(p.y + p.height * 0.44),
  };
}

function executeBtnStyle(enemy: HudEnemy) {
  const p = projectedMap.value.get(enemy.uid);
  if (!p) return {};
  return {
    left: pct(clamp(p.x, 0.18, 0.82)),
    top: pct(clamp(p.footY - 0.09, 0.56, 0.84)),
  };
}

function enemyPartsForLayout(enemyUid: string) {
  return partLayouts.value.filter((item) => item.enemy === enemyUid);
}

function tracerCoords(strike: (typeof activeStrikes.value)[number]['strike']) {
  const enemy = livingEnemies.value.find((e) => e.uid === strike.enemy);
  const p = enemy ? projectedMap.value.get(enemy.uid) : undefined;
  const wv = weaponVisual.value;
  if (!p || !wv) return null;
  const partObj = enemy?.parts.find((item) => item.part === strike.part);
  const target = partObj
    ? partAnchor(p, partObj)
    : { x: p.x, y: p.y + p.height * 0.42 };
  return {
    x1: wv.muzzleX * stageSize.value.width,
    y1: wv.muzzleY * stageSize.value.height,
    x2: target.x * stageSize.value.width,
    y2: target.y * stageSize.value.height,
  };
}

function strikePoint(strike: (typeof activeStrikes.value)[number]['strike']) {
  const enemy = livingEnemies.value.find((e) => e.uid === strike.enemy);
  const p = enemy ? projectedMap.value.get(enemy.uid) : undefined;
  if (!p) return { x: 0.5, y: 0.48 };
  const partObj = enemy?.parts.find((item) => item.part === strike.part);
  if (!partObj) return { x: p.x, y: p.y + p.height * 0.4 };
  return partAnchor(p, partObj);
}

function onStagePointerMove(event: PointerEvent) {
  if (!stageEl.value || reducedMotion.value) return;
  const rect = stageEl.value.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  lightPos.value = {
    x: clamp((event.clientX - rect.left) / rect.width, 0.14, 0.86),
    y: clamp((event.clientY - rect.top) / rect.height, 0.14, 0.86),
  };
}

function onAim(enemy: string, part: Part) {
  if (props.state.paused || props.state.outcome) return;
  emit('intent', { type: 'aim', enemy, part });
}

function onContextCancel() {
  if (props.state.paused || props.state.outcome) return;
  emit('intent', { type: 'cancel' });
}

function startWithdraw(event: PointerEvent) {
  if (!props.state.canWithdraw) return;
  const el = event.currentTarget as HTMLElement | null;
  if (el?.setPointerCapture) {
    try {
      el.setPointerCapture(event.pointerId);
    } catch {
      /* ignore synthetic capture failure */
    }
  }
  withdrawCaptured = true;
  emit('intent', { type: 'withdraw' });
}

function endWithdraw() {
  if (!withdrawCaptured && !props.state.withdrawing) return;
  withdrawCaptured = false;
  emit('intent', { type: 'release' });
}

/* ---------- Multi-Cell 7x5 Attache Case ---------- */
const caseLayout = computed(() => buildCaseItemLayouts(props.state));
const caseBgCells = computed(() => props.state.board.cols * props.state.board.rows);
const occupiedCells = computed(() => {
  const seen = new Set<string>();
  for (const item of props.state.board.items) {
    for (const c of item.cells) seen.add(`${c.x},${c.y}`);
  }
  return seen.size;
});

watch(
  () => [props.state.paused, caseLayout.value.items] as const,
  ([paused, items]) => {
    if (!paused) return;
    if (selectedCaseUid.value && items.some((i) => i.uid === selectedCaseUid.value)) return;
    const preferred =
      items.find((i) => i.isActiveWeapon) ??
      items.find((i) => i.bindable && !i.consumed) ??
      items[0];
    selectedCaseUid.value = preferred?.uid ?? '';
  },
  { immediate: true },
);

const selectedCaseItem = computed(() =>
  caseLayout.value.items.find((i) => i.uid === selectedCaseUid.value) ?? null,
);

const categoryLabels: Record<CaseItemCategory, string> = {
  weapon: '主武器',
  blade: '近战刀刃',
  medical: '医疗补给',
  attachment: '改装机芯',
  tactical: '战术道具',
  ammo: '弹药补给',
  other: '物资',
};

const guardStatusText = computed(() => {
  if (props.state.guardRemaining > 0) return '格挡中';
  if (props.state.guardRecovery > 0) return formatSeconds(props.state.guardRecovery);
  if (!props.state.blade) return '徒手';
  if (props.state.knife <= 0) return '已损';
  return `${props.state.knife}`;
});

const activeBladeName = computed(() => {
  if (!props.state.blade) return '短刀';
  return (
    props.state.board.items.find((i) => i.uid === props.state.blade)?.name ?? '短刀'
  );
});

const outcomeMeta = computed(() => {
  if (props.state.outcome === 'victory')
    return { title: '威胁已清除', desc: '区域暂时安全，可查看战果或重新部署。' };
  if (props.state.outcome === 'evacuated')
    return { title: '已脱离接触', desc: '成功撤出战斗走廊。' };
  if (props.state.outcome === 'defeated')
    return { title: '重伤倒地', desc: '生命耗尽，请重新部署。' };
  return null;
});

function partNames(enemy: HudEnemy) {
  return enemy.parts.map((p) => labels[p.part]).join('/');
}

function updateStageSize() {
  if (!stageEl.value) return;
  const rect = stageEl.value.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    stageSize.value = { width: rect.width, height: rect.height };
  }
}

watch(
  () => props.state.paused,
  (paused) => {
    if (!paused) requestAnimationFrame(() => updateStageSize());
  },
);

onMounted(() => {
  reducedMotion.value =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  updateStageSize();
  if (typeof ResizeObserver !== 'undefined' && stageEl.value) {
    resizeObserver = new ResizeObserver(() => updateStageSize());
    resizeObserver.observe(stageEl.value);
  }
});

onUnmounted(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
});
</script>

<template>
  <section
    class="hud-shell"
    :class="{
      'is-ps2': isPs2,
      'is-realistic': !isPs2,
      'is-warn': maxThreatTone === 'hot',
      'is-critical': maxThreatTone === 'critical',
      'is-injured': recentInjury,
    }"
    @contextmenu.prevent="onContextCancel"
  >
    <!-- Floating Corner Survival HUD (No Bulky Top Web Header) -->
    <div class="hud-top-overlay">
      <div class="hud-vitals-float" :class="{ 'is-low': isLowHp, [`ecg-${ecgTone}`]: true }">
        <div class="hud-ecg" aria-hidden="true">
          <svg viewBox="0 0 64 22" preserveAspectRatio="none">
            <polyline
              points="0,12 10,12 14,9 18,12 23,12 26,17 30,2 34,20 38,11 43,11 47,7 51,12 64,12"
            />
          </svg>
        </div>
        <div class="hud-vitals-bars">
          <div class="hud-vital-row">
            <span>HP</span>
            <div class="hud-bar hp" role="progressbar" :aria-valuenow="state.hp" aria-valuemin="0" :aria-valuemax="state.maxHp">
              <i :style="{ width: hpPct + '%' }" />
            </div>
            <b>{{ state.hp }}</b>
          </div>
          <div class="hud-vital-row">
            <span>STA</span>
            <div class="hud-bar stamina" role="progressbar" :aria-valuenow="Math.floor(state.stamina)" aria-valuemin="0" :aria-valuemax="state.maxStamina">
              <i :style="{ width: staminaPct + '%' }" />
            </div>
            <b>{{ Math.floor(state.stamina) }}</b>
          </div>
        </div>
        <span class="hud-ctrl-pill" title="武器控制点数">控制 {{ state.used }}/{{ state.capacity }}</span>
      </div>

      <div class="hud-top-center">
        <div v-if="urgentEnemy" class="hud-threat-banner is-alert">
          <strong>{{ urgentEnemy.uid }} {{ urgentEnemy.pursuing ? '狂暴逼近' : '即将命中' }}</strong>
          <span>{{ formatSeconds(urgentEnemy.windup - urgentEnemy.charge) }}</span>
          <em class="hud-parry-key">空格 弹反</em>
        </div>
        <div v-else-if="state.guardRemaining > 0" class="hud-threat-banner is-guard">
          <strong>格挡姿态</strong>
          <span>{{ formatSeconds(state.guardRemaining) }}</span>
        </div>
        <div v-else-if="state.preselected" class="hud-threat-banner is-preselect">
          <strong>预选 {{ state.preselected.enemy }} · {{ labels[state.preselected.part] }}</strong>
          <span>右键取消</span>
        </div>
      </div>

      <button
        type="button"
        class="hud-case-btn"
        :class="{ 'is-paused': state.paused }"
        @click="emit('intent', { type: 'pause' })"
      >
        <span class="hud-key">TAB</span>
        {{ state.paused ? '返回战斗' : '手提箱' }}
      </button>
    </div>

    <!-- Paused 7x5 True Multi-Cell Interactive Attache Case -->
    <div v-if="state.paused" class="hud-pause" role="dialog" aria-label="战术暂停 · 手提箱">
      <div class="hud-case-pane">
        <div class="hud-case-head">
          <h2>手提箱 · {{ state.board.cols }}×{{ state.board.rows }}</h2>
          <span>已占用 {{ occupiedCells }} / {{ caseBgCells }} 格 · 战中布局锁定</span>
        </div>

        <div class="hud-case-wrap">
          <!-- Layer 1: Recessed 7x5 empty slot grid (.board keeps E2E 35-slot contract) -->
          <div
            class="board hud-case-bg-grid"
            :style="{
              gridTemplateColumns: `repeat(${state.board.cols}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${state.board.rows}, minmax(0, 1fr))`,
            }"
            aria-hidden="true"
          >
            <span v-for="n in caseBgCells" :key="n" class="hud-case-slot-cell" />
          </div>

          <!-- Layer 2: Merged multi-cell interactive item tiles -->
          <div
            class="hud-case-item-grid"
            :style="{
              gridTemplateColumns: `repeat(${state.board.cols}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${state.board.rows}, minmax(0, 1fr))`,
            }"
          >
            <button
              v-for="item in caseLayout.items"
              :key="item.uid"
              type="button"
              class="hud-case-tile"
              :class="[
                `cat-${item.category}`,
                {
                  'is-selected': selectedCaseUid === item.uid,
                  'is-blade': item.isBlade,
                  'is-active-weapon': item.isActiveWeapon,
                  'is-linked': item.isAdjacentToActiveWeapon,
                  'is-consumed': item.consumed,
                },
              ]"
              :style="{
                gridColumn: `${item.minX + 1} / span ${item.spanW}`,
                gridRow: `${item.minY + 1} / span ${item.spanH}`,
              }"
              :title="`${item.name} (${item.spanW}×${item.spanH})`"
              @click="selectedCaseUid = item.uid"
            >
              <span v-if="item.boundSlots.length" class="tile-slot-badges">
                <b v-for="s in item.boundSlots" :key="s">{{ s }}</b>
              </span>
              <span v-if="item.isBlade" class="tile-flag is-blade-flag">防</span>
              <span v-else-if="item.isActiveWeapon" class="tile-flag is-grip-flag">握</span>
              <span v-else-if="item.isAdjacentToActiveWeapon" class="tile-flag is-link-flag">✦</span>

              <HudItemIcon
                :name="item.name"
                :durability="item.durability"
                :size="item.spanW >= 2 || item.spanH >= 2 ? 'lg' : 'md'"
              />
              <span class="tile-name">{{ item.name }}</span>
              <em v-if="item.durability !== undefined" class="tile-meta">{{ item.durability }}</em>
              <em v-else-if="item.consumed" class="tile-meta">已耗尽</em>
            </button>
          </div>

          <!-- Layer 3: Orthogonal adjacency links to active weapon -->
          <svg
            v-if="caseLayout.adjacencyLinks.length"
            class="hud-case-links"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <line
              v-for="link in caseLayout.adjacencyLinks"
              :key="`${link.fromUid}-${link.toUid}`"
              :x1="link.x1 * 100"
              :y1="link.y1 * 100"
              :x2="link.x2 * 100"
              :y2="link.y2 * 100"
            />
          </svg>
        </div>
      </div>

      <!-- Direct Tactical Inspector -->
      <aside class="hud-inspector-pane">
        <div v-if="selectedCaseItem" class="hud-inspector-card">
          <div class="hud-inspector-hero" :class="`cat-${selectedCaseItem.category}`">
            <HudItemIcon :name="selectedCaseItem.name" :durability="selectedCaseItem.durability" size="lg" />
            <div class="hud-inspector-info">
              <strong>{{ selectedCaseItem.name }}</strong>
              <small>
                {{ categoryLabels[selectedCaseItem.category] }} · {{ selectedCaseItem.spanW }}×{{ selectedCaseItem.spanH }} 格
                <template v-if="selectedCaseItem.durability !== undefined"> · 耐久 {{ selectedCaseItem.durability }}</template>
                <template v-if="selectedCaseItem.isAdjacentToActiveWeapon"> · 已邻接生效</template>
              </small>
            </div>
          </div>

          <template v-if="selectedCaseItem.bindable && !selectedCaseItem.consumed">
            <div class="hud-inspector-sub">点击槽位直接绑定至快捷栏</div>
            <div class="hud-bind-grid">
              <button
                v-for="(slot, idx) in state.slots"
                :key="idx"
                type="button"
                class="hud-bind-cell"
                :class="{ 'is-bound': slot.uid === selectedCaseItem.uid }"
                @click="emit('intent', { type: 'bind', index: idx, uid: selectedCaseItem.uid })"
              >
                <span class="hud-key">{{ idx + 1 }}</span>
                <span class="hud-bind-cell-name">{{ slot.disabled ? '空槽' : slot.name }}</span>
              </button>
            </div>
          </template>
          <div v-else class="hud-inspector-note">
            {{
              selectedCaseItem.consumed
                ? '该物品已耗尽，无法绑定快捷栏。'
                : selectedCaseItem.isAdjacentToActiveWeapon
                  ? '正交邻接当前握持武器，被动效果已激活。'
                  : '此物品不可绑定至快捷栏。'
            }}
          </div>

          <button
            v-if="selectedCaseItem.durability !== undefined && !selectedCaseItem.consumed"
            type="button"
            class="hud-blade-action"
            :disabled="selectedCaseItem.isBlade"
            @click="emit('intent', { type: 'blade', uid: selectedCaseItem.uid })"
          >
            {{ selectedCaseItem.isBlade ? '当前防御刀（格挡中）' : '设为防御刀（空格格挡）' }}
          </button>
        </div>

        <div class="hud-intel-card">
          <div class="hud-case-head">
            <h3>敌人情报</h3>
            <span>{{ state.enemies.length }} 目标</span>
          </div>
          <div class="hud-intel-list">
            <div v-for="enemy in state.enemies" :key="enemy.uid" class="hud-intel-row">
              <div>
                <b>{{ enemy.uid }} {{ isUnknownEnemy(enemy) ? '未知躯壳' : enemy.name }}</b>
                <small v-if="!isUnknownEnemy(enemy)">{{ partNames(enemy) }}</small>
              </div>
              <button
                v-if="isUnknownEnemy(enemy)"
                type="button"
                class="hud-mini-btn"
                @click="emit('intent', { type: 'intel', enemy: enemy.uid })"
              >
                解锁情报
              </button>
              <span v-else class="hud-intel-hp">{{ enemy.hp }}/{{ enemy.maxHp }}</span>
            </div>
          </div>
        </div>
      </aside>
    </div>

    <!-- Live / Simulated Corridor Stage -->
    <div v-else ref="stageEl" class="hud-stage" @pointermove="onStagePointerMove">
      <div class="hud-corridor" aria-hidden="true">
        <img v-if="backdropUrl" class="hud-corridor-img" :src="backdropUrl" alt="" />
        <div class="hud-corridor-vignette" />
      </div>

      <!-- Pointer-tracking warm halogen flashlight cone -->
      <div
        class="hud-flashlight"
        aria-hidden="true"
        :style="{
          background: `radial-gradient(ellipse 34% 48% at ${pct(lightPos.x)} ${pct(lightPos.y)}, rgba(255, 224, 162, 0.14) 0%, transparent 56%, rgba(4, 3, 2, 0.56) 100%)`,
        }"
      />

      <!-- Focus-only Leader Line & Barrel-tip Tactical Laser Sight -->
      <svg
        class="hud-leaders"
        :viewBox="`0 0 ${stageSize.width} ${stageSize.height}`"
        aria-hidden="true"
      >
        <template v-if="activeLeader">
          <line
            class="hud-leader-line is-active"
            :x1="activeLeader.x1"
            :y1="activeLeader.y1"
            :x2="activeLeader.x2"
            :y2="activeLeader.y2"
          />
          <circle
            class="hud-leader-dot is-active"
            :cx="activeLeader.x2"
            :cy="activeLeader.y2"
            r="3.5"
          />
        </template>
        <template v-if="laserLine">
          <line
            class="hud-laser-beam"
            :x1="laserLine.x1"
            :y1="laserLine.y1"
            :x2="laserLine.x2"
            :y2="laserLine.y2"
          />
          <circle class="hud-laser-dot" :cx="laserLine.x2" :cy="laserLine.y2" r="4" />
        </template>
      </svg>

      <!-- Enemies (one <article> per living enemy) -->
      <article v-for="enemy in livingEnemies" :key="enemy.uid" class="hud-enemy">
        <div
          class="hud-actor"
          :class="{
            'is-unknown': enemyVisual(enemy).unknown,
            'is-defended': enemy.defended && enemy.charge > 0,
            'is-down': enemy.down > 0,
            'is-hovered': focusedEnemyUid === enemy.uid,
          }"
          :style="enemyActorStyle(enemy)"
        >
          <div class="hud-body-zones">
            <button
              v-for="p in enemy.parts"
              :key="`zone-${enemy.uid}-${p.part}`"
              type="button"
              tabindex="-1"
              class="hud-body-zone"
              :class="[
                `zone-${p.part}`,
                {
                  'is-active': isHoveredPart(enemy.uid, p.part),
                  'is-preselected': isPreselectedPart(enemy.uid, p.part),
                },
              ]"
              :style="{ left: pct(p.x), top: pct(p.y) }"
              :aria-label="`瞄准 ${enemy.uid} ${labels[p.part]}`"
              @pointerenter="hoverTarget = { enemy: enemy.uid, part: p.part }"
              @pointerleave="hoverTarget = null"
              @click="onAim(enemy.uid, p.part)"
            />
          </div>
        </div>
        <span v-if="enemyVisual(enemy).unknown" class="hud-unknown-mark" :style="unknownMarkStyle(enemy)">?</span>

        <!-- Minimal Overhead Enemy Status Plate -->
        <div
          class="hud-enemy-badge"
          :class="{
            'is-unknown': enemyVisual(enemy).unknown,
            'is-hot': windupTone(enemy) === 'hot',
            'is-critical': windupTone(enemy) === 'critical',
            'is-defended': windupTone(enemy) === 'defended',
            'is-down': enemy.down > 0,
            'is-dimmed': focusedEnemyUid !== null && focusedEnemyUid !== enemy.uid && windupTone(enemy) !== 'critical',
          }"
          :style="enemyBadgeStyle(enemy)"
        >
          <div class="hud-badge-line">
            <span class="hud-badge-name">{{ enemy.name }}</span>
            <span class="hud-badge-dist">{{ enemy.distance.toFixed(1) }}m</span>
          </div>
          <div class="hud-enemy-hp">
            <i :style="{ width: clamp((enemy.hp / Math.max(1, enemy.maxHp)) * 100, 0, 100) + '%' }" />
          </div>
          <div v-if="enemy.charge > 0 || enemy.windup > 0" class="hud-windup" :class="`tone-${windupTone(enemy)}`">
            <i :style="{ width: windupRatio(enemy) * 100 + '%' }" />
          </div>
          <div v-if="enemy.down > 0 || enemy.pursuing || (enemy.charge > 0 && windupTone(enemy) === 'critical')" class="hud-badge-alert">
            <span v-if="enemy.down > 0" class="is-down">跪倒 {{ formatSeconds(enemy.down) }}</span>
            <span v-else-if="enemy.pursuing" class="is-pursuit">狂暴追击</span>
            <span v-else class="is-critical">空格 · 弹反</span>
          </div>
          <span v-else-if="enemy.ranged" class="hud-badge-hint">{{ distanceBandHint(enemy.distance).label }} · 远程</span>
        </div>

        <!-- Low-Noise Reachable Part Buttons (brighten on focus, dim otherwise) -->
        <button
          v-for="item in enemyPartsForLayout(enemy.uid)"
          :key="item.key"
          type="button"
          class="hud-part-btn"
          :class="{
            'is-weak': item.part === 'weak',
            'is-shell': item.part === 'shell',
            'is-hovered': isHoveredPart(enemy.uid, item.part),
            'is-preselected': isPreselectedPart(enemy.uid, item.part),
            'is-enemy-focused': focusedEnemyUid === enemy.uid,
            'is-enemy-dim': focusedEnemyUid !== null && focusedEnemyUid !== enemy.uid,
          }"
          :style="{ left: pct(item.x), top: pct(item.y) }"
          :data-testid="`hud-${enemy.uid}-${item.part}`"
          :disabled="!!state.outcome"
          @pointerenter="hoverTarget = { enemy: enemy.uid, part: item.part }"
          @pointerleave="hoverTarget = null"
          @click="onAim(enemy.uid, item.part)"
        >
          {{ labels[item.part] }}
        </button>

        <!-- Execution Trigger -->
        <button
          v-if="enemy.executable"
          type="button"
          class="hud-execute-btn"
          :style="executeBtnStyle(enemy)"
          @click="emit('intent', { type: 'execute', enemy: enemy.uid })"
        >
          [F] 冲锋处决 · {{ formatSeconds(enemy.down) }}
        </button>
      </article>

      <!-- Strike VFX Layer -->
      <div v-if="activeStrikes.length" class="hud-vfx" aria-hidden="true">
        <svg class="hud-tracer-svg" :viewBox="`0 0 ${stageSize.width} ${stageSize.height}`">
          <template v-for="entry in activeStrikes" :key="`tr-${entry.strike.seq}`">
            <template
              v-if="
                !reducedMotion &&
                entry.age < 220 &&
                (entry.strike.kind === 'shot' || entry.strike.kind === 'spread') &&
                tracerCoords(entry.strike)
              "
            >
              <line
                v-for="n in entry.strike.kind === 'spread' ? 5 : 1"
                :key="n"
                class="hud-tracer"
                :style="{ opacity: 1 - entry.age / 220 }"
                :x1="tracerCoords(entry.strike)!.x1"
                :y1="tracerCoords(entry.strike)!.y1"
                :x2="
                  tracerCoords(entry.strike)!.x2 +
                  (entry.strike.kind === 'spread' ? (n - 3) * 18 : 0)
                "
                :y2="tracerCoords(entry.strike)!.y2"
              />
            </template>
          </template>
        </svg>

        <template v-for="(entry, idx) in activeStrikes" :key="`vfx-${entry.strike.seq}`">
          <div
            v-if="
              !reducedMotion &&
              weaponVisual &&
              entry.age < 140 &&
              (entry.strike.kind === 'shot' || entry.strike.kind === 'spread')
            "
            class="hud-muzzle"
            :style="{
              left: pct(weaponVisual.muzzleX),
              top: pct(weaponVisual.muzzleY),
              opacity: 1 - entry.age / 140,
            }"
          />
          <div
            v-if="!reducedMotion && entry.strike.kind !== 'hurt' && entry.age < 320"
            class="hud-burst"
            :style="{
              left: pct(strikePoint(entry.strike).x),
              top: pct(strikePoint(entry.strike).y),
              opacity: 1 - entry.age / 320,
            }"
          >
            <i
              v-for="n in 8"
              :key="n"
              :style="{
                transform: `rotate(${n * 45 + entry.strike.seq * 17}deg) translateX(${6 + entry.age * 0.14}px)`,
              }"
            />
          </div>
          <div
            v-if="entry.strike.effects.includes('完美弹反') && entry.age < 340"
            class="hud-parry-spark"
            :style="{
              left: pct(strikePoint(entry.strike).x),
              top: pct(strikePoint(entry.strike).y),
            }"
          />
          <div
            class="hud-pop"
            :class="{
              'is-hurt': entry.strike.kind === 'hurt' && entry.strike.hp > 0,
              'is-guard': entry.strike.kind === 'hurt' && entry.strike.hp === 0,
            }"
            :style="{
              left: pct(clamp(strikePoint(entry.strike).x + (entry.strike.kind === 'hurt' ? 0 : 0.05), 0.14, 0.86)),
              top: pct(clamp(strikePoint(entry.strike).y - (reducedMotion ? 0 : entry.progress * 0.08) + idx * 0.06, 0.16, 0.82)),
              opacity: entry.progress > 0.7 ? (1 - entry.progress) / 0.3 : 1,
            }"
          >
            <span
              v-if="entry.strike.feedback"
              class="hud-pop-mark"
              :class="`m${entry.strike.feedback}`"
            >
              {{ entry.strike.feedback }}
            </span>
            <strong>
              {{
                entry.strike.kind === 'hurt'
                  ? defenseResultText(entry.strike)
                  : `−${entry.strike.hp}`
              }}
            </strong>
            <div v-if="entry.strike.effects.length" class="hud-pop-sub">
              {{ entry.strike.effects.join(' · ') }}
            </div>
          </div>
        </template>
      </div>

      <!-- First-person Weapon Layer (compact bottom-right, never blocks center enemy) -->
      <div v-if="gripStyle && weaponVisual" class="hud-foreground" aria-hidden="true">
        <div
          class="hud-grip"
          :class="[
            `kind-${weaponVisual.kind}`,
            {
              'is-guard': state.guardRemaining > 0,
              'is-drawing': (state.weapon?.draw ?? 0) > 0,
              'is-empty': isWeaponEmpty,
            },
          ]"
          :style="gripStyle"
        />
      </div>

      <!-- Unified Post-Process Atmosphere Overlay (fuses backdrop, sprites & hands into one world) -->
      <div class="hud-stage-atmosphere" aria-hidden="true" />

      <!-- Compact Adjacent Weapon Hardware Readout -->
      <div
        v-if="state.weapon"
        class="hud-weapon-dock"
        :class="{ 'is-ready': isWeaponReady, 'is-empty': isWeaponEmpty }"
        data-testid="hud-weapon"
      >
        <div class="hud-weapon-head">
          <div class="hud-weapon-title">
            <HudItemIcon :name="state.weapon.name" size="sm" />
            <span class="hud-weapon-name">{{ state.weapon.name }}</span>
          </div>
          <span
            class="hud-weapon-ammo"
            :class="{
              'is-empty': state.weapon.ammo === 0,
              'is-low': state.weapon.ammo !== null && state.weapon.ammo > 0 && state.weapon.ammo <= 3,
            }"
          >
            {{ state.weapon.ammo ?? '—' }}<small>{{ state.weapon.ammo !== null ? '发' : '' }}</small>
          </span>
        </div>
        <div class="hud-weapon-meta">
          <span>{{ state.weapon.draw > 0 ? '举枪' : state.weapon.status }}</span>
          <span>{{ Math.ceil(state.weapon.draw || state.weapon.remaining) }} ms</span>
        </div>
        <div class="hud-weapon-bar">
          <i :style="{ width: weaponProgressPct + '%' }" />
        </div>
        <div v-if="state.weapon.cores.length" class="hud-cores">
          <span
            v-for="core in state.weapon.cores"
            :key="core.uid"
            class="hud-core"
            :class="{ 'is-cooling': core.remaining > 0 }"
          >
            ✦ {{ core.name }} {{ core.remaining > 0 ? formatSeconds(core.remaining) : '就绪' }}
          </span>
        </div>
      </div>

      <!-- Withdraw Progress Overlay -->
      <div
        v-if="state.retreat > 0 || state.withdrawing"
        class="hud-exit-overlay"
        :class="{ 'is-decaying': !state.withdrawing && state.retreat > 0 }"
      >
        <div class="hud-exit-head">
          <strong>{{ state.withdrawing ? '正在撤离…' : '撤离进度衰减' }}</strong>
          <span>{{ formatSeconds(state.retreat) }} / {{ formatSeconds(state.exit) }}</span>
        </div>
        <div class="hud-exit-bar">
          <i :style="{ width: clamp((state.retreat / Math.max(1, state.exit)) * 100, 0, 100) + '%' }" />
        </div>
      </div>

      <!-- Outcome Overlay -->
      <div v-if="outcomeMeta" class="hud-outcome">
        <div class="hud-outcome-card" :class="`is-${state.outcome}`">
          <h2>{{ outcomeMeta.title }}</h2>
          <p>{{ outcomeMeta.desc }}</p>
        </div>
      </div>
    </div>

    <!-- Sleek Icon-First Bottom Tactical Equipment Dock -->
    <footer class="hud-footer" :inert="state.paused || !!state.outcome">
      <button
        type="button"
        class="hud-dock-btn is-guard"
        :class="{ 'is-active': state.guardRemaining > 0 }"
        :disabled="!state.canGuard"
        @click="emit('intent', { type: 'guard' })"
      >
        <span class="hud-key">空格</span>
        <HudItemIcon :name="activeBladeName" :durability="state.knife" size="md" />
        <div class="hud-dock-copy">
          <b>格挡</b>
          <small>{{ guardStatusText }}</small>
        </div>
      </button>

      <div class="hud-belt">
        <button
          v-for="(slot, index) in state.slots"
          :key="index"
          type="button"
          class="hud-dock-btn is-slot"
          :class="{ 'is-picked': slot.uid === state.selected && !slot.disabled }"
          :disabled="slot.disabled"
          :title="slot.name"
          @click="emit('intent', { type: 'slot', index })"
        >
          <span class="hud-slot-key">{{ index + 1 }}</span>
          <HudItemIcon v-if="!slot.disabled" :name="slot.name" size="md" />
          <span v-else class="hud-slot-empty">—</span>
          <span class="hud-slot-label">{{ slot.disabled ? '空' : slot.name }}</span>
        </button>
      </div>

      <button
        type="button"
        class="hud-dock-btn is-withdraw"
        :class="{ 'is-active': state.withdrawing }"
        :disabled="!state.canWithdraw"
        @pointerdown="startWithdraw"
        @pointerup="endWithdraw"
        @pointercancel="endWithdraw"
        @lostpointercapture="endWithdraw"
      >
        <span class="hud-key">S</span>
        <div class="hud-dock-copy">
          <b>{{ state.withdrawing ? '撤离中' : '按住撤离' }}</b>
          <small v-if="state.retreat > 0">{{ formatSeconds(state.retreat) }} / {{ formatSeconds(state.exit) }}</small>
        </div>
        <div v-if="state.retreat > 0" class="hud-dock-mini-bar">
          <i :style="{ width: clamp((state.retreat / Math.max(1, state.exit)) * 100, 0, 100) + '%' }" />
        </div>
      </button>
    </footer>
  </section>
</template>
