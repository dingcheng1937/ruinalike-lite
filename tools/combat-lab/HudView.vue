<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import art from '@combat-art';
import type { HudIntent, HudSnapshot } from '../../packages/modules/depth-combat/hud';
import { labels, type Part } from '../../packages/modules/depth-combat/engine/track';
import {
  StrikeTracker,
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
  type HudEnemy,
  type PartButtonLayout,
} from './hudProjection';
import './hud-view.css';

const props = defineProps<{ state: HudSnapshot }>();
const emit = defineEmits<{ intent: [HudIntent] }>();

const stageEl = ref<HTMLElement | null>(null);
const stageSize = ref({ width: 1180, height: 520 });
const lightPos = ref({ x: 0.5, y: 0.45 });
const hoverTarget = ref<{ enemy: string; part?: Part } | null>(null);
const bindSlot = ref(0);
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
  stageSize.value.height > 0 ? stageSize.value.width / stageSize.value.height : 2.1,
);

const spriteUrls: Record<'default' | 'brute', string> = {
  default: art.default,
  brute: art.brute,
};
const handsUrl = (art as Record<string, string>).hands ?? '';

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

const hpPct = computed(() =>
  props.state.maxHp > 0 ? clamp((props.state.hp / props.state.maxHp) * 100, 0, 100) : 0,
);
const staminaPct = computed(() =>
  props.state.maxStamina > 0
    ? clamp((props.state.stamina / props.state.maxStamina) * 100, 0, 100)
    : 0,
);
const isLowHp = computed(() => hpPct.value <= 35);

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

