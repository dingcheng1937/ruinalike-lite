<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import art from '@combat-art';
import type { HudIntent, HudSnapshot } from '../../packages/modules/depth-combat/hud';
import { labels, type Part } from '../../packages/modules/depth-combat/engine/track';
import { silhouette } from '../../packages/modules/depth-combat/renderer/sprite-collision';
import { resolveItemArt } from './combat-art/items';
import { Corridor3D } from './corridor3d';
import {
  StrikeTracker,
  buildCaseItemLayouts,
  clamp,
  defenseResultText,
  distanceBandHint,
  enemyPartBoxes,
  formatSeconds,
  isUnknownEnemy,
  partAnchor,
  partTooltipPoint,
  projectEnemy,
  projectEnemyStable,
  resolveEnemyVisual,
  resolveWeaponVisual,
  spriteRegionAnchor,
  windupRatio,
  windupTone,
  type CaseItemCategory,
  type HudEnemy,
} from './hudProjection';
import './hud-view.css';

const props = defineProps<{ state: HudSnapshot }>();
const emit = defineEmits<{ intent: [HudIntent] }>();

const stageEl = ref<HTMLElement | null>(null);
const corridorHostEl = ref<HTMLElement | null>(null);
const stageSize = ref({ width: 1280, height: 686 });
const lightPos = ref({ x: 0.5, y: 0.45 });
const hoverTarget = ref<{ enemy: string; part?: Part } | null>(null);
const selectedCaseUid = ref('');
const reducedMotion = ref(false);
const useFallbackBackdrop = ref(false);
const spriteLoadedTick = ref(0);
const animTimeMs = ref(0);

// Transient camera trauma / flash states driven by simulated strikes
const muzzleFlash = ref(0);
const recoilKick = ref(0);
const hitShake = ref(0);
const parryFlash = ref(0);

let withdrawCaptured = false;
let resizeObserver: ResizeObserver | null = null;
let corridor3d: Corridor3D | null = null;
let rafId = 0;
let lastFrameTs = 0;
let lastSeenStrikeSeq = -1;

const tracker = new StrikeTracker();
const activeStrikes = computed(() => tracker.sync(props.state));

// Trigger instant camera impulse when a brand-new strike arrives
watch(
  activeStrikes,
  (list) => {
    const newest = list[0];
    if (!newest || newest.strike.seq <= lastSeenStrikeSeq) return;
    if (newest.age > 240) {
      lastSeenStrikeSeq = newest.strike.seq;
      return;
    }
    lastSeenStrikeSeq = newest.strike.seq;
    const s = newest.strike;
    if (s.kind === 'shot' || s.kind === 'spread') {
      muzzleFlash.value = 1;
      recoilKick.value = s.kind === 'spread' ? 1.0 : 0.72;
    } else if (s.kind === 'hurt') {
      if (s.effects.includes('完美弹反')) {
        parryFlash.value = 1;
        hitShake.value = 0.28;
      } else if (s.hp > 0) {
        hitShake.value = 1.0;
      } else {
        hitShake.value = 0.45;
      }
    }
  },
  { deep: false },
);

watch(
  () => props.state.outcome,
  (outcome, prev) => {
    if (!outcome && prev) {
      tracker.reset();
      lastSeenStrikeSeq = -1;
    }
  },
);

const spriteUrls: Record<'default' | 'brute', string> = {
  default: art.default,
  brute: art.brute,
};
const handsUrl = (art as Record<string, string>).hands ?? '';
const fallbackBackdropUrl = (art as Record<string, string>).corridorRealistic ?? '';

// Cache decoded sprite sheets & scanline silhouette paths for Direction A highlight contours
const loadedImages = new Map<string, HTMLImageElement>();
const silhouetteCache = new Map<string, Record<string, string>>();

function ensureSpriteLoaded(sheet: 'default' | 'brute') {
  if (loadedImages.has(sheet)) return;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    loadedImages.set(sheet, img);
    spriteLoadedTick.value += 1;
  };
  img.src = spriteUrls[sheet];
}

