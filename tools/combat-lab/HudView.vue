<script setup lang="ts">
import type { HudSnapshot, HudIntent } from '../../packages/modules/depth-combat/hud';
import { labels } from '../../packages/modules/depth-combat/engine/track';
defineProps<{ state: HudSnapshot }>();
const emit = defineEmits<{ intent: [HudIntent] }>();
</script>
<template>
  <section @contextmenu.prevent="emit('intent', { type: 'cancel' })">
    <header>
      生命 {{ state.hp }} / {{ state.maxHp }} <meter :value="state.hp" :max="state.maxHp" /> 体力
      <meter :value="state.stamina" :max="state.maxStamina" />
      <button @click="emit('intent', { type: 'pause' })">
        {{ state.paused ? '继续' : '暂停 · 手提箱' }}
      </button>
    </header>
    <div
      v-if="state.paused"
      class="board"
      :style="{ gridTemplateColumns: 'repeat(' + state.board.cols + ',1fr)' }"
    >
      <template v-for="item in state.board.items" :key="item.uid"
        ><span
          v-for="cell in item.cells"
          :key="cell.x + '-' + cell.y"
          :style="{ gridColumn: cell.x + 1, gridRow: cell.y + 1 }"
          >{{ item.name }}</span
        ></template
      >
    </div>
    <div v-else class="field">
      <h2 v-if="state.outcome">{{ state.outcome === 'victory' ? '威胁已清除' : state.outcome }}</h2>
      <article v-for="e in state.enemies" :key="e.uid">
        <small>{{ e.uid }}　{{ e.distance.toFixed(1) }} m</small>
        <h3>{{ e.name }} · {{ e.hp }}</h3>
        <progress :value="e.charge" :max="e.windup" />
        <div>
          <button
            v-for="p in e.parts"
            :key="p.part"
            :data-testid="'hud-' + e.uid + '-' + p.part"
            @click="emit('intent', { type: 'aim', enemy: e.uid, part: p.part })"
          >
            {{ labels[p.part] }}
          </button>
        </div>
        <button v-if="e.executable" @click="emit('intent', { type: 'execute', enemy: e.uid })">
          处决
        </button>
      </article>
    </div>
    <footer :inert="state.paused || !!state.outcome">
      <b v-if="state.weapon" data-testid="hud-weapon"
        >{{ state.weapon.name }}　{{ state.weapon.ammo ?? '—' }} 发　{{
          state.weapon.draw ? '举枪' : state.weapon.status
        }}　{{ Math.ceil(state.weapon.draw || state.weapon.remaining) }} ms</b
      >
      <span v-if="state.preselected"
        >预选 {{ state.preselected.enemy }} · {{ labels[state.preselected.part] }}</span
      >
      <button :disabled="!state.canGuard" @click="emit('intent', { type: 'guard' })">
        格挡 · {{ state.knife }}
      </button>
      <button
        :disabled="!state.canWithdraw"
        @pointerdown="
          ($event.currentTarget as HTMLElement).setPointerCapture($event.pointerId);
          emit('intent', { type: 'withdraw' });
        "
        @lostpointercapture="emit('intent', { type: 'release' })"
      >
        按住撤离
      </button>
      <progress v-if="state.retreat" :value="state.retreat" :max="state.exit" />
    </footer>
    <div class="slots" :inert="state.paused || !!state.outcome">
      <button
        v-for="(s, index) in state.slots"
        :key="index"
        :disabled="s.disabled"
        :class="{ picked: s.uid === state.selected }"
        @click="emit('intent', { type: 'slot', index })"
      >
        {{ index + 1 }}　{{ s.name }}
      </button>
    </div>
  </section>
</template>
<style scoped>
section {
  background: #101823;
  border: 1px solid #374453;
  padding: 2vw;
}
header,
footer,
.slots,
.field {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
header {
  justify-content: space-between;
}
.field,
.board {
  min-height: 40vh;
  margin: 20px 0;
  background: #090e16;
  padding: 16px;
  justify-content: center;
}
.board {
  display: grid;
  gap: 4px;
}
.board span,
article {
  padding: 12px;
  background: #192633;
  overflow-wrap: anywhere;
}
article {
  flex: 1;
  min-width: 160px;
  border-top: 2px solid #b88659;
}
button {
  padding: 10px;
  background: #202f40;
  border: 1px solid #435265;
  color: #eee;
  cursor: pointer;
}
button:hover,
.picked {
  border-color: #ffc36a;
  color: #ffc36a;
}
progress {
  width: 100%;
  accent-color: #eb9557;
  margin: 12px 0;
}
.slots {
  margin-top: 18px;
}
.slots button {
  flex: 1;
}
b {
  color: #ffcf87;
}
small {
  color: #9fc4d4;
}
</style>
