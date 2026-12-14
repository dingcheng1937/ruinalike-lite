<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { HotspotDef, LocationDef, RegionDef } from '@schema/index';

const props = defineProps<{
  gameId: string;
  region: RegionDef;
  knots: string[];
  focusLocationId?: string;
  focusHotspotId?: string;
}>();

const emit = defineEmits<{
  dirty: [];
  selectLocation: [locationId: string];
}>();

const selectedLocationId = ref(props.region.locations[0]?.id ?? '');
const selectedHotspotId = ref('');
const previewVariantId = ref('__default__');
const showLabels = ref(true);

const frameEl = ref<HTMLElement | null>(null);
const draggingSpotId = ref<string | null>(null);
const hoverCoord = ref<[number, number] | null>(null);

watch(
  () => props.gameId,
  () => {
    selectedLocationId.value = props.region.locations[0]?.id ?? '';
    selectedHotspotId.value = props.region.locations[0]?.hotspots[0]?.id ?? '';
    previewVariantId.value = '__default__';
  },
);

const currentLocation = computed<LocationDef | undefined>(() =>
  props.region.locations.find((l) => l.id === selectedLocationId.value),
);

watch(
  () => props.focusLocationId,
  (locId) => {
    if (locId && props.region.locations.some((l) => l.id === locId)) {
      selectedLocationId.value = locId;
    }
  },
);

watch(
  () => props.focusHotspotId,
  (spotId) => {
    if (spotId && currentLocation.value?.hotspots.some((s) => s.id === spotId)) {
      selectedHotspotId.value = spotId;
    }
  },
);

watch(currentLocation, (loc) => {
  previewVariantId.value = '__default__';
  if (!loc) {
    selectedHotspotId.value = '';
    return;
  }
  emit('selectLocation', loc.id);
  if (!loc.hotspots.some((s) => s.id === selectedHotspotId.value)) {
    selectedHotspotId.value = loc.hotspots[0]?.id ?? '';
  }
}, { immediate: true });

const currentHotspot = computed<HotspotDef | undefined>(() =>
  currentLocation.value?.hotspots.find((s) => s.id === selectedHotspotId.value),
);