function getSilhouettePaths(enemy: HudEnemy): Record<string, string> {
  // Touch reactive tick so Vue recomputes once sprite decodes
  void spriteLoadedTick.value;
  const v = resolveEnemyVisual(enemy, enemyHasRecentHit(enemy.uid));
  const img = loadedImages.get(v.sheet);
  if (!img) return {};
  const regions = enemyPartBoxes(v.sheet, v.pose, enemy.parts);
  const key = `${v.sheet}:${v.pose}:${regions.map((r) => r.part).join(',')}`;
  const cached = silhouetteCache.get(key);
  if (cached) return cached;
  try {
    // Pass precision parts first (head/weak/hand/legs), shell/body fall back
    const ordered = [...regions].reverse();
    const paths = silhouette(img, v.pose, ordered);
    silhouetteCache.set(key, paths);
    return paths;
  } catch {
    return {};
  }
}

const stageAspect = computed(() =>
  stageSize.value.height > 0 ? stageSize.value.width / stageSize.value.height : 1.86,
);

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

const stableProjectedMap = computed(() => {
  const total = livingEnemies.value.length;
  const map = new Map<string, ReturnType<typeof projectEnemyStable>>();
  livingEnemies.value.forEach((enemy, index) => {
    map.set(enemy.uid, projectEnemyStable(enemy, index, total, stageAspect.value));
  });
  return map;
});

