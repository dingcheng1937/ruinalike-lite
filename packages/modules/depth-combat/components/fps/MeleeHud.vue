<script setup lang="ts">
import { computed } from 'vue';
import { MELEE, type meleeCharge } from '../../engine/melee';

const props = defineProps<{
  state: {
    stamina: number;
    max: number;
    trial?: boolean;
    exhausted?: boolean;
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
    if (current.value < charge.minimum) return `重击需 ${charge.minimum}`;
    if (charge.recovering) return '收招中';
    if (!charge.ready) return '蓄力中';
    const label = charge.power === 1 ? '满蓄' : charge.limited ? '体力受限' : '重击';
    return `${label}  −${charge.cost}`;
  }
  if (props.state.exhausted) {
    if (current.value < MELEE.parry) return '力竭 · 无法防御';
    return current.value < MELEE.block ? '力竭 · 仍可精防' : '力竭 · 仍可格挡';
  }
  if (current.value < MELEE.parry) return '无法防御';
  if (props.state.trial && current.value < MELEE.block) return '可轻击 · 仅能精防';
  if (current.value < MELEE.block) return '仅可精防';
  return result || (guard ? '举防中' : '');
});
</script>

<template>
  <div class="endurance" data-testid="melee-hud"
    :class="{ low: state.exhausted || current < MELEE.block, danger: state.warning || current < MELEE.parry }">
    <span class="meter" role="meter" aria-label="体力" aria-valuemin="0"
      :aria-valuenow="current" :aria-valuemax="state.max">体力 {{ current }}</span>
    <strong v-if="message && !state.charge">{{ message }}</strong>
  </div>
  <div v-if="state.charge" class="charge" data-testid="melee-charge"
    :class="{ trial: state.trial, ready: state.charge.ready, full: state.charge.power === 1 }">
    <svg viewBox="0 0 48 48" role="progressbar" aria-label="重击蓄力"
      :aria-valuenow="Math.floor(state.charge.progress * 100)">
      <circle cx="24" cy="24" r="19" stroke="#101317" stroke-opacity=".8" stroke-width="5" />
      <circle cx="24" cy="24" r="19" stroke="#fff" stroke-opacity=".3" stroke-width="2" />
      <circle cx="24" cy="24" r="19" pathLength="100" stroke="currentColor" stroke-width="3"
        :stroke-dasharray="state.charge.progress * 100 + ' 100'" />
      <path d="M24 1v8" :transform="'rotate(' + (360 * MELEE.minMs / MELEE.fullMs) + ' 24 24)'" />
    </svg>
    <span>{{ state.charge.ready ? '松开 · ' : '' }}{{ message }}</span>
  </div>
</template>

<style scoped>
.endurance,.charge {
  position:absolute; pointer-events:none; color:#90efd5; font-size:12px;
  font-variant-numeric:tabular-nums; text-shadow:0 1px 3px #000,0 0 5px #000;
}
.endurance { left:50%; top:calc(50% + 44px); transform:translateX(-50%); }
.meter { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
.endurance strong { font-weight:600; padding:2px 6px; background:#0a171dcc; border-radius:3px; }
.charge.ready { color:#ffd077; }
.low { color:#ffcd78; }
.danger { color:#ff9989; }
.charge { top:50%; left:50%; width:48px; height:48px; transform:translate(-50%,-50%); color:#e6ebed; }
.charge.trial { width: clamp(84px, 12.5vh, 148px); height: clamp(84px, 12.5vh, 148px); }
.charge.trial svg { stroke-width: 1px; }
.charge.trial span { top: calc(100% + 4px); }
.charge svg { width:100%; transform:rotate(-90deg); fill:none; }
.charge path { stroke:#fff; stroke-width:2; }
.charge span { position:absolute; top:calc(100% + 34px); left:50%; transform:translateX(-50%); white-space:nowrap; }
.full svg { filter:drop-shadow(0 0 4px #ffb337); }
</style>
