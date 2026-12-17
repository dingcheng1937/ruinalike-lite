<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { readFlag } from '@core/engine/conditions';
import {
  getLocationFloorId,
  getRegionFloors,
  getRoomCompletionStatus,
  isCrossFloorRoad,
  isRoadOpen,
  isRoadDiscovered,
} from '@core/engine/routes';
import type { FloorMapDef, LocationDef, RoadDef } from '@core/engine/types';
import { resolveAsset, useGameStore } from '@core/stores/game';

import { placeLabel } from '@core/engine/map-layout';
import { useSettingsStore } from '@core/stores/settings';

const settings = useSettingsStore();
const store = useGameStore();
const viewportEl = ref<HTMLElement | null>(null);
const fogCanvasEl = ref<HTMLCanvasElement | null>(null);

const floors = computed<FloorMapDef[]>(() => getRegionFloors(store.bundle.region));
const currentFloorId = computed(() =>
  getLocationFloorId(store.bundle.region, store.curLocation),
);
const activeFloorId = ref<string>(currentFloorId.value);
const activeFloor = computed<FloorMapDef>(
  () => floors.value.find((f) => f.id === activeFloorId.value) ?? floors.value[0],
);

const mapW = computed(() => activeFloor.value?.size[0] ?? 1152);
const mapH = computed(() => activeFloor.value?.size[1] ?? 864);
const mapImgSrc = computed(() => resolveAsset(activeFloor.value?.image ?? ''));

const zoom = ref(activeFloor.value?.initialZoom ?? 0.72);
const panX = ref(0);
const panY = ref(0);
let dragging = false;
const limited = computed(() => activeFloor.value?.fog?.revealAdjacentOnly);
let dragStartX = 0;
let dragStartY = 0;
let panStartX = 0;
let panStartY = 0;
let resizeObs: ResizeObserver | null = null;

function locById(id: string): LocationDef | undefined {
  return store.bundle.region.locations.find((l) => l.id === id);
}

function selectFloor(floorId: string) {
  if (activeFloorId.value === floorId) return;
  activeFloorId.value = floorId;
  void nextTick(() => {
    centerOnMap();
    drawFog();
  });
}

function incompleteCountForFloor(floorId: string): number {
  return store.visibleLocations.filter((loc) => {
    if (getLocationFloorId(store.bundle.region, loc) !== floorId) return false;
    return getRoomCompletionStatus(loc, store.evalCtx, store.visited) === 'incomplete';
  }).length;
}

function centerOnMap() {
  const el = viewportEl.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const points = limited.value ? floorLocations.value.map(loc => loc.pos) : [];
  if (points.length) {
    for (const { road } of renderedRoads.value) points.push(...(road.waypoints ?? []));
  }
  const xs = points.map(p => p[0]);
  const ys = points.map(p => p[1]);
  const left = points.length ? Math.min(...xs) - 130 : 0;
  const right = points.length ? Math.max(...xs) + 130 : mapW.value;
  const top = points.length ? Math.min(...ys) - 105 : 0;
  const bottom = points.length ? Math.max(...ys) + 105 : mapH.value;
  const fitZoom = Math.min(rect.width / (right - left), rect.height / (bottom - top)) * 0.94;
  const minZ = activeFloor.value?.minZoom ?? 0.5;
  const maxZ = activeFloor.value?.maxZoom ?? 1.5;
  const nextZoom = Math.max(minZ, Math.min(maxZ, fitZoom));
  zoom.value = Number(nextZoom.toFixed(3));
  panX.value = Math.round((rect.width - (left + right) * nextZoom) / 2);
  panY.value = Math.round((rect.height - (top + bottom) * nextZoom) / 2);
}