const closestDistance = computed(() => {
  if (!livingEnemies.value.length) return 8;
  let min = Infinity;
  for (const e of livingEnemies.value) {
    if (e.distance < min) min = e.distance;
  }
  return Number.isFinite(min) ? min : 8;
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
const ecgLabel = computed(() =>
  ecgTone.value === 'danger' ? 'DANGER' : ecgTone.value === 'caution' ? 'CAUTION' : 'FINE',
);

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

const recentInjury = computed(
  () =>
    !props.state.paused &&
    activeStrikes.value.some(
      (item) => item.strike.kind === 'hurt' && item.strike.hp > 0 && item.age < 380,
    ),
);

const weaponVisual = computed(() =>
  props.state.weapon ? resolveWeaponVisual(props.state.weapon) : null,
);

const weaponRecentShot = computed(() => {
  const uid = props.state.weapon?.uid;
  if (!uid) return null;
  return activeStrikes.value.find(
    (item) => item.strike.weapon === uid && item.strike.kind !== 'hurt' && item.age < 320,
  );
});

const weaponProgressRatio = computed(() => {
  const w = props.state.weapon;
  if (!w) return 0;
  if (w.draw > 0) return clamp(1 - w.draw / 350, 0, 1);
  if (w.cooldown <= 0) return 1;
  return clamp((w.cooldown - w.remaining) / w.cooldown, 0, 1);
});

const RING_R = 29;
const RING_CIRC = 2 * Math.PI * RING_R;
const ringDashOffset = computed(() => RING_CIRC * (1 - weaponProgressRatio.value));

const isWeaponEmpty = computed(() => props.state.weapon?.ammo === 0);
const isWeaponReady = computed(() => {
  const w = props.state.weapon;
  if (!w) return false;
  return w.ammo !== 0 && w.draw <= 0 && w.remaining <= 0 && w.status === '就绪';
});

const weaponAmmoText = computed(() => {
  const ammo = props.state.weapon?.ammo;
  if (ammo === null || ammo === undefined) return '—';
  return String(ammo).padStart(2, '0');
});

/* Active targeted limb (hover takes precedence over preselect) */
const activeTarget = computed(() => {
  if (props.state.paused || props.state.outcome) return null;
  const hov = hoverTarget.value;
  const pre = props.state.preselected;
  const refTarget = hov?.part ? { enemy: hov.enemy, part: hov.part } : pre ? { enemy: pre.enemy, part: pre.part } : null;
  if (!refTarget) return null;
  const enemy = livingEnemies.value.find((e) => e.uid === refTarget.enemy);
  const p = enemy ? projectedMap.value.get(enemy.uid) : undefined;
  if (!enemy || !p) return null;
  const v = resolveEnemyVisual(enemy, enemyHasRecentHit(enemy.uid));
  const regions = enemyPartBoxes(v.sheet, v.pose, enemy.parts);
  const region = regions.find((r) => r.part === refTarget.part);
  if (!region) return null;
  const anchor = spriteRegionAnchor(p, region);
  const tip = partTooltipPoint(p, region);
  return {
    enemy,
    part: refTarget.part,
    anchor,
    tip,
  };
});

const laserLine = computed(() => {
  const wv = weaponVisual.value;
  const t = activeTarget.value;
  if (!wv || wv.kind === 'knife' || !t) return null;
  return {
    x1: wv.muzzleX * stageSize.value.width,
    y1: wv.muzzleY * stageSize.value.height,
    x2: t.anchor.x * stageSize.value.width,
    y2: t.anchor.y * stageSize.value.height,
  };
});

/* Sync subtle camera trauma / recoil shake onto the world overlay (enemies + backdrop) */
const worldTransformStyle = computed(() => {
  if (reducedMotion.value) return undefined;
  const t = animTimeMs.value * 0.001;
  const shake = hitShake.value * hitShake.value;
  const recoil = recoilKick.value;
  const sx = Math.sin(t * 68) * shake * 12 + Math.sin(t * 31) * recoil * 2.5;
  const sy = Math.cos(t * 54) * shake * 8 + recoil * 5;
  const rot = Math.sin(t * 43) * shake * 1.1;
  if (Math.abs(sx) < 0.05 && Math.abs(sy) < 0.05 && Math.abs(rot) < 0.02) return undefined;
  return {
    transform: `translate3d(${sx.toFixed(2)}px, ${sy.toFixed(2)}px, 0) rotate(${rot.toFixed(2)}deg)`,
  };
});

/* Animated RE2R ECG waveform path */
const ecgPolyline = computed(() => {
  const phase = (animTimeMs.value * (ecgTone.value === 'danger' ? 0.0022 : ecgTone.value === 'caution' ? 0.0015 : 0.001)) % 1;
  const shift = phase * 64;
  const pts = [
    [0, 15], [12, 15], [16, 11], [20, 15], [26, 15], [29, 21], [33, 3], [37, 25],
    [41, 14], [47, 14], [52, 9], [56, 15], [64, 15],
  ];
  const all: string[] = [];
  for (let rep = -1; rep <= 1; rep++) {
    for (const [x, y] of pts) {
      const px = x + rep * 64 + shift;
      if (px >= -4 && px <= 124) all.push(`${px.toFixed(1)},${y}`);
    }
  }
  return all.join(' ');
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
    (props.state.withdrawing ? 22 : 0) +
    (w.ammo === 0 ? 9 : 0) +
    recoilT * 6;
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

function isActivePart(enemyUid: string, part: Part): boolean {
  return isHoveredPart(enemyUid, part) || isPreselectedPart(enemyUid, part);
}

function enemyHasRecentHit(enemyUid: string): boolean {
  return activeStrikes.value.some(
    (item) => item.strike.enemy === enemyUid && item.strike.kind !== 'hurt' && item.age < 260,
  );
}

function enemyVisual(enemy: HudEnemy) {
  return resolveEnemyVisual(enemy, enemyHasRecentHit(enemy.uid));
}

function enemyRegions(enemy: HudEnemy) {
  const v = enemyVisual(enemy);
  return enemyPartBoxes(v.sheet, v.pose, enemy.parts);
}

function enemyHitLayerStyle(enemy: HudEnemy) {
  const p = stableProjectedMap.value.get(enemy.uid);
  if (!p) return {};
  return {
    left: pct(p.baseX),
    top: pct(p.baseY),
    height: pct(p.height),
    zIndex: p.zIndex + 12,
  };
}

function enemyActorStyle(enemy: HudEnemy) {
  const p = projectedMap.value.get(enemy.uid);
  const v = enemyVisual(enemy);
  if (!p) return {};
  return {
    left: pct(p.x),
    top: pct(p.y),
    height: pct(p.height),
    zIndex: p.zIndex,
    backgroundImage: `url(${spriteUrls[v.sheet]})`,
    backgroundPosition: `${v.pose * 25}% bottom`,
  };
}

function enemyBadgeStyle(enemy: HudEnemy) {
  const p = projectedMap.value.get(enemy.uid);
  if (!p) return {};
  return {
    left: pct(clamp(p.baseX, 0.14, 0.86)),
    top: pct(clamp(p.headY - 0.012, 0.12, 0.56)),
    zIndex: 100 + Math.round(p.zIndex / 30),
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
    top: pct(clamp(p.footY - 0.1, 0.52, 0.82)),
  };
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

const selectedCaseItem = computed(
  () => caseLayout.value.items.find((i) => i.uid === selectedCaseUid.value) ?? null,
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
  return props.state.board.items.find((i) => i.uid === props.state.blade)?.name ?? '短刀';
});

const activeBladeArt = computed(() => resolveItemArt(activeBladeName.value, props.state.knife));

const knifePct = computed(() => clamp((props.state.knife / 20) * 100, 0, 100));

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
  return enemy.parts.map((p) => labels[p.part]).join(' / ');
}

function updateStageSize() {
  if (!stageEl.value) return;
  const rect = stageEl.value.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    stageSize.value = { width: rect.width, height: rect.height };
    corridor3d?.resize(rect.width, rect.height);
  }
}

function initCorridor3D() {
  if (!corridorHostEl.value || corridor3d) return;
  try {
    corridor3d = new Corridor3D(corridorHostEl.value);
    useFallbackBackdrop.value = false;
    updateStageSize();
  } catch {
    corridor3d = null;
    useFallbackBackdrop.value = true;
  }
}

function disposeCorridor3D() {
  if (corridor3d) {
    corridor3d.dispose();
    corridor3d = null;
  }
}

function tickFrame(ts: number) {
  const dt = lastFrameTs > 0 ? Math.min(0.06, (ts - lastFrameTs) / 1000) : 0.016;
  lastFrameTs = ts;
  animTimeMs.value = ts;

  // Smooth decay for muzzle flash, recoil kick, hit trauma shake and parry bounce
  muzzleFlash.value = Math.max(0, muzzleFlash.value - dt * 11);
  recoilKick.value = Math.max(0, recoilKick.value - dt * 4.2);
  hitShake.value = Math.max(0, hitShake.value - dt * 2.8);
  parryFlash.value = Math.max(0, parryFlash.value - dt * 4.8);

  if (corridor3d && !props.state.paused) {
    const danger =
      maxThreatTone.value === 'critical'
        ? 1
        : maxThreatTone.value === 'hot'
          ? 0.55
          : isLowHp.value
            ? 0.4
            : 0;
    corridor3d.render({
      timeMs: ts,
      closestDistance: closestDistance.value,
      withdrawing: props.state.withdrawing,
      retreatRatio: clamp(props.state.retreat / Math.max(1, props.state.exit), 0, 1),
      lightX: lightPos.value.x,
      lightY: lightPos.value.y,
      muzzleFlash: muzzleFlash.value,
      recoilKick: recoilKick.value,
      hitShake: hitShake.value,
      parryFlash: parryFlash.value,
      dangerIntensity: danger,
      reducedMotion: reducedMotion.value,
    });
  }

  rafId = requestAnimationFrame(tickFrame);
}

watch(
  () => props.state.paused,
  (paused) => {
    if (paused) {
      disposeCorridor3D();
    } else {
      requestAnimationFrame(() => {
        initCorridor3D();
        updateStageSize();
      });
    }
  },
);

onMounted(() => {
  reducedMotion.value =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  ensureSpriteLoaded('default');
  ensureSpriteLoaded('brute');
  if (!props.state.paused) {
    initCorridor3D();
  }
  updateStageSize();
  if (typeof ResizeObserver !== 'undefined' && stageEl.value) {
    resizeObserver = new ResizeObserver(() => updateStageSize());
    resizeObserver.observe(stageEl.value);
  }
  rafId = requestAnimationFrame(tickFrame);
});

onUnmounted(() => {
  cancelAnimationFrame(rafId);
  disposeCorridor3D();
  resizeObserver?.disconnect();
  resizeObserver = null;
});
</script>

<template>
  <section
    class="hud-shell"
    :class="{
      'is-low-hp': isLowHp,
      'is-warn': maxThreatTone === 'hot',
      'is-critical': maxThreatTone === 'critical',
      'is-injured': recentInjury,
    }"
    @contextmenu.prevent="onContextCancel"
  >
    <!-- Minimal Borderless Top Utility & Urgent Warning Overlay -->
    <div class="hud-top-overlay">
      <div class="hud-top-left-spacer" />

      <div class="hud-top-center">
        <div v-if="urgentEnemy" class="hud-threat-banner is-alert">
          <strong>{{ urgentEnemy.uid }} {{ urgentEnemy.pursuing ? '狂暴逼近' : '即将命中' }}</strong>
          <span>{{ formatSeconds(urgentEnemy.windup - urgentEnemy.charge) }}</span>
          <em class="hud-parry-key">空格 弹反</em>
        </div>
        <div v-else-if="state.guardRemaining > 0" class="hud-threat-banner is-guard">
          <strong>短刀格挡</strong>
          <span>{{ formatSeconds(state.guardRemaining) }}</span>
        </div>
        <div v-else-if="state.preselected" class="hud-threat-banner is-preselect">
          <strong>预选 {{ state.preselected.enemy }} · {{ labels[state.preselected.part] }}</strong>
          <span>右键取消</span>
        </div>
      </div>

      <div class="hud-top-right">
        <span class="hud-ctrl-muted" title="武器控制点数">控制 {{ state.used }}/{{ state.capacity }}</span>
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
    </div>

    <!-- RE4R 7×5 Aluminum & Charcoal Foam Attache Case -->
    <div v-if="state.paused" class="hud-pause" role="dialog" aria-label="战术暂停 · 手提箱">
      <div class="hud-case-pane">
        <div class="hud-case-head">
          <h2>手提箱 · {{ state.board.cols }}×{{ state.board.rows }}</h2>
          <span>{{ occupiedCells }} / {{ caseBgCells }} 格 · 战中锁定</span>
        </div>

        <div class="hud-case-wrap">
          <!-- Layer 1: 35 recessed foam slot cells (.board keeps E2E 35-slot contract) -->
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

          <!-- Layer 2: Full-bleed photorealistic multi-cell item tiles -->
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
              :class="{
                'is-selected': selectedCaseUid === item.uid,
                'is-blade': item.isBlade,
                'is-active-weapon': item.isActiveWeapon,
                'is-linked': item.isAdjacentToActiveWeapon,
                'is-consumed': item.consumed,
              }"
              :style="{
                gridColumn: `${item.minX + 1} / span ${item.spanW}`,
                gridRow: `${item.minY + 1} / span ${item.spanH}`,
              }"
              :title="`${item.name} (${item.spanW}×${item.spanH})`"
              @click="selectedCaseUid = item.uid"
            >
              <img
                class="tile-photo"
                :class="{ 'is-rotated-horiz': item.category === 'blade' && item.spanW > item.spanH }"
                :src="resolveItemArt(item.name, item.durability)"
                :alt="item.name"
              />
              <div class="tile-scrim" aria-hidden="true" />
              <span v-if="item.boundSlots.length" class="tile-slot-badges">
                <b v-for="s in item.boundSlots" :key="s">{{ s }}</b>
              </span>
              <span v-if="item.isBlade" class="tile-flag is-blade-flag">防</span>
              <span v-else-if="item.isActiveWeapon" class="tile-flag is-grip-flag">握</span>
              <span v-else-if="item.isAdjacentToActiveWeapon" class="tile-flag is-link-flag">✦</span>
              <span class="tile-name">{{ item.name }}</span>
              <em v-if="item.durability !== undefined" class="tile-meta">{{ item.durability }}</em>
              <em v-else-if="item.consumed" class="tile-meta">空</em>
            </button>
          </div>

          <!-- Layer 3: Subtle gold adjacency wires to active weapon -->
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

      <!-- Right-Hand RE4R Inspector Pane -->
      <aside class="hud-inspector-pane">
        <div v-if="selectedCaseItem" class="hud-inspector-card">
          <div class="hud-inspector-hero">
            <img :src="resolveItemArt(selectedCaseItem.name, selectedCaseItem.durability)" :alt="selectedCaseItem.name" />
            <div class="hud-inspector-caption">
              <strong>{{ selectedCaseItem.name }}</strong>
              <small>
                {{ categoryLabels[selectedCaseItem.category] }} · {{ selectedCaseItem.spanW }}×{{ selectedCaseItem.spanH }} 格
                <template v-if="selectedCaseItem.durability !== undefined"> · 耐久 {{ selectedCaseItem.durability }}</template>
                <template v-if="selectedCaseItem.isAdjacentToActiveWeapon"> · 邻接生效</template>
              </small>
            </div>
          </div>

          <template v-if="selectedCaseItem.bindable && !selectedCaseItem.consumed">
            <div class="hud-inspector-sub">点击槽位绑定至快捷栏</div>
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
                <img
                  v-if="!slot.disabled && slot.name"
                  class="hud-bind-thumb"
                  :src="resolveItemArt(slot.name)"
                  alt=""
                />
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
            {{ selectedCaseItem.isBlade ? '当前防御刀（空格格挡）' : '设为防御刀（空格格挡）' }}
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

    <!-- Full-Bleed Live / Simulated 3D Corridor Stage -->
    <div v-else ref="stageEl" class="hud-stage" @pointermove="onStagePointerMove">
      <div class="hud-world-layer" :style="worldTransformStyle">
        <div class="hud-corridor" aria-hidden="true">
          <div ref="corridorHostEl" class="hud-corridor-3d" />
          <img
            v-if="useFallbackBackdrop && fallbackBackdropUrl"
            class="hud-corridor-img"
            :src="fallbackBackdropUrl"
            alt=""
          />
          <div class="hud-corridor-vignette" />
        </div>

        <!-- Enemies (one <article> per living enemy) — Direction A Silhouette Targeting -->
        <article v-for="enemy in livingEnemies" :key="enemy.uid" class="hud-enemy">
          <div
            class="hud-actor"
            :class="{
              'is-unknown': enemyVisual(enemy).unknown,
              'is-hovered': focusedEnemyUid === enemy.uid,
              'is-hit': !reducedMotion && enemyHasRecentHit(enemy.uid),
              'is-down': enemy.down > 0,
            }"
            :style="enemyActorStyle(enemy)"
          >
            <svg class="hud-silhouette-svg" viewBox="0 0 160 300" preserveAspectRatio="xMidYMid meet">
              <!-- Pixel-exact silhouette highlight contour (hidden when idle, glows on hover/preselect) -->
              <path
                v-for="r in enemyRegions(enemy)"
                :key="`sil-${enemy.uid}-${r.part}`"
                class="hud-sil-path"
                :class="[
                  `is-${r.part}`,
                  { 'is-active': isActivePart(enemy.uid, r.part) },
                ]"
                :d="getSilhouettePaths(enemy)[r.part] || ''"
              />
            </svg>
          </div>

          <!-- Decoupled stable hit-target layer (prevents walk-sway click wobble in live combat) -->
          <div class="hud-hit-layer" :style="enemyHitLayerStyle(enemy)">
            <svg viewBox="0 0 160 300" preserveAspectRatio="xMidYMid meet">
              <rect
                v-for="r in enemyRegions(enemy)"
                :key="`hit-${enemy.uid}-${r.part}`"
                class="hud-sil-hit"
                :x="r.x - r.w / 2"
                :y="r.y - r.h / 2"
                :width="r.w"
                :height="r.h"
                :data-testid="`hud-${enemy.uid}-${r.part}`"
                role="button"
                tabindex="0"
                :aria-label="`瞄准 ${enemy.uid} ${labels[r.part]}`"
                @pointerenter="hoverTarget = { enemy: enemy.uid, part: r.part }"
                @pointerleave="hoverTarget = null"
                @click="onAim(enemy.uid, r.part)"
                @keydown.enter.space.prevent="onAim(enemy.uid, r.part)"
              />
            </svg>
          </div>

          <span v-if="enemyVisual(enemy).unknown" class="hud-unknown-mark" :style="unknownMarkStyle(enemy)">?</span>

          <!-- Minimal Borderless Overhead Enemy Micro-Readout -->
          <div
            class="hud-enemy-badge"
            :class="{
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
            <div
              v-if="enemy.down > 0 || enemy.pursuing || (enemy.charge > 0 && windupTone(enemy) === 'critical')"
              class="hud-badge-alert"
            >
              <span v-if="enemy.down > 0" class="is-down">跪倒 {{ formatSeconds(enemy.down) }}</span>
              <span v-else-if="enemy.pursuing" class="is-pursuit">狂暴逼近</span>
              <span v-else class="is-critical">空格 · 弹反</span>
            </div>
            <span v-else-if="enemy.ranged" class="hud-badge-hint">{{ distanceBandHint(enemy.distance).label }} · 远程</span>
          </div>

          <!-- Execution Trigger -->
          <button
            v-if="enemy.executable"
            type="button"
            class="hud-execute-btn"
            :style="executeBtnStyle(enemy)"
            @click="emit('intent', { type: 'execute', enemy: enemy.uid })"
          >
            [F] 处决 · {{ formatSeconds(enemy.down) }}
          </button>
        </article>

        <!-- Crimson Laser Sight Beam (Hover or Preselect only) -->
        <svg
          v-if="laserLine"
          class="hud-leaders"
          :viewBox="`0 0 ${stageSize.width} ${stageSize.height}`"
          aria-hidden="true"
        >
          <line
            class="hud-laser-beam"
            :x1="laserLine.x1"
            :y1="laserLine.y1"
            :x2="laserLine.x2"
            :y2="laserLine.y2"
          />
          <circle class="hud-laser-dot" :cx="laserLine.x2" :cy="laserLine.y2" r="3.6" />
        </svg>

        <!-- Single Minimal RE4R Reticle Bracket Ring & Micro-Tooltip (zero idle labels) -->
        <div
          v-if="activeTarget"
          class="hud-reticle-ring"
          :class="{ 'is-weak': activeTarget.part === 'weak' }"
          :style="{ left: pct(activeTarget.anchor.x), top: pct(activeTarget.anchor.y) }"
          aria-hidden="true"
        />
        <div
          v-if="activeTarget"
          class="hud-reticle-tip"
          :class="{
            'is-left': activeTarget.tip.side === 'left',
            'is-weak': activeTarget.part === 'weak',
            'is-shell': activeTarget.part === 'shell',
          }"
          :style="{ left: pct(activeTarget.tip.x), top: pct(activeTarget.tip.y) }"
          aria-hidden="true"
        >
          <span>{{ labels[activeTarget.part] }}</span>
          <small>{{ activeTarget.enemy.distance.toFixed(1) }}m</small>
        </div>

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
                left: pct(clamp(strikePoint(entry.strike).x + (entry.strike.kind === 'hurt' ? 0 : 0.04), 0.14, 0.86)),
                top: pct(clamp(strikePoint(entry.strike).y - (reducedMotion ? 0 : entry.progress * 0.08) + idx * 0.06, 0.16, 0.82)),
                opacity: entry.progress > 0.7 ? (1 - entry.progress) / 0.3 : 1,
              }"
            >
              <span v-if="entry.strike.feedback" class="hud-pop-mark">{{ entry.strike.feedback }}</span>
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

        <!-- First-Person Foreground Weapon -->
        <div v-if="gripStyle && weaponVisual" class="hud-foreground" aria-hidden="true">
          <div
            class="hud-grip"
            :class="[
              `kind-${weaponVisual.kind}`,
              {
                'is-guard': state.guardRemaining > 0,
                'is-empty': isWeaponEmpty,
              },
            ]"
            :style="gripStyle"
          />
        </div>
      </div>

      <!-- Unified Cold Atmosphere & Injury Vignette -->
      <div class="hud-stage-atmosphere" aria-hidden="true" />
      <div class="hud-danger-vignette" aria-hidden="true" />

      <!-- Withdraw Progress Banner -->
      <div v-if="state.retreat > 0 || state.withdrawing" class="hud-exit-overlay">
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

      <!-- Bottom Borderless RE2R / RE4R Survival HUD Bar -->
      <footer class="hud-bottom-hud" :inert="state.paused || !!state.outcome">
        <!-- Bottom-Left: RE2R ECG Heartbeat Monitor -->
        <div class="hud-ecg-block" :class="`ecg-${ecgTone}`">
          <div class="hud-ecg-top">
            <div class="hud-ecg-wave" aria-hidden="true">
              <svg viewBox="0 0 120 28" preserveAspectRatio="none">
                <polyline :points="ecgPolyline" />
              </svg>
            </div>
            <span class="hud-ecg-status">{{ ecgLabel }}</span>
          </div>
          <div class="hud-vital-bars">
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
        </div>

        <!-- Bottom-Center: Smoked Translucent Quick-Belt + Flanks -->
        <div class="hud-footer-dock">
          <button
            type="button"
            class="hud-action-chip"
            :class="{ 'is-active': state.guardRemaining > 0 }"
            :disabled="!state.canGuard"
            @click="emit('intent', { type: 'guard' })"
          >
            <img class="hud-action-thumb" :src="activeBladeArt" :alt="activeBladeName" />
            <div class="hud-action-copy">
              <b>格挡</b>
              <small>{{ guardStatusText }}</small>
              <div class="hud-action-durability"><i :style="{ width: knifePct + '%' }" /></div>
            </div>
          </button>

          <div class="hud-belt">
            <button
              v-for="(slot, index) in state.slots"
              :key="index"
              type="button"
              class="hud-slot-btn"
              :class="{ 'is-picked': slot.uid === state.selected && !slot.disabled }"
              :disabled="slot.disabled"
              :title="slot.name"
              @click="emit('intent', { type: 'slot', index })"
            >
              <span class="hud-slot-key">{{ index + 1 }}</span>
              <img
                v-if="!slot.disabled"
                class="hud-slot-photo"
                :src="resolveItemArt(slot.name)"
                :alt="slot.name"
              />
              <span v-else class="hud-slot-empty">—</span>
            </button>
          </div>

          <button
            type="button"
            class="hud-action-chip is-withdraw"
            :class="{ 'is-active': state.withdrawing }"
            :disabled="!state.canWithdraw"
            @pointerdown="startWithdraw"
            @pointerup="endWithdraw"
            @pointercancel="endWithdraw"
            @lostpointercapture="endWithdraw"
          >
            <span class="hud-key">S</span>
            <div class="hud-action-copy">
              <b>{{ state.withdrawing ? '撤离中' : '撤离' }}</b>
              <small>{{ state.retreat > 0 ? formatSeconds(state.retreat) : '按住' }}</small>
            </div>
          </button>
        </div>

        <!-- Bottom-Right: RE4R Circular Cooldown Arc & Bold Ammo Readout -->
        <div
          v-if="state.weapon"
          class="hud-weapon-corner"
          :class="{ 'is-ready': isWeaponReady, 'is-empty': isWeaponEmpty }"
          data-testid="hud-weapon"
        >
          <div class="hud-weapon-text">
            <span class="hud-weapon-name">{{ state.weapon.name }}</span>
            <span class="hud-weapon-sub">
              {{ state.weapon.draw > 0 ? '举枪' : state.weapon.status }}
              <template v-if="state.weapon.draw > 0 || state.weapon.remaining > 0">
                · {{ formatSeconds(state.weapon.draw || state.weapon.remaining) }}
              </template>
            </span>
            <div v-if="state.weapon.cores.length" class="hud-weapon-cores">
              <span
                v-for="core in state.weapon.cores"
                :key="core.uid"
                class="hud-core-pill"
                :class="{ 'is-cooling': core.remaining > 0 }"
              >
                {{ core.name }} {{ core.remaining > 0 ? formatSeconds(core.remaining) : '就绪' }}
              </span>
            </div>
          </div>
          <div class="hud-weapon-ring">
            <svg viewBox="0 0 68 68" aria-hidden="true">
              <circle class="hud-ring-track" cx="34" cy="34" :r="RING_R" />
              <circle
                class="hud-ring-fill"
                cx="34"
                cy="34"
                :r="RING_R"
                :stroke-dasharray="RING_CIRC"
                :stroke-dashoffset="ringDashOffset"
              />
            </svg>
            <div
              class="hud-weapon-ammo"
              :class="{
                'is-empty': state.weapon.ammo === 0,
                'is-low': state.weapon.ammo !== null && state.weapon.ammo > 0 && state.weapon.ammo <= 3,
              }"
            >
              {{ weaponAmmoText }}
            </div>
          </div>
        </div>
        <div v-else />
      </footer>
    </div>
  </section>
</template>
