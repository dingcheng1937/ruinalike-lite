<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { HotspotDef } from '@core/engine/types';
import { useGameStore } from '@core/stores/game';

const store = useGameStore();
const hoveredSpot = ref<HotspotDef | null>(null);

const sceneMotion = computed<'still' | 'pan' | 'zoom'>(() => store.curLocation?.motion ?? 'zoom');
const canvasFrameStyle = computed((): Record<string, string> | undefined => {
  const v = store.curLocation?.vignette;
  return v !== undefined ? { '--scene-vignette': String(v) } : undefined;
});

watch(
  () => store.currentLocation,
  () => {
    hoveredSpot.value = null;
  },
);

function onPinClick(spot: HotspotDef) {
  void store.triggerHotspot(spot);
}
</script>

<template>
  <section
    v-if="store.viewMode === 'scene' && store.curLocation"
    class="iso-scene-stage"
    :class="{ 'visual-labels-shown': store.showHotspotLabels }"
    data-testid="iso-scene-stage"
    :data-scene-src="store.curSceneImage"
    aria-label="当前房间视觉视图"
  >
    <!-- Top Band: Title & Dynamic Room Digest -->
    <header class="iso-scene-plaque">
      <div class="iso-scene-plaque-meta">
        <span class="iso-scene-zone-tag">{{ store.bundle.region.hud?.areaLabel ?? store.bundle.manifest.title }}</span>
      </div>
      <h2 class="iso-scene-title" data-testid="iso-scene-title">{{ store.curLocation.name }}</h2>
      <p class="iso-scene-digest">{{ store.curDigest }}</p>
    </header>

    <!-- Center Band: Uncropped 16:9 Cinema Frame with 1:1 Aligned Hotspots -->
    <div class="iso-scene-frame-wrap">
      <div
        class="iso-scene-canvas-frame"
        :class="store.screenShake ? `is-shake-${store.screenShake.intensity}` : ''"
        :style="canvasFrameStyle"
        :data-atmosphere="store.curLocation.atmosphere ?? 'none'"
        data-testid="iso-scene-canvas-frame"
      >
        <Transition name="scene-fade" mode="out-in">
          <div
            v-if="store.curSceneImage"
            :key="store.curSceneImage"
            class="iso-scene-bg-layer"
          >
            <img
              :src="store.curSceneImage"
              :alt="store.curLocation.name"
              class="iso-scene-bg-img"
              :class="`motion-${sceneMotion}`"
              :data-motion="sceneMotion"
              data-testid="iso-scene-bg-img"
            />
          </div>
        </Transition>
        <div class="iso-scene-flicker" aria-hidden="true" />
        <Transition name="closeup-fade" mode="out-in">
          <div
            v-if="store.activeCloseup"
            :key="store.activeCloseup.key"
            class="scene-closeup-overlay"
            data-testid="scene-closeup-overlay"
            @click.self="!store.pendingBeat && store.clearCloseup()"
          >
            <figure class="scene-closeup-card">
              <button
                v-if="!store.pendingBeat"
                type="button"
                class="btn-mini scene-closeup-close"
                data-testid="scene-closeup-close"
                @click="store.clearCloseup()"
              >
                关闭特写 (Esc)
              </button>
              <img
                :src="store.activeCloseup.src"
                :alt="store.activeCloseup.caption || store.curLocation.name"
                class="scene-closeup-img"
                data-testid="scene-closeup-img"
              />
              <figcaption
                v-if="store.activeCloseup.caption"
                class="scene-closeup-caption"
                data-testid="scene-closeup-caption"
              >
                {{ store.activeCloseup.caption }}
              </figcaption>
              <button
                v-if="store.pendingBeat"
                type="button"
                class="btn-primary scene-closeup-beat"
                data-testid="closeup-beat-continue"
                @click="store.advanceBeat()"
              >
                {{ store.pendingBeat.label }} ▸ (Space)
              </button>
            </figure>
          </div>
        </Transition>
        <div v-if="!store.busy && !store.activeCloseup" class="iso-scene-pins-layer">
          <button
            v-if="store.curLocation.mapExitPin"
            type="button"
            class="btn-mini scene-map-exit"
            data-testid="iso-scene-map-exit"
            :style="{ left: store.curLocation.mapExitPin[0] + '%', top: store.curLocation.mapExitPin[1] + '%' }"
            @click="store.viewMode = 'map'"
          >
            ↪ 离开房间 · 大地图
          </button>
          <button
            v-for="spot in store.curHotspots"
            :key="spot.id"
            type="button"
            class="iso-scene-pin"
            :class="{
              'is-exit-pin': spot.kind === 'exit',
              'is-ambient-pin': spot.kind === 'ambient',
              active: hoveredSpot?.id === spot.id,
            }"
            :data-kind="spot.kind || 'inspect'"
            :data-testid="`iso-scene-pin-${spot.id}`"
            :style="{ left: `${spot.pin[0]}%`, top: `${spot.pin[1]}%` }"
            :aria-label="spot.text"
            :title="spot.hint || spot.text"
            @mouseenter="hoveredSpot = spot"
            @mouseleave="hoveredSpot = hoveredSpot?.id === spot.id ? null : hoveredSpot"
            @focus="hoveredSpot = spot"
            @blur="hoveredSpot = hoveredSpot?.id === spot.id ? null : hoveredSpot"
            @click="onPinClick(spot)"
          >
            <span v-if="spot.kind === 'exit'" class="iso-visual-exit-core" aria-hidden="true">↪</span>
            <span v-else-if="spot.kind === 'ambient'" class="iso-scene-pin-ambient" aria-hidden="true" />
            <span v-else class="iso-scene-pin-diamond" aria-hidden="true" />
            <span class="iso-scene-pin-tip">
              <strong>{{ spot.text }}</strong>
              <small v-if="spot.hint">{{ spot.hint }}</small>
            </span>
          </button>
        </div>
      </div>
    </div>

    <!-- Bottom Band: Live Caption Bar + Label Toggle + Return to Map -->
    <footer class="iso-scene-footer" data-testid="iso-scene-footer">
      <div class="iso-scene-caption" data-testid="iso-scene-caption">
        <template v-if="hoveredSpot">
          <span
            class="iso-caption-badge"
            :class="hoveredSpot.kind === 'exit' ? 'exit' : hoveredSpot.kind === 'ambient' ? 'ambient' : 'inspect'"
          >
            {{ hoveredSpot.kind === 'exit' ? '门道出口' : hoveredSpot.kind === 'ambient' ? '环境观察' : '调查物件' }}
          </span>
          <div class="iso-caption-copy">
            <strong>{{ hoveredSpot.text }}</strong>
            <span v-if="hoveredSpot.hint"> — {{ hoveredSpot.hint }}</span>
          </div>
        </template>
        <template v-else-if="!store.busy">
          <span class="iso-caption-badge idle">看图互动</span>
          <div class="iso-caption-copy">
            <span>悬停画中光点查看详情：<em class="amber">◈ 关键物件</em> · <em class="silver">◇ 环境观察</em> · <em class="cyan">↪ 门道出口</em></span>
          </div>
        </template>
        <template v-else>
          <span class="iso-caption-badge idle">处理中</span>
          <div class="iso-caption-copy">正在执行交互事件…</div>
        </template>
      </div>

      <div class="iso-scene-footer-controls">
        <button
          type="button"
          class="btn-mini"
          :class="{ active: store.showHotspotLabels }"
          data-testid="iso-scene-toggle-labels"
          @click="store.showHotspotLabels = !store.showHotspotLabels"
        >
          {{ store.showHotspotLabels ? '隐藏标注 (H)' : '显示标注 (H)' }}
        </button>
        <button
          type="button"
          class="btn-mini"
          data-testid="iso-scene-open-map"
          @click="store.viewMode = 'map'"
        >
          返回地图 (M)
        </button>
      </div>
    </footer>
  </section>
</template>