function adjustZoom(delta: number) {
  const el = viewportEl.value;
  const minZ = activeFloor.value?.minZoom ?? 0.5;
  const maxZ = activeFloor.value?.maxZoom ?? 1.5;
  const prevZoom = zoom.value;
  const nextZoom = Math.max(minZ, Math.min(maxZ, Number((prevZoom + delta).toFixed(3))));
  if (!el || nextZoom === prevZoom) {
    zoom.value = nextZoom;
    return;
  }
  const rect = el.getBoundingClientRect();
  const cx = rect.width / 2;
  const cy = rect.height / 2;
  const worldX = (cx - panX.value) / prevZoom;
  const worldY = (cy - panY.value) / prevZoom;
  zoom.value = nextZoom;
  panX.value = Math.round(cx - worldX * nextZoom);
  panY.value = Math.round(cy - worldY * nextZoom);
}

function onWheel(e: WheelEvent) {
  e.preventDefault();
  adjustZoom(e.deltaY < 0 ? 0.08 : -0.08);
}

function onPointerDown(e: PointerEvent) {
  if ((e.target as HTMLElement)?.closest('button')) return;
  if (e.button !== 0 || !e.isPrimary) return;
  viewportEl.value?.setPointerCapture(e.pointerId);
  dragging = true;
  dragStartX = e.clientX;
  dragStartY = e.clientY;
  panStartX = panX.value;
  panStartY = panY.value;
}

function onPointerMove(e: PointerEvent) {
  if (!dragging) return;
  const dx = e.clientX - dragStartX;
  const dy = e.clientY - dragStartY;
  panX.value = panStartX + dx;
  panY.value = panStartY + dy;
}

function onPointerUp() {
  dragging = false;
}

interface RenderedRoad {
  road: RoadDef;
  pointsAttr: string;
  midpoint: [number, number];
  lockPos: [number, number];
  hazardPos: [number, number];
  open: boolean;
  frontier: boolean;
  cleared: boolean;
  showBadge: boolean;
  showHazard: boolean;
}

const floorLocations = computed<LocationDef[]>(() =>
  store.visibleLocations.filter(
    (loc) => getLocationFloorId(store.bundle.region, loc) === activeFloorId.value,
  ),
);

const renderedRoads = computed<RenderedRoad[]>(() => {
  const visibleIds = new Set(floorLocations.value.map((l) => l.id));
  const out: RenderedRoad[] = [];

  for (const road of store.bundle.region.roads) {
    if (isCrossFloorRoad(store.bundle.region, road)) continue;
    const from = locById(road.from);
    const to = locById(road.to);
    if (!from || !to) continue;

    const fromVis = visibleIds.has(from.id);
    const toVis = visibleIds.has(to.id);
    if (!fromVis && !toVis) continue;

    const open = isRoadOpen(road, store.evalCtx);
    if (limited.value && (!fromVis || !toVis || !isRoadDiscovered(road, store.evalCtx, store.visited))) continue;
    const fromVisited = Boolean(store.visited[from.id]);
    const toVisited = Boolean(store.visited[to.id]);
    const frontier = open && ((fromVis && !fromVisited) || (toVis && !toVisited));

    if (!open && !fromVisited && !toVisited) continue;

    const pts = [from.pos, ...(road.waypoints ?? []), to.pos];
    const pointsAttr = pts.map((p) => `${p[0]},${p[1]}`).join(' ');
    const midIdx = Math.floor(pts.length / 2);
    const midpoint: [number, number] =
      pts.length % 2 === 1
        ? pts[midIdx]
        : [
            Math.round((pts[midIdx - 1][0] + pts[midIdx][0]) / 2),
            Math.round((pts[midIdx - 1][1] + pts[midIdx][1]) / 2),
          ];

    const showBadge = !open && Boolean(road.lockBadge) && (fromVisited || toVisited);
    const showHazard = open && Boolean(road.hazardTag) && (fromVis || toVis);
    const bothLabels = showBadge && showHazard;
    const cleared =
      fromVisited &&
      toVisited &&
      getRoomCompletionStatus(from, store.evalCtx, store.visited) === 'cleared' &&
      getRoomCompletionStatus(to, store.evalCtx, store.visited) === 'cleared';

    out.push({
      road,
      pointsAttr,
      midpoint,
      lockPos: [midpoint[0], midpoint[1] - (bothLabels ? 11 : 0)],
      hazardPos: [midpoint[0], midpoint[1] + (bothLabels ? 12 : 6)],
      open,
      frontier,
      cleared,
      showBadge,
      showHazard,
    });
  }
  return out;
});

