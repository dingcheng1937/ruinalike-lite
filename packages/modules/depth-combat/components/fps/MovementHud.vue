<script setup lang="ts">
import { computed } from 'vue';
import MovementRadar from './MovementRadar.vue';
import { DODGE, rotateDirection, type CorridorMovement, type Crate } from '../../../../combat-core/corridor-movement';
const props = defineProps<{
  position: Pick<
    CorridorMovement,
    'x' | 'z' | 'yaw' | 'controlTurn' | 'cooldown' | 'pulse' | 'lastDodge' | 'blocked' | 'sliding'
  >;
  boxes: Crate[];
  enemies: { x: number; z: number; bay: string | number }[];
  combat?: boolean;
  notice?: string;
}>();
const arrows = { KeyW: '↑', KeyA: '←', KeyS: '↓', KeyD: '→' };

const sliding = computed(() => {
  const { sliding, controlTurn } = props.position;
  return sliding ? arrows[rotateDirection(sliding, -controlTurn)] : '';
});
const ready = computed(() => 1 - props.position.cooldown / DODGE.cooldown);
const pulse = computed(() => props.position.pulse);
const effect = computed(() => {
  const { lastDodge, controlTurn } = props.position;
  return lastDodge && rotateDirection(lastDodge, -controlTurn);
});
</script>
<template>
  <div class="movement-hud" :class="{ combat }" data-testid="movement-hud">
    <div
      v-if="pulse"
      class="speed"
      :class="effect"
      :style="{ opacity: pulse, '--spread': 1 + (1 - pulse) * 0.22 }"
    >
      <svg viewBox="0 0 1000 600" preserveAspectRatio="none">
        <g v-for="side in [1, -1]" :key="side" :transform="'translate(500 300) scale(' + side + ' 1)'">
          <path
            v-for="n in 23"
            :key="n"
            :opacity="0.34 + (n % 4) * 0.15"
            :d="
              'M510 ' +
              (n * 29 - 350) +
              ' l0 4 L' +
              (310 + ((n * 31) % 158)) +
              ' ' +
              (n * 29 - 350) * 0.68 +
              'Z'
            "
          />
        </g>
      </svg>
    </div>
    <MovementRadar
      :x="position.x"
      :z="position.z"
      :yaw="position.yaw"
      :boxes="boxes"
      :enemies="enemies"
    />
    <div v-if="notice" class="blocked notice">{{ notice }}</div>
    <div v-else-if="sliding" class="blocked sliding">{{ sliding }} 贴箱绕行</div>
    <div v-else-if="position.blocked" class="blocked">受阻</div>
    <div class="dash" :class="{ cooling: ready < 1, flash: pulse > 0 }">
      {{ pulse ? '闪避触发' : ready < 1 ? '闪避冷却' : '闪避就绪' }}
      <div><i :style="{ transform: 'scaleX(' + ready + ')' }" /></div>
    </div>
  </div>
</template>
<style scoped>
.movement-hud {
  position: absolute;
  inset: 0;
  pointer-events: none;
  font-size: 13px;
  text-shadow: 0 1px 4px #000;
}
.radar {
  left: clamp(16px, 3vw, 40px);
}
.dash {
  position: absolute;
  bottom: clamp(16px, 3vw, 40px);
  right: clamp(16px, 3vw, 40px);
}
.combat .dash {
  bottom: auto;
  right: auto;
  left: clamp(16px, 3vw, 40px);
  top: calc(clamp(16px, 3vw, 40px) + 47px + min(36vh, 264px, 29vw));
  text-align: left;
}
.blocked {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
}
.blocked {
  margin-top: 38px;
  color: #ffd19a;
  letter-spacing: 0.16em;
  background: #150c08ab;
  padding: 4px 10px;
}
.notice {
  top: auto;
  bottom: 12%;
  color: #ffe6b8;
  border: 1px solid #e6bd734d;
  background: #101414df;
  font-size: clamp(12px, 1.2vw, 16px);
  padding: 6px 13px;
  letter-spacing: .08em;
}
.sliding {
  color: #b4fff3;
  background: #02181bc9;
}
.speed {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: linear-gradient(var(--from), #59fff9b0, transparent 18%);
  box-shadow: inset 0 0 6vw #84faff6e;
}
.speed svg {
  width: 100%;
  height: 100%;
  fill: #b1fffa;
  transform: scale(var(--spread));
}
.KeyA {
  --from: to right;
}
.KeyD {
  --from: to left;
}
.KeyW {
  --from: to bottom;
}
.KeyS {
  --from: to top;
}
.KeyA svg {
  transform-origin: 100% 50%;
}
.KeyD svg {
  transform-origin: 0 50%;
}
.KeyS svg {
  transform: scale(calc(2.22 - var(--spread)));
}
@media (prefers-reduced-motion: reduce) {
  .speed svg {
    display: none;
  }
}
.dash {
  color: #9affea;
  margin-left: auto;
  text-align: right;
  min-width: 98px;
  letter-spacing: 0.12em;
}
.cooling {
  color: #ffd19a;
}
.dash div {
  margin-top: 7px;
  height: 3px;
  background: #ffffff40;
}
.flash {
  color: #f1ffff;
  text-shadow: 0 0 10px #70ffef;
}
.flash div {
  background: #bcfff6;
  box-shadow: 0 0 12px #70ffef;
}
i {
  display: block;
  height: 100%;
  background: currentColor;
  transform-origin: left;
}
</style>