const activeSceneSrc = computed(() => {
  const loc = currentLocation.value;
  if (!loc) return '';
  let rel = loc.sceneImage;
  if (previewVariantId.value !== '__default__' && loc.variants) {
    const v = loc.variants.find((item) => item.id === previewVariantId.value);
    if (v) rel = v.sceneImage;
  }
  const clean = rel.replace(/^\.?\//, '');
  return `/api/games/${encodeURIComponent(props.gameId)}/assets/${clean}`;
});

const knotSet = computed(() => new Set(props.knots));

function clampPin(val: number, snapInt: boolean): number {
  const clamped = Math.max(0, Math.min(100, val));
  return snapInt ? Math.round(clamped) : Number(clamped.toFixed(1));
}

function clientToPin(clientX: number, clientY: number, snapInt: boolean): [number, number] | null {
  const el = frameEl.value;
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const x = ((clientX - rect.left) / rect.width) * 100;
  const y = ((clientY - rect.top) / rect.height) * 100;
  return [clampPin(x, snapInt), clampPin(y, snapInt)];
}

function onPinPointerDown(spot: HotspotDef, e: PointerEvent) {
  e.stopPropagation();
  selectedHotspotId.value = spot.id;
  draggingSpotId.value = spot.id;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}

function onPinPointerMove(spot: HotspotDef, e: PointerEvent) {
  if (draggingSpotId.value !== spot.id) return;
  const pin = clientToPin(e.clientX, e.clientY, e.shiftKey);
  if (!pin) return;
  spot.pin = pin;
  hoverCoord.value = pin;
  emit('dirty');
}

function onPinPointerUp(spot: HotspotDef, e: PointerEvent) {
  if (draggingSpotId.value !== spot.id) return;
  draggingSpotId.value = null;
  hoverCoord.value = null;
  (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
}

function onFrameDoubleClick(e: MouseEvent) {
  const pin = clientToPin(e.clientX, e.clientY, e.shiftKey);
  if (!pin) return;
  addHotspotAt(pin);
}

function addHotspotAt(pin: [number, number] = [50, 50]) {
  const loc = currentLocation.value;
  if (!loc) return;
  const idx = loc.hotspots.length + 1;
  const newId = `${loc.id}_spot_${idx}`;
  const defaultAction = props.knots[0] ?? 'todo_knot';
  loc.hotspots.push({
    id: newId,
    text: `新热点 ${idx}`,
    hint: '',
    kind: 'inspect',
    action: defaultAction,
    pin,
  });
  selectedHotspotId.value = newId;
  emit('dirty');
}

function deleteSelectedHotspot() {
  const loc = currentLocation.value;
  if (!loc || !selectedHotspotId.value) return;
  const idx = loc.hotspots.findIndex((s) => s.id === selectedHotspotId.value);
  if (idx === -1) return;
  loc.hotspots.splice(idx, 1);
  selectedHotspotId.value = loc.hotspots[Math.max(0, idx - 1)]?.id ?? '';
  emit('dirty');
}

function onFieldChange() {
  emit('dirty');
}
</script>

<template>
  <div class="wb-workspace">
    <!-- Left: Locations & Hotspots list -->
    <aside class="wb-sidebar">
      <div class="wb-section-title">
        <span>房间列表 ({{ region.locations.length }})</span>
      </div>
      <div class="wb-list">
        <button
          v-for="loc in region.locations"
          :key="loc.id"
          type="button"
          class="wb-list-item"
          :class="{ active: loc.id === selectedLocationId }"
          @click="selectedLocationId = loc.id"
        >
          <span>{{ loc.name }}</span>
          <span class="wb-badge">{{ loc.hotspots.length }}</span>
        </button>
      </div>

      <div class="wb-divider" />

      <div class="wb-section-title">
        <span>当前房间热点</span>
        <button type="button" class="wb-btn" style="padding: 2px 8px; font-size: 11px" @click="addHotspotAt()">
          + 新增
        </button>
      </div>
      <div v-if="currentLocation" class="wb-list">
        <button
          v-for="spot in currentLocation.hotspots"
          :key="spot.id"
          type="button"
          class="wb-list-item"
          :class="{ active: spot.id === selectedHotspotId }"
          @click="selectedHotspotId = spot.id"
        >
          <span>{{ spot.kind === 'exit' ? '↪' : '◈' }} {{ spot.text }}</span>
          <span class="wb-badge">{{ spot.pin[0] }},{{ spot.pin[1] }}</span>
        </button>
      </div>
    </aside>

    <!-- Center: 16:9 Draggable Scene Stage -->
    <section class="wb-stage">
      <div class="wb-stage-toolbar">
        <div>
          <strong>{{ currentLocation?.name }}</strong>
          <span style="margin-left: 10px">拖拽光点调整 pin · 按住 Shift 吸附整数 · 双击画布新增热点</span>
        </div>
        <div style="display: flex; align-items: center; gap: 8px">
          <select
            v-if="currentLocation?.variants?.length"
            v-model="previewVariantId"
            class="wb-select"
            style="padding: 3px 6px; font-size: 12px"
          >
            <option value="__default__">默认场景图</option>
            <option v-for="v in currentLocation.variants" :key="v.id" :value="v.id">
              变体：{{ v.id }}
            </option>
          </select>
          <button type="button" class="wb-btn" style="padding: 3px 8px; font-size: 12px" @click="showLabels = !showLabels">
            {{ showLabels ? '隐藏标签' : '显示标签' }}
          </button>
        </div>
      </div>

      <div class="wb-stage-body">
        <div
          v-if="currentLocation"
          ref="frameEl"
          class="wb-scene-frame"
          data-testid="wb-scene-frame"
          @dblclick="onFrameDoubleClick"
        >
          <img :src="activeSceneSrc" :alt="currentLocation.name" class="wb-scene-img" />

          <template v-if="hoverCoord">
            <div class="wb-crosshair-x" :style="{ top: `${hoverCoord[1]}%` }" />
            <div class="wb-crosshair-y" :style="{ left: `${hoverCoord[0]}%` }" />
          </template>

          <button
            v-for="spot in currentLocation.hotspots"
            :key="spot.id"
            type="button"
            class="wb-pin"
            :class="{
              'is-exit': spot.kind === 'exit',
              selected: spot.id === selectedHotspotId,
            }"
            :style="{ left: `${spot.pin[0]}%`, top: `${spot.pin[1]}%` }"
            @pointerdown="onPinPointerDown(spot, $event)"
            @pointermove="onPinPointerMove(spot, $event)"
            @pointerup="onPinPointerUp(spot, $event)"
          >
            <span>{{ spot.kind === 'exit' ? '↪' : '◈' }}</span>
            <span v-if="showLabels" class="wb-pin-label">{{ spot.text }}</span>
            <span v-if="spot.id === selectedHotspotId" class="wb-pin-coord">
              {{ spot.pin[0] }}%, {{ spot.pin[1] }}%
            </span>
          </button>
        </div>
      </div>
    </section>

    <!-- Right: Hotspot Inspector -->
    <aside class="wb-inspector">
      <div class="wb-section-title">
        <span>热点属性检查器</span>
      </div>

      <template v-if="currentHotspot">
        <div class="wb-field">
          <label>热点 ID</label>
          <input v-model="currentHotspot.id" class="wb-input" @input="onFieldChange" />
        </div>

        <div class="wb-field">
          <label>显示名称 (text)</label>
          <input v-model="currentHotspot.text" class="wb-input" @input="onFieldChange" />
        </div>

        <div class="wb-field">
          <label>悬停提示 (hint)</label>
          <input v-model="currentHotspot.hint" class="wb-input" placeholder="可选" @input="onFieldChange" />
        </div>

        <div class="wb-field-row">
          <div class="wb-field">
            <label>类型 (kind)</label>
            <select v-model="currentHotspot.kind" class="wb-select" @change="onFieldChange">
              <option value="inspect">inspect (调查物件)</option>
              <option value="exit">exit (门道出口)</option>
            </select>
          </div>
          <div class="wb-field">
            <label>出口目标 (exitTo)</label>
            <select
              :value="currentHotspot.exitTo ?? ''"
              class="wb-select"
              @change="
                (e) => {
                  const v = (e.target as HTMLSelectElement).value;
                  currentHotspot!.exitTo = v || undefined;
                  onFieldChange();
                }
              "
            >
              <option value="">无</option>
              <option v-for="loc in region.locations" :key="loc.id" :value="loc.id">
                {{ loc.name }} ({{ loc.id }})
              </option>
            </select>
          </div>
        </div>

        <div class="wb-field">
          <label>触发 Ink 节点 (action)</label>
          <input
            v-model="currentHotspot.action"
            class="wb-input"
            list="wb-ink-knots"
            @input="onFieldChange"
          />
          <datalist id="wb-ink-knots">
            <option v-for="knot in knots" :key="knot" :value="knot" />
          </datalist>
          <span v-if="currentHotspot.action && !knotSet.has(currentHotspot.action)" class="wb-warn-text">
            story.ink 中未找到节点 "{{ currentHotspot.action }}"
          </span>
        </div>

        <div class="wb-field-row">
          <div class="wb-field">
            <label>Pin X (%)</label>
            <input
              type="number"
              min="0"
              max="100"
              step="0.5"
              :value="currentHotspot.pin[0]"
              class="wb-input"
              @input="
                (e) => {
                  currentHotspot!.pin = [
                    clampPin(Number((e.target as HTMLInputElement).value), false),
                    currentHotspot!.pin[1],
                  ];
                  onFieldChange();
                }
              "
            />
          </div>
          <div class="wb-field">
            <label>Pin Y (%)</label>
            <input
              type="number"
              min="0"
              max="100"
              step="0.5"
              :value="currentHotspot.pin[1]"
              class="wb-input"
              @input="
                (e) => {
                  currentHotspot!.pin = [
                    currentHotspot!.pin[0],
                    clampPin(Number((e.target as HTMLInputElement).value), false),
                  ];
                  onFieldChange();
                }
              "
            />
          </div>
        </div>

        <div class="wb-divider" />
        <button type="button" class="wb-btn wb-btn-danger" @click="deleteSelectedHotspot">
          删除此热点
        </button>
      </template>

      <p v-else class="wb-hint-text">在画布中选择一个热点，或双击场景画面创建新热点。</p>
    </aside>
  </div>
</template>