function hazardIcon(tone?: string): string {
  return tone === 'info' ? '↪' : '⚠';
}

interface CrossFloorPortal {
  road: RoadDef;
  anchor: LocationDef;
  target: LocationDef;
  targetFloor: FloorMapDef;
  pos: [number, number];
  directionIcon: string;
  open: boolean;
  oneWayLockedReverse: boolean;
  label: string;
}

const crossFloorPortals = computed<CrossFloorPortal[]>(() => {
  const floorIndex = new Map(floors.value.map((f, i) => [f.id, i]));
  const curOrder = floorIndex.get(activeFloorId.value) ?? 0;
  const visibleMap = new Map(store.visibleLocations.map((l) => [l.id, l]));
  const perAnchorCount = new Map<string, number>();
  const portals: CrossFloorPortal[] = [];

  for (const road of store.bundle.region.roads) {
    if (!isCrossFloorRoad(store.bundle.region, road)) continue;
    const from = locById(road.from);
    const to = locById(road.to);
    if (!from || !to) continue;

    const fromFloor = getLocationFloorId(store.bundle.region, from);
    const toFloor = getLocationFloorId(store.bundle.region, to);
    let anchor: LocationDef;
    let target: LocationDef;
    let targetFloorId: string;
    let oneWayLockedReverse = false;

    if (fromFloor === activeFloorId.value) {
      anchor = from;
      target = to;
      targetFloorId = toFloor;
    } else if (toFloor === activeFloorId.value) {
      anchor = to;
      target = from;
      targetFloorId = fromFloor;
      oneWayLockedReverse = road.bidirectional === false;
    } else {
      continue;
    }

    if (!visibleMap.has(anchor.id)) continue;
    const open = isRoadOpen(road, store.evalCtx);
    if (limited.value && (!visibleMap.has(target.id) || oneWayLockedReverse || !isRoadDiscovered(road, store.evalCtx, store.visited))) continue;
    const anchorVisited = Boolean(store.visited[anchor.id]);
    const targetVisited = Boolean(store.visited[target.id]);
    if (!open && !anchorVisited && !targetVisited) continue;
    if (oneWayLockedReverse && !targetVisited && !anchorVisited) continue;

    const targetFloor = floors.value.find((f) => f.id === targetFloorId) ?? floors.value[0];
    const targetOrder = floorIndex.get(targetFloorId) ?? 0;
    const directionIcon =
      road.kind === 'drop'
        ? oneWayLockedReverse
          ? '⛔'
          : '⤵'
        : targetOrder > curOrder
          ? '▲'
          : targetOrder < curOrder
            ? '▼'
            : '⇅';
    const slotIdx = perAnchorCount.get(anchor.id) ?? 0;
    perAnchorCount.set(anchor.id, slotIdx + 1);

    portals.push({
      road,
      anchor,
      target,
      targetFloor,
      pos: [anchor.pos[0], anchor.pos[1] + 29 + slotIdx * 24],
      directionIcon,
      open: open && !oneWayLockedReverse,
      oneWayLockedReverse,
      label: `${directionIcon} ${targetFloor.shortLabel ?? targetFloor.label} · ${target.name}`,
    });
  }
  return portals;
});

function pinMeta(loc: LocationDef) {
  const isCurrent = loc.id === store.currentLocation;
  const status = getRoomCompletionStatus(loc, store.evalCtx, store.visited);
  const visited = status !== 'unexplored';
  const resolved = status === 'cleared';
  const frontier = status === 'unexplored' && !isCurrent;
  const incomplete = status === 'incomplete';
  const highlighted = store.highlightedMapTarget === loc.id;
  return { isCurrent, visited, resolved, frontier, incomplete, status, highlighted };
}

