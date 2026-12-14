<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import type { FloorMapDef, LocationDef, RegionDef, RoadDef } from '@schema/index';
import { getLocationFloorId, getRegionFloors, isCrossFloorRoad } from '@core/engine/routes';

const props = defineProps<{
  gameId: string;
  region: RegionDef;
  focusLocationId?: string;
  focusRoadId?: string;
}>();

const emit = defineEmits<{
  dirty: [];
  selectLocation: [locationId: string];
}>();

const viewportEl = ref<HTMLElement | null>(null);
const zoom = ref(0.75);
const panX = ref(24);
const panY = ref(24);
const showFogPreview = ref(true);

const selectionType = ref<'location' | 'road'>('location');
const selectedLocationId = ref(props.region.locations[0]?.id ?? '');
const selectedRoadId = ref(props.region.roads[0]?.id ?? '');

let panning = false;
let panStartClientX = 0;
let panStartClientY = 0;
let panOriginX = 0;
let panOriginY = 0;

const draggingLocId = ref<string | null>(null);
const draggingWaypointIdx = ref<number | null>(null);

const floors = computed<FloorMapDef[]>(() => getRegionFloors(props.region));
const activeFloorId = ref(floors.value[0]?.id ?? 'default');
const activeMapDef = computed(
  () => floors.value.find((f) => f.id === activeFloorId.value) ?? floors.value[0],
);
const mapW = computed(() => activeMapDef.value?.size[0] ?? 1152);
const mapH = computed(() => activeMapDef.value?.size[1] ?? 864);
const mapImgSrc = computed(() => {
  const clean = (activeMapDef.value?.image ?? '').replace(/^\.?\//, '');
  return `/api/games/${encodeURIComponent(props.gameId)}/assets/${clean}`;
});
const defaultFogRadius = computed<[number, number]>(
  () => activeMapDef.value?.fog?.defaultRadius ?? [160, 120],
);

const locById = computed(() => {
  const m = new Map<string, LocationDef>();
  for (const loc of props.region.locations) m.set(loc.id, loc);
  return m;
});

const floorLocations = computed<LocationDef[]>(() =>
  props.region.locations.filter(
    (loc) => getLocationFloorId(props.region, loc) === activeFloorId.value,
  ),
);

const floorRoads = computed<RoadDef[]>(() =>
  props.region.roads.filter((road) => {
    if (isCrossFloorRoad(props.region, road)) return false;
    const from = locById.value.get(road.from);
    return from ? getLocationFloorId(props.region, from) === activeFloorId.value : false;
  }),
);

const crossFloorBadges = computed(() => {
  const out: Array<{ road: RoadDef; anchor: LocationDef; target: LocationDef; targetFloorLabel: string }> = [];
  for (const road of props.region.roads) {
    if (!isCrossFloorRoad(props.region, road)) continue;
    const from = locById.value.get(road.from);
    const to = locById.value.get(road.to);
    if (!from || !to) continue;
    const fromFloor = getLocationFloorId(props.region, from);
    const toFloor = getLocationFloorId(props.region, to);
    if (fromFloor === activeFloorId.value) {
      const f = floors.value.find((fl) => fl.id === toFloor);
      out.push({ road, anchor: from, target: to, targetFloorLabel: f?.shortLabel ?? f?.label ?? toFloor });
    } else if (toFloor === activeFloorId.value) {
      const f = floors.value.find((fl) => fl.id === fromFloor);
      out.push({ road, anchor: to, target: from, targetFloorLabel: f?.shortLabel ?? f?.label ?? fromFloor });
    }
  }
  return out;
});

function switchFloor(floorId: string) {
  activeFloorId.value = floorId;
  void nextTick(() => fitToViewport());
}

const currentLocation = computed<LocationDef | undefined>(() =>
  selectionType.value === 'location' ? locById.value.get(selectedLocationId.value) : undefined,
);

const currentRoad = computed<RoadDef | undefined>(() =>
  selectionType.value === 'road'
    ? props.region.roads.find((r) => r.id === selectedRoadId.value)
    : undefined,
);

watch(
  () => props.focusLocationId,
  (locId) => {
    if (locId && props.region.locations.some((l) => l.id === locId)) {
      const loc = locById.value.get(locId);
      if (loc) activeFloorId.value = getLocationFloorId(props.region, loc);
      selectionType.value = 'location';
      selectedLocationId.value = locId;
    }
  },
);

watch(
  () => props.focusRoadId,
  (roadId) => {
    if (roadId && props.region.roads.some((r) => r.id === roadId)) {
      selectionType.value = 'road';
      selectedRoadId.value = roadId;
    }
  },
);

watch(selectedLocationId, (locId) => {
  if (locId) emit('selectLocation', locId);
}, { immediate: true });

watch(
  () => props.gameId,
  () => {
    activeFloorId.value = floors.value[0]?.id ?? 'default';
    selectionType.value = 'location';
    selectedLocationId.value = props.region.locations[0]?.id ?? '';
    selectedRoadId.value = props.region.roads[0]?.id ?? '';
    fitToViewport();
  },
);

function fitToViewport() {
  const el = viewportEl.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const fit = Math.min(rect.width / mapW.value, rect.height / mapH.value) * 0.92;
  zoom.value = Number(Math.max(0.35, Math.min(1.6, fit)).toFixed(3));
  panX.value = Math.round((rect.width - mapW.value * zoom.value) / 2);
  panY.value = Math.round((rect.height - mapH.value * zoom.value) / 2);
}

onMounted(() => {
  fitToViewport();
});

function adjustZoom(delta: number) {
  zoom.value = Number(Math.max(0.35, Math.min(2.0, zoom.value + delta)).toFixed(3));
}

function onWheel(e: WheelEvent) {
  e.preventDefault();
  adjustZoom(e.deltaY < 0 ? 0.08 : -0.08);
}

function clientToWorld(clientX: number, clientY: number, snapGrid: boolean): [number, number] | null {
  const el = viewportEl.value;
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  const wx = (clientX - rect.left - panX.value) / zoom.value;
  const wy = (clientY - rect.top - panY.value) / zoom.value;
  const clampX = Math.max(0, Math.min(mapW.value, wx));
  const clampY = Math.max(0, Math.min(mapH.value, wy));
  if (snapGrid) {
    return [Math.round(clampX / 10) * 10, Math.round(clampY / 10) * 10];
  }
  return [Math.round(clampX), Math.round(clampY)];
}

function onViewportPointerDown(e: PointerEvent) {
  if ((e.target as HTMLElement).closest('button')) return;
  panning = true;
  panStartClientX = e.clientX;
  panStartClientY = e.clientY;
  panOriginX = panX.value;
  panOriginY = panY.value;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}

function onViewportPointerMove(e: PointerEvent) {
  if (!panning) return;
  panX.value = panOriginX + (e.clientX - panStartClientX);
  panY.value = panOriginY + (e.clientY - panStartClientY);
}

function onViewportPointerUp(e: PointerEvent) {
  if (!panning) return;
  panning = false;
  (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
}

function selectLocation(id: string) {
  const loc = locById.value.get(id);
  if (loc) {
    const fl = getLocationFloorId(props.region, loc);
    if (fl !== activeFloorId.value) switchFloor(fl);
  }
  selectionType.value = 'location';
  selectedLocationId.value = id;
}

function selectRoad(id: string) {
  selectionType.value = 'road';
  selectedRoadId.value = id;
}

function onNodePointerDown(loc: LocationDef, e: PointerEvent) {
  e.stopPropagation();
  selectLocation(loc.id);
  draggingLocId.value = loc.id;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}

function onNodePointerMove(loc: LocationDef, e: PointerEvent) {
  if (draggingLocId.value !== loc.id) return;
  const pt = clientToWorld(e.clientX, e.clientY, e.shiftKey);
  if (!pt) return;
  loc.pos = pt;
  emit('dirty');
}

function onNodePointerUp(loc: LocationDef, e: PointerEvent) {
  if (draggingLocId.value !== loc.id) return;
  draggingLocId.value = null;
  (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
}

function getRoadPoints(road: RoadDef): [number, number][] {
  const from = locById.value.get(road.from);
  const to = locById.value.get(road.to);
  if (!from || !to) return [];
  return [from.pos, ...(road.waypoints ?? []), to.pos];
}

function pointsAttr(road: RoadDef): string {
  return getRoadPoints(road)
    .map(([x, y]) => `${x},${y}`)
    .join(' ');
}

function onWaypointPointerDown(idx: number, e: PointerEvent) {
  e.stopPropagation();
  draggingWaypointIdx.value = idx;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}

function onWaypointPointerMove(idx: number, e: PointerEvent) {
  if (draggingWaypointIdx.value !== idx || !currentRoad.value?.waypoints) return;
  const pt = clientToWorld(e.clientX, e.clientY, e.shiftKey);
  if (!pt) return;
  currentRoad.value.waypoints[idx] = pt;
  emit('dirty');
}

function onWaypointPointerUp(idx: number, e: PointerEvent) {
  if (draggingWaypointIdx.value !== idx) return;
  draggingWaypointIdx.value = null;
  (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
}

function addWaypointMidpoint() {
  const road = currentRoad.value;
  if (!road) return;
  const pts = getRoadPoints(road);
  if (pts.length < 2) return;
  const a = pts[pts.length - 2];
  const b = pts[pts.length - 1];
  const mid: [number, number] = [Math.round((a[0] + b[0]) / 2), Math.round((a[1] + b[1]) / 2)];
  if (!road.waypoints) road.waypoints = [];
  road.waypoints.push(mid);
  emit('dirty');
}

function removeWaypoint(idx: number) {
  const road = currentRoad.value;
  if (!road?.waypoints) return;
  road.waypoints.splice(idx, 1);
  if (road.waypoints.length === 0) road.waypoints = undefined;
  emit('dirty');
}

function addRoad() {
  const locs = props.region.locations;
  if (locs.length < 2) return;
  const idx = props.region.roads.length + 1;
  const newId = `road_${idx}`;
  props.region.roads.push({
    id: newId,
    from: locs[0].id,
    to: locs[1].id,
    bidirectional: true,
    default: 'open',
  });
  selectRoad(newId);
  emit('dirty');
}

function deleteSelectedRoad() {
  const road = currentRoad.value;
  if (!road) return;
  const idx = props.region.roads.findIndex((r) => r.id === road.id);
  if (idx === -1) return;
  props.region.roads.splice(idx, 1);
  selectedRoadId.value = props.region.roads[Math.max(0, idx - 1)]?.id ?? '';
  emit('dirty');
}
</script>

<template>
  <div class="wb-workspace">
    <!-- Left: Locations & Roads list -->
    <aside class="wb-sidebar">
      <div class="wb-section-title">
        <span>房间节点 ({{ region.locations.length }})</span>
      </div>
      <div class="wb-list">
        <button
          v-for="loc in region.locations"
          :key="loc.id"
          type="button"
          class="wb-list-item"
          :class="{ active: selectionType === 'location' && selectedLocationId === loc.id }"
          @click="selectLocation(loc.id)"
        >
          <span>{{ loc.name }}</span>
          <span class="wb-badge">{{ loc.pos[0] }},{{ loc.pos[1] }}</span>
        </button>
      </div>

      <div class="wb-divider" />

      <div class="wb-section-title">
        <span>道路连线 ({{ region.roads.length }})</span>
        <button type="button" class="wb-btn" style="padding: 2px 8px; font-size: 11px" @click="addRoad">
          + 连线
        </button>
      </div>
      <div class="wb-list">
        <button
          v-for="road in region.roads"
          :key="road.id"
          type="button"
          class="wb-list-item"
          :class="{ active: selectionType === 'road' && selectedRoadId === road.id }"
          @click="selectRoad(road.id)"
        >
          <span>{{ road.shortcut ? '⚡ ' : '' }}{{ road.id }}</span>
          <span class="wb-badge">{{ road.default }}</span>
        </button>
      </div>
    </aside>

    <!-- Center: Zoomable & Draggable Map Plane -->
    <section class="wb-stage">
      <div class="wb-stage-toolbar">
        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
          <strong>平面图 ({{ mapW }} × {{ mapH }})</strong>
          <div v-if="floors.length > 1" style="display: inline-flex; gap: 4px">
            <button
              v-for="fl in floors"
              :key="fl.id"
              type="button"
              class="wb-btn"
              :style="activeFloorId === fl.id ? 'border-color: #5eead4; color: #5eead4' : ''"
              style="padding: 2px 8px; font-size: 11px"
              @click="switchFloor(fl.id)"
            >
              {{ fl.shortLabel ?? fl.label }}
            </button>
          </div>
          <span style="margin-left: 4px">拖拽房间更新 pos · 按住 Shift 吸附 10px 网格</span>
        </div>
        <div style="display: flex; align-items: center; gap: 6px">
          <button
            type="button"
            class="wb-btn"
            style="padding: 3px 8px; font-size: 12px"
            @click="showFogPreview = !showFogPreview"
          >
            {{ showFogPreview ? '隐藏迷雾圈' : '显示迷雾圈' }}
          </button>
          <button type="button" class="wb-btn" style="padding: 3px 8px" @click="adjustZoom(-0.1)">-</button>
          <span style="min-width: 44px; text-align: center">{{ Math.round(zoom * 100) }}%</span>
          <button type="button" class="wb-btn" style="padding: 3px 8px" @click="adjustZoom(0.1)">+</button>
          <button type="button" class="wb-btn" style="padding: 3px 8px; font-size: 12px" @click="fitToViewport">
            适配
          </button>
        </div>
      </div>

      <div
        ref="viewportEl"
        class="wb-map-viewport"
        @wheel="onWheel"
        @pointerdown="onViewportPointerDown"
        @pointermove="onViewportPointerMove"
        @pointerup="onViewportPointerUp"
      >
        <div
          class="wb-map-world"
          :style="{
            width: `${mapW}px`,
            height: `${mapH}px`,
            transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
          }"
        >
          <img :src="mapImgSrc" alt="Region Map" class="wb-map-img" />

          <svg class="wb-map-svg" :viewBox="`0 0 ${mapW} ${mapH}`">
            <!-- Optional fog radius ellipses -->
            <g v-if="showFogPreview">
              <ellipse
                v-for="loc in floorLocations"
                :key="`fog-${loc.id}`"
                :cx="loc.pos[0]"
                :cy="loc.pos[1]"
                :rx="(loc.fogRadius ?? defaultFogRadius)[0]"
                :ry="(loc.fogRadius ?? defaultFogRadius)[1]"
                fill="rgba(94, 234, 212, 0.06)"
                stroke="rgba(94, 234, 212, 0.28)"
                stroke-dasharray="6 4"
                stroke-width="1.5"
              />
            </g>

            <!-- Roads (same floor) -->
            <polyline
              v-for="road in floorRoads"
              :key="road.id"
              :points="pointsAttr(road)"
              fill="none"
              :stroke="
                selectionType === 'road' && selectedRoadId === road.id
                  ? '#5eead4'
                  : road.shortcut
                    ? '#38bdf8'
                    : road.default === 'locked'
                      ? '#f87171'
                      : '#f5c462'
              "
              :stroke-width="selectionType === 'road' && selectedRoadId === road.id ? 6 : 4"
              :stroke-dasharray="road.default === 'locked' ? '10 6' : undefined"
              stroke-linecap="round"
              stroke-linejoin="round"
              style="cursor: pointer"
              @pointerdown.stop="selectRoad(road.id)"
            />
          </svg>

          <!-- Selected road waypoint handles -->
          <template v-if="currentRoad?.waypoints?.length">
            <button
              v-for="(wp, idx) in currentRoad.waypoints"
              :key="`wp-${currentRoad.id}-${idx}`"
              type="button"
              class="wb-waypoint-handle"
              :style="{ left: `${wp[0]}px`, top: `${wp[1]}px` }"
              :title="`折点 #${idx + 1} (${wp[0]}, ${wp[1]}) · 右键删除`"
              @pointerdown="onWaypointPointerDown(idx, $event)"
              @pointermove="onWaypointPointerMove(idx, $event)"
              @pointerup="onWaypointPointerUp(idx, $event)"
              @contextmenu.prevent="removeWaypoint(idx)"
            />
          </template>

          <!-- Cross-floor road badges -->
          <button
            v-for="badge in crossFloorBadges"
            :key="`xf-${badge.road.id}`"
            type="button"
            class="wb-btn"
            style="position: absolute; transform: translate(-50%, 18px); padding: 1px 6px; font-size: 10px; z-index: 4"
            :style="{ left: `${badge.anchor.pos[0]}px`, top: `${badge.anchor.pos[1]}px` }"
            @pointerdown.stop="selectRoad(badge.road.id)"
          >
            ⇅ {{ badge.targetFloorLabel }} · {{ badge.target.name }}
          </button>

          <!-- Draggable Room Nodes -->
          <button
            v-for="loc in floorLocations"
            :key="loc.id"
            type="button"
            class="wb-map-node"
            :class="{ selected: selectionType === 'location' && selectedLocationId === loc.id }"
            :style="{ left: `${loc.pos[0]}px`, top: `${loc.pos[1]}px` }"
            @pointerdown="onNodePointerDown(loc, $event)"
            @pointermove="onNodePointerMove(loc, $event)"
            @pointerup="onNodePointerUp(loc, $event)"
          >
            {{ loc.name }}
            <small>{{ loc.pos[0] }}, {{ loc.pos[1] }}</small>
          </button>
        </div>
      </div>
    </section>

    <!-- Right: Location / Road Inspector -->
    <aside class="wb-inspector">
      <template v-if="currentLocation">
        <div class="wb-section-title">
          <span>房间节点属性</span>
        </div>

        <div class="wb-field">
          <label>房间 ID</label>
          <input :value="currentLocation.id" class="wb-input" disabled />
        </div>

        <div class="wb-field">
          <label>显示名称</label>
          <input v-model="currentLocation.name" class="wb-input" @input="emit('dirty')" />
        </div>

        <div v-if="floors.length > 1" class="wb-field">
          <label>所属楼层 (floor)</label>
          <select
            :value="currentLocation.floor ?? floors[0]?.id"
            class="wb-select"
            @change="
              (e) => {
                const fl = (e.target as HTMLSelectElement).value;
                currentLocation!.floor = fl;
                activeFloorId = fl;
                emit('dirty');
              }
            "
          >
            <option v-for="fl in floors" :key="fl.id" :value="fl.id">{{ fl.label }} ({{ fl.id }})</option>
          </select>
        </div>

        <div class="wb-field-row">
          <div class="wb-field">
            <label>坐标 X (px)</label>
            <input
              type="number"
              :value="currentLocation.pos[0]"
              class="wb-input"
              @input="
                (e) => {
                  currentLocation!.pos = [
                    Math.round(Number((e.target as HTMLInputElement).value)),
                    currentLocation!.pos[1],
                  ];
                  emit('dirty');
                }
              "
            />
          </div>
          <div class="wb-field">
            <label>坐标 Y (px)</label>
            <input
              type="number"
              :value="currentLocation.pos[1]"
              class="wb-input"
              @input="
                (e) => {
                  currentLocation!.pos = [
                    currentLocation!.pos[0],
                    Math.round(Number((e.target as HTMLInputElement).value)),
                  ];
                  emit('dirty');
                }
              "
            />
          </div>
        </div>

        <div class="wb-field-row">
          <div class="wb-field">
            <label>迷雾半径 RX</label>
            <input
              type="number"
              :value="(currentLocation.fogRadius ?? defaultFogRadius)[0]"
              class="wb-input"
              @input="
                (e) => {
                  const base = currentLocation!.fogRadius ?? defaultFogRadius;
                  currentLocation!.fogRadius = [
                    Math.max(20, Math.round(Number((e.target as HTMLInputElement).value))),
                    base[1],
                  ];
                  emit('dirty');
                }
              "
            />
          </div>
          <div class="wb-field">
            <label>迷雾半径 RY</label>
            <input
              type="number"
              :value="(currentLocation.fogRadius ?? defaultFogRadius)[1]"
              class="wb-input"
              @input="
                (e) => {
                  const base = currentLocation!.fogRadius ?? defaultFogRadius;
                  currentLocation!.fogRadius = [
                    base[0],
                    Math.max(20, Math.round(Number((e.target as HTMLInputElement).value))),
                  ];
                  emit('dirty');
                }
              "
            />
          </div>
        </div>

        <div class="wb-field">
          <label>地标样式 (pinStyle)</label>
          <select
            :value="currentLocation.pinStyle ?? ''"
            class="wb-select"
            @change="
              (e) => {
                const v = (e.target as HTMLSelectElement).value;
                currentLocation!.pinStyle = (v || undefined) as LocationDef['pinStyle'];
                emit('dirty');
              }
            "
          >
            <option value="">默认</option>
            <option value="safe">safe (安全屋)</option>
            <option value="enemy">enemy (危险区域)</option>
            <option value="treasure">treasure (重要物件)</option>
            <option value="boss">boss (关键事件)</option>
            <option value="exit">exit (区域出口)</option>
          </select>
        </div>
      </template>

      <template v-else-if="currentRoad">
        <div class="wb-section-title">
          <span>道路连线属性</span>
        </div>

        <div class="wb-field">
          <label>道路 ID</label>
          <input v-model="currentRoad.id" class="wb-input" @input="emit('dirty')" />
        </div>

        <div class="wb-field-row">
          <div class="wb-field">
            <label>起点 (from)</label>
            <select v-model="currentRoad.from" class="wb-select" @change="emit('dirty')">
              <option v-for="loc in region.locations" :key="loc.id" :value="loc.id">
                {{ loc.name }}
              </option>
            </select>
          </div>
          <div class="wb-field">
            <label>终点 (to)</label>
            <select v-model="currentRoad.to" class="wb-select" @change="emit('dirty')">
              <option v-for="loc in region.locations" :key="loc.id" :value="loc.id">
                {{ loc.name }}
              </option>
            </select>
          </div>
        </div>

        <div class="wb-field-row">
          <div class="wb-field">
            <label>初始状态</label>
            <select v-model="currentRoad.default" class="wb-select" @change="emit('dirty')">
              <option value="open">open (开放)</option>
              <option value="locked">locked (锁定)</option>
            </select>
          </div>
          <div class="wb-field">
            <label>通道类型 (kind)</label>
            <select
              :value="currentRoad.kind ?? 'door'"
              class="wb-select"
              @change="
                (e) => {
                  const v = (e.target as HTMLSelectElement).value as RoadDef['kind'];
                  currentRoad!.kind = v === 'door' ? undefined : v;
                  emit('dirty');
                }
              "
            >
              <option value="door">door (普通门)</option>
              <option value="stairs">stairs (跨层楼梯)</option>
              <option value="ladder">ladder (梯子)</option>
              <option value="drop">drop (单向跳落)</option>
            </select>
          </div>
        </div>
        <div class="wb-field">
          <label>类型标记</label>
          <div style="display: flex; gap: 10px; padding-top: 2px">
              <label style="display: flex; align-items: center; gap: 4px; color: var(--wb-text)">
                <input
                  type="checkbox"
                  :checked="currentRoad.bidirectional !== false"
                  @change="
                    (e) => {
                      currentRoad!.bidirectional = (e.target as HTMLInputElement).checked;
                      emit('dirty');
                    }
                  "
                />
                双向
              </label>
              <label style="display: flex; align-items: center; gap: 4px; color: var(--wb-text)">
                <input
                  type="checkbox"
                  :checked="Boolean(currentRoad.shortcut)"
                  @change="
                    (e) => {
                      currentRoad!.shortcut = (e.target as HTMLInputElement).checked || undefined;
                      emit('dirty');
                    }
                  "
                />
                捷径
              </label>
            </div>
        </div>

        <div class="wb-divider" />
        <div class="wb-section-title">
          <span>折点 waypoints ({{ currentRoad.waypoints?.length ?? 0 }})</span>
          <button
            type="button"
            class="wb-btn"
            style="padding: 2px 8px; font-size: 11px"
            @click="addWaypointMidpoint"
          >
            + 插入折点
          </button>
        </div>

        <div v-if="currentRoad.waypoints?.length" class="wb-list">
          <div
            v-for="(wp, idx) in currentRoad.waypoints"
            :key="idx"
            style="display: grid; grid-template-columns: 1fr 1fr auto; gap: 6px; align-items: center"
          >
            <input
              type="number"
              :value="wp[0]"
              class="wb-input"
              @input="
                (e) => {
                  currentRoad!.waypoints![idx] = [
                    Math.round(Number((e.target as HTMLInputElement).value)),
                    wp[1],
                  ];
                  emit('dirty');
                }
              "
            />
            <input
              type="number"
              :value="wp[1]"
              class="wb-input"
              @input="
                (e) => {
                  currentRoad!.waypoints![idx] = [
                    wp[0],
                    Math.round(Number((e.target as HTMLInputElement).value)),
                  ];
                  emit('dirty');
                }
              "
            />
            <button
              type="button"
              class="wb-btn wb-btn-danger"
              style="padding: 4px 8px"
              @click="removeWaypoint(idx)"
            >
              ×
            </button>
          </div>
        </div>
        <p v-else class="wb-hint-text">当前为直线连接。点击「+ 插入折点」可在画布拖拽弯曲路径。</p>

        <div class="wb-divider" />
        <button type="button" class="wb-btn wb-btn-danger" @click="deleteSelectedRoad">
          删除此道路
        </button>
      </template>
    </aside>
  </div>
</template>
