<script setup lang="ts">
import { computed } from 'vue';
import { useGameStore } from '@core/stores/game';
import type { DepthCombatPersistentState } from '../hooks';
import { DEPTH_COMBAT_MODULE_ID } from '../hooks';

const store = useGameStore();

const readiness = computed(() => {
  const st = store.getModuleState(DEPTH_COMBAT_MODULE_ID) as
    | DepthCombatPersistentState
    | undefined;
  const pistol = st?.ammo?.pistol ? st.ammo.pistol.mag + st.ammo.pistol.reserve : 0;
  const shotgun = st?.ammo?.shotgun ? st.ammo.shotgun.mag + st.ammo.shotgun.reserve : 0;
  const knife = st?.knifeDurability ?? 100;
  return { pistol, shotgun, knife };
});
</script>

<template>
  <div class="depth-combat-hud-slot" data-testid="depth-combat-hud-slot">
    <div class="depth-combat-hud-row">
      <span class="depth-combat-hud-label">战备状态</span>
      <span class="depth-combat-hud-vals">
        9mm <strong>{{ readiness.pistol }}</strong> · 霰弹 <strong>{{ readiness.shotgun }}</strong> · 刀 <strong>{{ readiness.knife }}%</strong>
      </span>
    </div>
  </div>
</template>

<style scoped>
.depth-combat-hud-slot {
  margin-top: 6px;
  padding: 6px 10px;
  border-radius: 6px;
  background: rgba(19, 26, 40, 0.85);
  border: 1px solid rgba(148, 173, 214, 0.2);
}

.depth-combat-hud-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 11px;
}

.depth-combat-hud-label {
  color: var(--text-muted);
}

.depth-combat-hud-vals strong {
  color: var(--accent-amber);
}
</style>