const preselectLine = computed(() => {
  const pre = props.state.preselected;
  const wv = weaponVisual.value;
  if (!pre || !wv) return null;
  const target = partLayoutMap.value.get(`${pre.enemy}-${pre.part}`);
  if (!target) return null;
  return {
    x1: wv.muzzleX * stageSize.value.width,
    y1: wv.muzzleY * stageSize.value.height,
    x2: target.x * stageSize.value.width,
    y2: target.y * stageSize.value.height,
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
    (w.draw > 0 ? 18 : 0) +
    (props.state.withdrawing ? 28 : 0) +
    (w.ammo === 0 ? 12 : 0) +
    recoilT * 6;
  const rotateDeg = guarding
    ? -18
    : recoilT * (wv.kind === 'spread' ? 14 : wv.kind === 'knife' ? 28 : 9);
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
    left: pct(clamp(p.baseX, 0.14, 0.86)),
    top: pct(clamp(p.headY - 0.018, 0.19, 0.62)),
    zIndex: 98 + Math.round(p.zIndex / 30),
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
    left: pct(clamp(p.x, 0.16, 0.84)),
    top: pct(clamp(p.footY - 0.09, 0.56, 0.86)),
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
    x: clamp((event.clientX - rect.left) / rect.width, 0.12, 0.88),
    y: clamp((event.clientY - rect.top) / rect.height, 0.12, 0.88),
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

const bindableItems = computed(() =>
  props.state.board.items.filter((item) => item.bindable && !item.consumed),
);

const bladeItems = computed(() =>
  props.state.board.items.filter(
    (item) => item.durability !== undefined && !item.consumed,
  ),
);

const guardStatusText = computed(() => {
  if (props.state.guardRemaining > 0) return '格挡中';
  if (props.state.guardRecovery > 0)
    return `收势 ${formatSeconds(props.state.guardRecovery)}`;
  if (!props.state.blade) return '徒手';
  if (props.state.knife <= 0) return '刀已损';
  return props.state.canGuard ? '就绪' : '不可用';
});

const outcomeMeta = computed(() => {
  if (props.state.outcome === 'victory')
    return { title: '威胁已清除', desc: '区域暂时安全，可查看战果或重新开始。' };
  if (props.state.outcome === 'evacuated')
    return { title: '已脱离接触', desc: '成功撤出战斗走廊。' };
  if (props.state.outcome === 'defeated')
    return { title: '重伤倒地', desc: '生命耗尽，请重新部署。' };
  return null;
});

function enemyTagList(enemy: HudEnemy) {
  const tags: { label: string; cls: string }[] = [];
  if (enemy.down > 0) tags.push({ label: `跪倒 ${formatSeconds(enemy.down)}`, cls: 'is-down' });
  if (enemy.pursuing) tags.push({ label: '狂暴追击', cls: 'is-pursuit' });
  if (enemy.ranged) tags.push({ label: '远程', cls: 'is-ranged' });
  if (enemy.defended && enemy.charge > 0) {
    tags.push({ label: '已格挡', cls: 'is-defended' });
  } else if (enemy.charge > 0) {
    const tone = windupTone(enemy);
    tags.push({
      label: tone === 'critical' ? '即将命中 · 空格' : '攻击前摇',
      cls: tone === 'critical' ? 'is-critical' : 'is-warn',
    });
  }
  return tags;
}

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
      'is-warn': maxThreatTone === 'hot',
      'is-critical': maxThreatTone === 'critical',
      'is-injured': recentInjury,
    }"
    @contextmenu.prevent="onContextCancel"
  >
    <!-- Top Survival Header -->
    <header class="hud-header">
      <div class="hud-vital" :class="{ 'is-low': isLowHp }">
        <span class="hud-vital-label">生命</span>
        <div class="hud-bar hp" role="progressbar" :aria-valuenow="state.hp" aria-valuemin="0" :aria-valuemax="state.maxHp">
          <i :style="{ width: hpPct + '%' }" />
        </div>
        <span class="hud-vital-num">{{ state.hp }}<small> / {{ state.maxHp }}</small></span>
      </div>

      <div class="hud-vital">
        <span class="hud-vital-label">体力</span>
        <div class="hud-bar stamina" role="progressbar" :aria-valuenow="Math.floor(state.stamina)" aria-valuemin="0" :aria-valuemax="state.maxStamina">
          <i :style="{ width: staminaPct + '%' }" />
        </div>
        <span class="hud-vital-num">{{ Math.floor(state.stamina) }}<small> / {{ state.maxStamina }}</small></span>
      </div>

      <div class="hud-header-mid">
        <span v-if="urgentEnemy" class="hud-chip is-alert">
          {{ urgentEnemy.uid }} {{ urgentEnemy.pursuing ? '狂暴' : '来袭' }} · {{ formatSeconds(urgentEnemy.windup - urgentEnemy.charge) }}
        </span>
        <span v-else-if="state.guardRemaining > 0" class="hud-chip is-guard">
          格挡姿态 {{ formatSeconds(state.guardRemaining) }}
        </span>
        <span v-else-if="state.preselected" class="hud-chip is-preselect">
          预选 {{ state.preselected.enemy }} · {{ labels[state.preselected.part] }}（右键取消）
        </span>
        <span class="hud-chip">
          控制 <strong>{{ state.used }}</strong>/{{ state.capacity }}
        </span>
      </div>

      <button
        type="button"
        class="hud-pause-btn"
        :class="{ 'is-paused': state.paused }"
        @click="emit('intent', { type: 'pause' })"
      >
        {{ state.paused ? '继续 · Tab' : '暂停 · 手提箱' }}
      </button>
    </header>

    <!-- Paused 7x5 Locked Attache Case -->
    <div v-if="state.paused" class="hud-pause" role="dialog" aria-label="战术暂停 · 手提箱">
      <div class="hud-pause-pane">
        <h3 class="hud-pause-title">
          手提箱 · {{ state.board.cols }}×{{ state.board.rows }}
          <span>战中布局锁定</span>
        </h3>
        <div
          class="board"
          :style="{
            gridTemplateColumns: `repeat(${state.board.cols}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${state.board.rows}, minmax(0, 1fr))`,
          }"
        >
          <template v-for="item in state.board.items" :key="item.uid">
            <span
              v-for="cell in item.cells"
              :key="`${item.uid}-${cell.x}-${cell.y}`"
              :style="{ gridColumn: cell.x + 1, gridRow: cell.y + 1 }"
              :class="{
                'is-bindable': item.bindable && !item.consumed,
                'is-blade': item.uid === state.blade,
                'is-consumed': item.consumed,
              }"
              :title="item.name"
            >
              {{ item.name }}
              <em v-if="item.durability !== undefined">耐久 {{ item.durability }}</em>
            </span>
          </template>
        </div>
      </div>

      <div class="hud-pause-pane">
        <h3 class="hud-pause-title">
          快捷栏改绑
          <span>先选槽位再绑定</span>
        </h3>
        <div class="hud-bind-slots">
          <button
            v-for="(slot, idx) in state.slots"
            :key="idx"
            type="button"
            class="hud-mini-btn"
            :class="{ 'is-active': bindSlot === idx }"
            @click="bindSlot = idx"
          >
            {{ idx + 1 }} · {{ slot.disabled ? '空' : slot.name }}
          </button>
        </div>

        <div class="hud-pause-list">
          <div v-for="item in bindableItems" :key="item.uid" class="hud-pause-row">
            <b>{{ item.name }}</b>
            <small v-if="item.durability !== undefined">{{ item.durability }}</small>
            <div class="hud-pause-row-actions">
              <button
                type="button"
                class="hud-mini-btn"
                @click="emit('intent', { type: 'bind', index: bindSlot, uid: item.uid })"
              >
                绑至 {{ bindSlot + 1 }}
              </button>
            </div>
          </div>
        </div>

        <template v-if="bladeItems.length">
          <h3 class="hud-pause-title">
            防御刀
            <span>当前耐久 {{ state.knife }}</span>
          </h3>
          <div class="hud-pause-list">
            <div v-for="item in bladeItems" :key="item.uid" class="hud-pause-row">
              <b>{{ item.name }}</b>
              <small>耐久 {{ item.durability }}</small>
              <button
                type="button"
                class="hud-mini-btn"
                :disabled="item.uid === state.blade"
                @click="emit('intent', { type: 'blade', uid: item.uid })"
              >
                {{ item.uid === state.blade ? '防御中' : '换刀' }}
              </button>
            </div>
          </div>
        </template>

        <h3 class="hud-pause-title">
          敌人情报
          <span>{{ state.enemies.length }} 个目标</span>
        </h3>
        <div class="hud-pause-list">
          <div v-for="enemy in state.enemies" :key="enemy.uid" class="hud-pause-row">
            <b>{{ enemy.uid }} {{ isUnknownEnemy(enemy) ? '未知躯壳' : enemy.name }}</b>
            <button
              v-if="isUnknownEnemy(enemy)"
              type="button"
              class="hud-mini-btn"
              @click="emit('intent', { type: 'intel', enemy: enemy.uid })"
            >
              解锁情报
            </button>
            <small v-else>{{ partNames(enemy) }}</small>
          </div>
        </div>
      </div>
    </div>

    <!-- Live / Simulated Corridor Stage -->
    <div v-else ref="stageEl" class="hud-stage" @pointermove="onStagePointerMove">
      <!-- Pure CSS/SVG Perspective Dark Corridor -->
      <div class="hud-corridor" aria-hidden="true">
        <svg class="hud-corridor-svg" viewBox="0 0 1200 600" preserveAspectRatio="none">
          <!-- Back bulkhead -->
          <rect x="440" y="165" width="320" height="230" fill="#091114" stroke="#22353d" stroke-width="2" />
          <rect x="495" y="210" width="210" height="145" fill="#050a0d" stroke="#1b2c33" stroke-width="1.5" />
          <!-- Perspective walls / ceiling / floor -->
          <polygon points="0,0 440,165 440,395 0,600" fill="#0c171b" stroke="#1e3038" stroke-width="1.5" />
          <polygon points="1200,0 760,165 760,395 1200,600" fill="#0c171b" stroke="#1e3038" stroke-width="1.5" />
          <polygon points="0,0 1200,0 760,165 440,165" fill="#080f13" stroke="#1a2a31" stroke-width="1.5" />
          <polygon points="0,600 1200,600 760,395 440,395" fill="#0b1519" stroke="#1f323a" stroke-width="1.5" />
          <!-- Structural ribs -->
          <rect x="190" y="70" width="820" height="418" fill="none" stroke="#1e323b" stroke-width="6" opacity="0.55" />
          <rect x="330" y="124" width="540" height="312" fill="none" stroke="#1a2d35" stroke-width="4" opacity="0.5" />
          <!-- Overhead dim emergency strip lights -->
          <polygon points="560,74 640,74 630,86 570,86" fill="#7ee6c8" opacity="0.16" />
          <polygon points="575,130 625,130 620,138 580,138" fill="#f2c66d" opacity="0.18" />
        </svg>
        <div class="hud-corridor-grain" />
      </div>

      <!-- Floor distance guide ticks -->
      <div class="hud-depth-grid" aria-hidden="true">
        <div class="hud-depth-tick" style="top: 12%">8 m</div>
        <div class="hud-depth-tick" style="top: 38%">4 m</div>
        <div class="hud-depth-tick" style="top: 72%">2 m</div>
      </div>

      <!-- Pointer-tracking flashlight cone -->
      <div
        class="hud-flashlight"
        aria-hidden="true"
        :style="{
          background: `radial-gradient(ellipse 32% 44% at ${pct(lightPos.x)} ${pct(lightPos.y)}, rgba(255, 228, 174, 0.14) 0%, transparent 56%, rgba(2, 6, 9, 0.56) 100%)`,
        }"
      />

      <!-- Leader lines & Preselection tether (pixel viewBox for razor-sharp strokes) -->
      <svg
        class="hud-leaders"
        :viewBox="`0 0 ${stageSize.width} ${stageSize.height}`"
        aria-hidden="true"
      >
        <template v-for="item in partLayouts" :key="`lead-${item.key}`">
          <line
            class="hud-leader-line"
            :class="{
              'is-active':
                isHoveredPart(item.enemy, item.part) ||
                isPreselectedPart(item.enemy, item.part),
            }"
            :x1="item.x * stageSize.width"
            :y1="item.y * stageSize.height"
            :x2="item.anchorX * stageSize.width"
            :y2="item.anchorY * stageSize.height"
          />
          <circle
            class="hud-leader-dot"
            :class="{
              'is-active':
                isHoveredPart(item.enemy, item.part) ||
                isPreselectedPart(item.enemy, item.part),
            }"
            :cx="item.anchorX * stageSize.width"
            :cy="item.anchorY * stageSize.height"
            r="3"
          />
        </template>
        <line
          v-if="preselectLine"
          class="hud-preselect-line"
          :x1="preselectLine.x1"
          :y1="preselectLine.y1"
          :x2="preselectLine.x2"
          :y2="preselectLine.y2"
        />
      </svg>

      <!-- Enemies (strictly one <article> per living enemy) -->
      <article v-for="enemy in livingEnemies" :key="enemy.uid" class="hud-enemy">
        <!-- Enemy silhouette / sprite + body local hitzones -->
        <div
          class="hud-actor"
          :class="{
            'is-unknown': enemyVisual(enemy).unknown,
            'is-defended': enemy.defended && enemy.charge > 0,
            'is-down': enemy.down > 0,
            'is-hovered': hoverTarget?.enemy === enemy.uid,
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

        <!-- Enemy overhead badge + continuous HP & windup bar -->
        <div
          class="hud-enemy-badge"
          :class="{
            'is-unknown': enemyVisual(enemy).unknown,
            'is-hot': windupTone(enemy) === 'hot',
            'is-critical': windupTone(enemy) === 'critical',
            'is-defended': windupTone(enemy) === 'defended',
            'is-down': enemy.down > 0,
          }"
          :style="enemyBadgeStyle(enemy)"
        >
          <div class="hud-badge-top">
            <span>{{ enemy.uid }} · {{ enemy.distance.toFixed(1) }}m</span>
            <span
              class="hud-badge-band"
              :class="`tone-${distanceBandHint(enemy.distance).tone}`"
            >
              {{ distanceBandHint(enemy.distance).label }}
            </span>
          </div>
          <div class="hud-badge-name">
            {{ enemy.name }}
            <span>{{ enemy.hp }}/{{ enemy.maxHp }}</span>
          </div>
          <div class="hud-enemy-hp">
            <i :style="{ width: clamp((enemy.hp / Math.max(1, enemy.maxHp)) * 100, 0, 100) + '%' }" />
          </div>
          <div v-if="enemy.charge > 0 || enemy.windup > 0" class="hud-windup" :class="`tone-${windupTone(enemy)}`">
            <i :style="{ width: windupRatio(enemy) * 100 + '%' }" />
          </div>
          <div v-if="enemyTagList(enemy).length" class="hud-badge-tags">
            <span
              v-for="(tag, idx) in enemyTagList(enemy)"
              :key="idx"
              class="hud-tag"
              :class="tag.cls"
            >
              {{ tag.label }}
            </span>
          </div>
        </div>

        <!-- Reachable, collision-avoided part buttons -->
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

        <!-- Execution trigger -->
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

      <!-- Strike VFX Layer (deduplicated by seq, aligned to simulated ms) -->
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

      <!-- First-person Weapon Layer -->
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

      <!-- Active Weapon Attached Status Card -->
      <div
        v-if="state.weapon"
        class="hud-weapon-dock"
        :class="{ 'is-ready': isWeaponReady, 'is-empty': isWeaponEmpty }"
        data-testid="hud-weapon"
      >
        <div class="hud-weapon-head">
          <span class="hud-weapon-name">{{ state.weapon.name }}</span>
          <span
            class="hud-weapon-ammo"
            :class="{
              'is-empty': state.weapon.ammo === 0,
              'is-low': state.weapon.ammo !== null && state.weapon.ammo > 0 && state.weapon.ammo <= 3,
            }"
          >
            {{ state.weapon.ammo ?? '—' }}<small>{{ state.weapon.ammo !== null ? '发' : '冷兵' }}</small>
          </span>
        </div>
        <div class="hud-weapon-meta">
          <span class="hud-weapon-status">
            {{ state.weapon.draw > 0 ? '举枪' : state.weapon.status }}
          </span>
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
            {{ core.name }}
            {{ core.remaining > 0 ? formatSeconds(core.remaining) : '就绪' }}
          </span>
        </div>
      </div>

      <!-- Preselect reminder chip -->
      <div v-if="state.preselected" class="hud-preselect-banner">
        <strong>预选 {{ state.preselected.enemy }} · {{ labels[state.preselected.part] }}</strong>
        <small>举枪完成即发 · 右键取消</small>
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

    <!-- Bottom Tactical Dock: Knife/Guard · 6-Slot Belt · Hold Withdraw -->
    <footer class="hud-footer" :inert="state.paused || !!state.outcome">
      <button
        type="button"
        class="hud-dock-btn is-guard"
        :class="{ 'is-active': state.guardRemaining > 0 }"
        :disabled="!state.canGuard"
        @click="emit('intent', { type: 'guard' })"
      >
        <span class="hud-dock-title"><span class="hud-key">空格</span>格挡 · {{ state.knife }}</span>
        <span class="hud-dock-sub">{{ guardStatusText }}</span>
      </button>

      <div class="hud-belt">
        <button
          v-for="(slot, index) in state.slots"
          :key="index"
          type="button"
          class="hud-dock-btn is-slot"
          :class="{ 'is-picked': slot.uid === state.selected && !slot.disabled }"
          :disabled="slot.disabled"
          @click="emit('intent', { type: 'slot', index })"
        >
          <span class="hud-dock-title">
            <span class="hud-key">{{ index + 1 }}</span>{{ slot.name }}
          </span>
          <span class="hud-dock-sub">
            {{
              slot.disabled
                ? '不可用'
                : slot.uid === state.selected
                  ? '握持中'
                  : '待命'
            }}
          </span>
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
        <span class="hud-dock-title">
          <span class="hud-key">S</span>{{ state.withdrawing ? '撤离中' : '按住撤离' }}
        </span>
        <span class="hud-dock-sub">
          {{
            state.retreat > 0
              ? `${formatSeconds(state.retreat)} / ${formatSeconds(state.exit)}`
              : state.canWithdraw
                ? '松开取消'
                : '不可撤离'
          }}
        </span>
        <div v-if="state.retreat > 0" class="hud-dock-mini-bar">
          <i :style="{ width: clamp((state.retreat / Math.max(1, state.exit)) * 100, 0, 100) + '%' }" />
        </div>
      </button>
    </footer>
  </section>
</template>
