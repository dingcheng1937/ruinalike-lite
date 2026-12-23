<script setup lang="ts">
import { computed } from 'vue';
import { HALF, type Crate } from '../../../../combat-core/corridor-movement';

const props = defineProps<{
  x: number;
  z: number;
  yaw: number;
  boxes: Crate[];
  enemies: { x: number; z: number; bay: string | number }[];
}>();
const visible = computed(() =>
  props.boxes.filter((b) => b.z + b.half >= props.z - 4 && b.z - b.half <= props.z + 12),
);
</script>

<template>
  <svg
    class="radar"
    viewBox="-4.3 -12.6 7.25 17.2"
    role="img"
    aria-label="走廊小地图，红点为敌人，灰色方块为箱子"
  >
    <defs>
      <linearGradient id="sight" x1="0" x2="0" y1="1" y2="0">
        <stop stop-color="#61ffe5" stop-opacity=".48" />
        <stop offset="1" stop-color="#61ffe5" stop-opacity="0" />
      </linearGradient>
      <clipPath id="walls"><rect :x="-HALF" y="-12" :width="2 * HALF" height="16" /></clipPath>
    </defs>
    <rect
      :x="-HALF"
      y="-12"
      :width="2 * HALF"
      height="16"
      fill="#102329"
      stroke="#69a09f"
      stroke-width=".06"
    />
    <g fill="#b8d8d8" font-family="Consolas,monospace" font-size=".64" text-anchor="end">
      <text v-for="m in [12, 8, 4, 0, -4]" :key="m" x="-2.82" :y="0.22 - m">{{ m }}</text>
    </g>
    <path
      v-for="i in 17"
      :key="i"
      :d="'M-2.55 ' + (i - 13) + 'H2.55'"
      stroke="#bcfaff"
      stroke-width=".055"
      :opacity="i % 4 === 1 ? 0.32 : 0.07"
    />
    <g clip-path="url(#walls)">
      <path d="M -1 -12 V4 M0 -12 V4 M1 -12 V4" stroke="#b6ffff" stroke-width=".035" opacity=".13" />
      <path
        :transform="'translate(' + x + ' 0) rotate(' + yaw + ')'"
        d="M0 0 L-5 -6 H5 Z"
        fill="url(#sight)"
      />
      <rect
        v-for="b in visible"
        :key="b.bay"
        class="crate"
        :x="b.x - b.half"
        :y="z - b.z - b.half"
        :width="2 * b.half"
        :height="2 * b.half"
        rx=".055"
        fill="#687c83"
        stroke="#bdd0d3"
        stroke-width=".07"
      />
      <g v-for="e in enemies" :key="e.bay" class="enemy" :data-bay="e.bay">
        <circle :cx="e.x" :cy="z - e.z" r=".47" fill="#ff525b" opacity=".22" />
        <circle :cx="e.x" :cy="z - e.z" r=".235" fill="#ff525b" stroke="#ffaba5" stroke-width=".065" />
      </g>
    </g>
    <path
      :transform="'translate(' + x + ' 0)'"
      d="M0 -.53 L.4 .38 L0 .22 L-.4 .38 Z"
      fill="#70ffe2"
      stroke="#05262b"
      stroke-width=".08"
    />
  </svg>
</template>

<style scoped>
.radar {
  position: absolute;
  top: calc(clamp(16px, 3vw, 40px) + 39px);
  height: min(36vh, 264px, 29vw);
  background: #041015b8;
  border: 1px solid #9fe1dd4a;
  box-shadow: 0 3px 18px #00121840;
  border-radius: 4px;
}
</style>