function lockBadgeIcon(kind?: string): string {
  switch (kind) {
    case 'spade':
      return '♠';
    case 'club':
      return '♣';
    case 'heart':
      return '♥';
    case 'diamond':
      return '♦';
    case 'chain':
      return '⛓';
    case 'knife':
      return '🔪';
    case 'shutter':
      return '🚧';
    case 'fuse':
      return '⚡';
    default:
      return '🔒';
  }
}

function drawFog() {
  const canvas = fogCanvasEl.value;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = mapW.value;
  const h = mapH.value;
  const fog = activeFloor.value?.fog;
  const fogColor = fog?.color ?? '#090d14';
  const hasBlueprint = Boolean(fog?.blueprintFlag && readFlag(store.flags, fog.blueprintFlag));
  const baseOpacity = hasBlueprint ? (fog?.blueprintOpacity ?? 0.54) : (fog?.opacity ?? 0.9);
  const exploredOpacity = fog?.exploredOpacity ?? 0.34;
  const defaultRad = fog?.defaultRadius ?? [175, 135];
  const corridorW = fog?.corridorWidth ?? 56;

  ctx.clearRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = baseOpacity;
  ctx.fillStyle = fogColor;
  ctx.fillRect(0, 0, w, h);

  ctx.globalCompositeOperation = 'destination-out';

  const punchEllipse = (cx: number, cy: number, rx: number, ry: number, strength: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / Math.max(1, rx));
    const grad = ctx.createRadialGradient(0, 0, rx * 0.25, 0, 0, rx);
    grad.addColorStop(0, `rgba(0,0,0,${strength})`);
    grad.addColorStop(0.7, `rgba(0,0,0,${strength * 0.72})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  for (const { road, open } of renderedRoads.value) {
    if (!open) continue;
    const from = locById(road.from);
    const to = locById(road.to);
    if (!from || !to) continue;
    if (getLocationFloorId(store.bundle.region, from) !== activeFloorId.value) continue;
    if (!store.visited[from.id] && !store.visited[to.id]) continue;
    const pts = [from.pos, ...(road.waypoints ?? []), to.pos];
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = corridorW;
    ctx.strokeStyle = 'rgba(0,0,0,0.68)';
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
    ctx.restore();
  }

  for (const loc of floorLocations.value) {
    const isCur = loc.id === store.currentLocation;
    const isVisited = Boolean(store.visited[loc.id]);
    if (!limited.value && !isCur && !isVisited) continue;
    const [rx, ry] = loc.fogRadius ?? defaultRad;
    const clearStrength = isCur ? 1 : !isVisited ? 0.56 : Math.max(0.45, 1 - exploredOpacity);
    punchEllipse(loc.pos[0], loc.pos[1], rx, ry, clearStrength);
  }
}

function handlePinClick(locId: string) {
  void store.travelTo(locId);
}

watch(
  [() => store.currentLocation, () => store.viewMode],
  () => {
    if (store.viewMode === 'map' || currentFloorId.value !== activeFloorId.value) {
      activeFloorId.value = currentFloorId.value;
      void nextTick(() => {
        centerOnMap();
        drawFog();
      });
    }
  },
);

watch(
  [() => store.currentLocation, () => store.visited, () => store.flags, () => store.viewMode, activeFloorId],
  () => {
    window.requestAnimationFrame(drawFog);
  },
  { deep: true },
);

function arrangeLabels() {
  const world = viewportEl.value?.querySelector('.iso-map-world');
  if (!world) return;
  const measure = (el: HTMLElement) => ({
    x: parseFloat(el.style.left), y: parseFloat(el.style.top), w: el.offsetWidth, h: el.offsetHeight,
  });
  const occupied = Array.from(world.querySelectorAll<HTMLElement>('.iso-pin'), measure);
  for (const el of world.querySelectorAll<HTMLElement>('.iso-lock-badge,.iso-hazard-badge,.iso-cross-floor-btn')) {
    if (!el.offsetWidth) continue;
    const origin = measure(el);
    const pos = placeLabel(origin, occupied, mapW.value, mapH.value);
    el.style.translate = (pos.x - origin.x) + 'px ' + (pos.y - origin.y) + 'px';
    occupied.push(pos);
  }
}

watch([renderedRoads, crossFloorPortals, zoom, () => settings.fontScale, () => store.viewMode],
  arrangeLabels, { flush: 'post' });

onMounted(() => {
  arrangeLabels();
  centerOnMap();
  drawFog();
  if (viewportEl.value) {
    resizeObs = new ResizeObserver(() => {
      centerOnMap();
      drawFog();
      arrangeLabels();
    });
    resizeObs.observe(viewportEl.value);
  }
});

onUnmounted(() => {
  resizeObs?.disconnect();
});
</script>

<template>
  <section class="iso-world-stage" data-testid="iso-world-stage" aria-label="区域平面图">
    <header class="map-toolbar">
      <div class="map-toolbar-title">
        <span class="map-toolbar-badge">{{ limited ? "点击房间移动" : "平面图模式" }}</span>
        <div v-if="floors.length > 1" class="map-floor-tabs" role="tablist" aria-label="楼层切换">
          <button
            v-for="fl in floors"
            :key="fl.id"
            type="button"
            role="tab"
            :aria-selected="activeFloorId === fl.id"
            class="map-floor-tab"
            :class="{
              active: activeFloorId === fl.id,
              'has-player': currentFloorId === fl.id,
            }"
            :data-testid="`map-floor-tab-${fl.id}`"
            @click="selectFloor(fl.id)"
          >
            <span>{{ fl.shortLabel ?? fl.label }}</span>
            <span
              v-if="incompleteCountForFloor(fl.id) > 0"
              class="map-floor-pending"
              :title="`${incompleteCountForFloor(fl.id)} 个未清空房间`"
            >
              {{ incompleteCountForFloor(fl.id) }}
            </span>
          </button>
        </div>
        <strong>{{ store.curLocation?.name ?? store.bundle.manifest.title }}</strong>
        <span v-if="store.autoWalkHint" class="map-walk-hint">{{ store.autoWalkHint }}</span>
      </div>
      <div class="map-toolbar-controls">
        <button type="button" class="btn-mini" @click="adjustZoom(0.12)">+</button>
        <button type="button" class="btn-mini" @click="adjustZoom(-0.12)">-</button>
        <button type="button" class="btn-mini" @click="centerOnMap">居中</button>
        <button
          type="button"
          class="btn-mini primary"
          data-testid="map-enter-scene-btn"
          @click="store.viewMode = 'scene'"
        >
          进入房间视图 (M)
        </button>
      </div>
    </header>

    <div
      ref="viewportEl"
      class="iso-map-viewport"
      @wheel="onWheel"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @lostpointercapture="onPointerUp"
    >
      <div
        class="iso-map-world"
        :data-zoom-tier="zoom < 0.62 ? 'compact' : zoom >= 0.9 ? 'detail' : 'normal'"
        :style="{
          width: `${mapW}px`,
          height: `${mapH}px`,
          transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
        }"
      >
        <img :src="mapImgSrc" alt="区域平面图" class="iso-map-bg" draggable="false" />

        <canvas ref="fogCanvasEl" :width="mapW" :height="mapH" class="iso-fog-canvas" />

        <svg class="iso-roads-svg" :viewBox="`0 0 ${mapW} ${mapH}`">
          <g v-for="item in renderedRoads" :key="item.road.id" :data-testid="`iso-road-${item.road.id}`">
            <polyline
              v-if="item.frontier"
              :points="item.pointsAttr"
              class="iso-road-frontier"
              data-testid="iso-route-frontier"
            />
            <polyline
              v-else-if="item.open"
              :points="item.pointsAttr"
              class="iso-road-open"
              :class="{ shortcut: item.road.shortcut, 'is-cleared': item.cleared }"
            />
            <polyline
              v-else
              :points="item.pointsAttr"
              class="iso-road-locked"
            />
          </g>
        </svg>

        <div
          v-for="item in renderedRoads"
          :key="`badge-${item.road.id}`"
          v-show="item.showBadge"
          class="iso-lock-badge"
          :data-lock-kind="item.road.lockBadge?.kind ?? 'default'"
          :data-testid="`iso-lock-badge-${item.road.id}`"
          :style="{ left: `${item.lockPos[0]}px`, top: `${item.lockPos[1]}px` }"
          :title="item.road.lockBadge?.label"
        >
          {{ lockBadgeIcon(item.road.lockBadge?.kind) }} {{ item.road.lockBadge?.label }}
        </div>

        <div
          v-for="item in renderedRoads"
          :key="`hazard-${item.road.id}`"
          v-show="item.showHazard"
          class="iso-hazard-badge"
          :data-tone="item.road.hazardTag?.tone ?? 'warn'"
          :data-testid="`iso-hazard-badge-${item.road.id}`"
          :style="{ left: `${item.hazardPos[0]}px`, top: `${item.hazardPos[1]}px` }"
          :title="item.road.hazardTag?.label"
        >
          <span class="iso-hazard-icon" aria-hidden="true">{{ hazardIcon(item.road.hazardTag?.tone) }}</span>
          {{ item.road.hazardTag?.label }}
        </div>

        <button
          v-for="portal in crossFloorPortals"
          :key="`portal-${portal.road.id}`"
          type="button"
          class="iso-cross-floor-btn"
          :class="{ locked: !portal.open }"
          :data-testid="`iso-cross-floor-${portal.road.id}`"
          :style="{ left: `${portal.pos[0]}px`, top: `${portal.pos[1]}px` }"
          :title="portal.oneWayLockedReverse ? '单向通路（无法由此返回）' : `前往 ${portal.target.name}`"
          @click="handlePinClick(portal.target.id)"
        >
          {{ portal.open ? portal.label : `🔒 ${portal.label}` }}
        </button>

        <button
          v-for="loc in floorLocations"
          :key="loc.id"
          type="button"
          class="iso-pin"
          :class="{
            'is-current': pinMeta(loc).isCurrent,
            'is-frontier': pinMeta(loc).frontier,
            'is-unexplored': pinMeta(loc).status === 'unexplored',
            'is-incomplete': pinMeta(loc).incomplete,
            'is-cleared': pinMeta(loc).resolved,
            'is-resolved': pinMeta(loc).resolved,
            'is-highlighted': pinMeta(loc).highlighted,
          }"
          :data-status="pinMeta(loc).status"
          :data-testid="`iso-pin-${loc.id}`"
          :style="{ left: `${loc.pos[0]}px`, top: `${loc.pos[1]}px` }"
          @click="handlePinClick(loc.id)"
        >
          <span
            v-if="loc.mapRoomSize"
            class="iso-pin-footprint"
            aria-hidden="true"
            :style="{ width: loc.mapRoomSize[0] + 'px', height: loc.mapRoomSize[1] + 'px' }"
          />
          <span class="iso-pin-dot" aria-hidden="true" />
          <span class="iso-pin-label">{{ loc.name }}</span>
          <span v-if="pinMeta(loc).isCurrent" class="iso-pin-tag cur">当前</span>
          <span v-else-if="pinMeta(loc).frontier" class="iso-pin-tag">未探索</span>
          <span v-else-if="pinMeta(loc).incomplete" class="iso-pin-tag incomplete">未清空</span>
          <span v-else-if="pinMeta(loc).resolved" class="iso-pin-tag cleared">已清空</span>
        </button>
      </div>
    </div>
  </section>
</template>
