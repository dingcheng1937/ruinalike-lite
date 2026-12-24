<script setup lang="ts">
import { computed } from 'vue';
import { MELEE, type meleeCharge } from '../../engine/melee';

const props = defineProps<{
  state: {
    stamina: number;
    max: number;
    charge?: ReturnType<typeof meleeCharge>;
    warning: string;
    guard: boolean;
    result: string;
  };
}>();
const current = computed(() => Math.floor(props.state.stamina));
const message = computed(() => {
  const { warning, charge, result, guard } = props.state;
  if (warning) return warning;
  if (charge) {
    if (current.value < MELEE.heavy) return `重击需 ${MELEE.heavy}`;
    if (charge.recovering) return '收招中';
    if (!charge.ready) return '蓄力中';
    const label = charge.power === 1 ? '满蓄' : charge.limited ? '体力受限' : '重击';
    return `${label}  −${charge.cost}`;
  }
  if (current.value < MELEE.parry) return '无法防御';
  if (current.value < MELEE.block) return '仅可精防';
  return result || (guard ? '举防中' : '');
});
</script>

<template>
  <div class="endurance" data-testid="melee-hud"
    :class="{ low: current < MELEE.block, danger: state.warning || current < MELEE.parry }">
    <div class="numbers">
      <span>体力 <b>{{ current }}</b></span>
      <strong>{{ message }}</strong>
    </div>
    <div class="track" role="meter" aria-label="体力" aria-valuemin="0"
      :aria-valuenow="current" :aria-valuemax="state.max">
      <i :style="{ width: state.stamina / state.max * 100 + '%' }" />
      <i v-if="state.charge?.ready" class="spend" :style="{
        left: (state.stamina - state.charge.cost) / state.max * 100 + '%',
        width: state.charge.cost / state.max * 100 + '%'
      }" />
      <em v-for="mark in [MELEE.parry, MELEE.block]" :key="mark" :style="{ left: mark / state.max * 100 + '%' }" />
    </div>
  </div>
  <div v-if="state.charge" class="charge" data-testid="melee-charge"
    :class="{ ready: state.charge.ready, full: state.charge.power === 1 }">
    <svg viewBox="0 0 48 48" role="progressbar" aria-label="重击蓄力"
      :aria-valuenow="Math.floor(state.charge.progress * 100)">
      <circle cx="24" cy="24" r="19" stroke="#101317" stroke-opacity=".8" stroke-width="5" />
      <circle cx="24" cy="24" r="19" stroke="#fff" stroke-opacity=".3" stroke-width="2" />
      <circle cx="24" cy="24" r="19" pathLength="100" stroke="currentColor" stroke-width="3"
        :stroke-dasharray="state.charge.progress * 100 + ' 100'" />
      <path d="M24 1v8" :transform="'rotate(' + (360 * MELEE.minMs / MELEE.fullMs) + ' 24 24)'" />
    </svg>
    <span>{{ current < MELEE.heavy ? '体力不足' : state.charge.ready ? '松开重击' : '蓄力中' }}</span>
  </div>
</template>

<style scoped>
.endurance,.charge {
  position:absolute; pointer-events:none; color:#90efd5; font-size:12px;
  font-variant-numeric:tabular-nums; text-shadow:0 1px 3px #000,0 0 5px #000;
}
.endurance { left:22px; bottom:48px; width:clamp(165px,18vw,218px); }
.numbers { display:flex; justify-content:space-between; align-items:baseline; margin-bottom:4px; }
.numbers b { font-size:15px; margin-left:3px; }
.numbers strong { font-weight:600; }
.track { position:relative; height:6px; background:#152326e6; box-shadow:0 1px 4px #000a; }
.track i,.track em { position:absolute; height:100%; background:currentColor; }
.track em { background:#071713; width:2px; }
.track .spend,.charge.ready { color:#ffd077; }
.low { color:#ffcd78; }
.danger { color:#ff9989; }
.charge { top:50%; left:50%; width:48px; height:48px; transform:translate(-50%,-50%); color:#e6ebed; }
.charge svg { width:100%; transform:rotate(-90deg); fill:none; }
.charge path { stroke:#fff; stroke-width:2; }
.charge span { position:absolute; top:100%; left:50%; transform:translateX(-50%); white-space:nowrap; }
.full svg { filter:drop-shadow(0 0 4px #ffb337); }
</style>
