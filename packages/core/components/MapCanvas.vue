<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { evaluateCondition } from '@core/engine/conditions';
import { isRoadOpen } from '@core/engine/routes';
import type { LocationDef, RoadDef } from '@core/engine/types';
import { resolveAsset, useGameStore } from '@core/stores/game';

const store = useGameStore();
const viewportEl = ref<HTMLElement | null>(null);
const fogCanvasEl = ref<HTMLCanvasElement | null>(null);

const mapDef = computed(() => store.bundle.region.map);
const mapW = computed(() => mapDef.value.size[0]);
const mapH = computed(() => mapDef.value.size[1]);
const mapImgSrc = computed(() => resolveAsset(mapDef.value.image));

const zoom = ref(mapDef.value.initialZoom ?? 0.72);
const panX = ref(0);
const panY = ref(0);
let dragging = false;
let dragMoved = false;
let dragStartX = 0;
let dragStartY = 0;
let panStartX = 0;
let panStartY = 0;
let resizeObs: ResizeObserver | null = null;

function locById(id: string): LocationDef | undefined {
  return store.bundle.region.locations.find((l) => l.id === id);
}

function centerOnMap() {
  const el = viewportEl.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const fitZoom = Math.min(rect.width / mapW.value, rect.height / mapH.value) * 0.94;
  const minZ = mapDef.value.minZoom ?? 0.5;
  const maxZ = mapDef.value.maxZoom ?? 1.5;
  const nextZoom = Math.max(minZ, Math.min(maxZ, fitZoom));
  zoom.value = Number(nextZoom.toFixed(3));
  panX.value = Math.round((rect.width - mapW.value * nextZoom) / 2);
  panY.value = Math.round((rect.height - mapH.value * nextZoom) / 2);
}

function adjustZoom(delta: number) {
  const el = viewportEl.value;
  const minZ = mapDef.value.minZoom ?? 0.5;
  const maxZ = mapDef.value.maxZoom ?? 1.5;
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
  dragging = true;
  dragMoved = false;
  dragStartX = e.clientX;
  dragStartY = e.clientY;
  panStartX = panX.value;
  panStartY = panY.value;
}

function onPointerMove(e: PointerEvent) {
  if (!dragging) return;
  const dx = e.clientX - dragStartX;
  const dy = e.clientY - dragStartY;
  if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragMoved = true;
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
  open: boolean;
  frontier: boolean;
  showBadge: boolean;
}

const renderedRoads = computed<RenderedRoad[]>(() => {
  const visibleIds = new Set(store.visibleLocations.map((l) => l.id));
  const out: RenderedRoad[] = [];

  for (const road of store.bundle.region.roads) {
    const from = locById(road.from);
    const to = locById(road.to);
    if (!from || !to) continue;

    const fromVis = visibleIds.has(from.id);
    const toVis = visibleIds.has(to.id);
    if (!fromVis && !toVis) continue;

    const open = isRoadOpen(road, store.evalCtx);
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

    out.push({
      road,
      pointsAttr,
      midpoint,
      open,
      frontier,
      showBadge: !open && Boolean(road.lockBadge) && (fromVisited || toVisited),
    });
  }
  return out;
});

function pinMeta(loc: LocationDef) {
  const isCurrent = loc.id === store.currentLocation;
  const visited = Boolean(store.visited[loc.id]);
  const resolved = Boolean(loc.resolvedWhen && evaluateCondition(loc.resolvedWhen, store.evalCtx));
  const frontier = !visited && !isCurrent;
  const highlighted = store.highlightedMapTarget === loc.id;
  return { isCurrent, visited, resolved, frontier, highlighted };
}

function drawFog() {
  const canvas = fogCanvasEl.value;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = mapW.value;
  const h = mapH.value;
  const fog = mapDef.value.fog;
  const fogColor = fog?.color ?? '#090d14';
  const baseOpacity = fog?.opacity ?? 0.9;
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

  for (const road of store.bundle.region.roads) {
    if (!isRoadOpen(road, store.evalCtx)) continue;
    const from = locById(road.from);
    const to = locById(road.to);
    if (!from || !to) continue;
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

  for (const loc of store.visibleLocations) {
    const isCur = loc.id === store.currentLocation;
    const isVisited = Boolean(store.visited[loc.id]);
    if (!isCur && !isVisited) continue;
    const [rx, ry] = loc.fogRadius ?? defaultRad;
    const clearStrength = isCur ? 1 : Math.max(0.45, 1 - exploredOpacity);
    punchEllipse(loc.pos[0], loc.pos[1], rx, ry, clearStrength);
  }
}

function handlePinClick(locId: string) {
  if (dragMoved) return;
  void store.travelTo(locId);
}

watch(
  [() => store.currentLocation, () => store.visited, () => store.flags, () => store.viewMode],
  () => {
    window.requestAnimationFrame(drawFog);
  },
  { deep: true },
);

onMounted(() => {
  centerOnMap();
  drawFog();
  if (viewportEl.value) {
    resizeObs = new ResizeObserver(() => {
      centerOnMap();
      drawFog();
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
        <span class="map-toolbar-badge">平面图模式</span>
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
    >
      <div
        class="iso-map-world"
        :style="{
          width: `${mapW}px`,
          height: `${mapH}px`,
          transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
        }"
      >
        <img :src="mapImgSrc" alt="区域平面图" class="iso-map-bg" draggable="false" />

        <canvas ref="fogCanvasEl" :width="mapW" :height="mapH" class="iso-fog-canvas" />

        <svg class="iso-roads-svg" :viewBox="`0 0 ${mapW} ${mapH}`">
          <g v-for="item in renderedRoads" :key="item.road.id">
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
              :class="{ shortcut: item.road.shortcut }"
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
          :data-testid="`iso-lock-badge-${item.road.id}`"
          :style="{ left: `${item.midpoint[0]}px`, top: `${item.midpoint[1]}px` }"
          :title="item.road.lockBadge?.label"
        >
          🔒 {{ item.road.lockBadge?.label }}
        </div>

        <button
          v-for="loc in store.visibleLocations"
          :key="loc.id"
          type="button"
          class="iso-pin"
          :class="{
            'is-current': pinMeta(loc).isCurrent,
            'is-frontier': pinMeta(loc).frontier,
            'is-resolved': pinMeta(loc).resolved,
            'is-highlighted': pinMeta(loc).highlighted,
          }"
          :data-testid="`iso-pin-${loc.id}`"
          :style="{ left: `${loc.pos[0]}px`, top: `${loc.pos[1]}px` }"
          @click="handlePinClick(loc.id)"
        >
          <span class="iso-pin-dot" aria-hidden="true" />
          <span class="iso-pin-label">{{ loc.name }}</span>
          <span v-if="pinMeta(loc).frontier" class="iso-pin-tag">未探索</span>
          <span v-else-if="pinMeta(loc).isCurrent" class="iso-pin-tag cur">当前</span>
        </button>
      </div>
    </div>
  </section>
</template>
