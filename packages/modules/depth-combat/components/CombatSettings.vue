<script setup lang="ts">
import { useSettingsStore, type CombatInputScheme } from '@core/stores/settings';

const settings = useSettingsStore();
const inputSchemeOptions: Array<{ value: CombatInputScheme; label: string }> = [
  { value: 'mouse', label: '键鼠标准' },
  { value: 'trackpad', label: '触控板常驻举枪' },
];
</script>

<template>
  <div class="settings-row">
    <div class="settings-label">
      <strong>战斗输入方案</strong>
      <small>触控板方案会在战斗中常驻举枪缩圈，按当前设备选择即可</small>
    </div>
    <div class="settings-segmented" role="group" aria-label="战斗输入方案">
      <button
        v-for="opt in inputSchemeOptions"
        :key="opt.value"
        type="button"
        class="btn-mini"
        :class="{ active: settings.combatInputScheme === opt.value }"
        :data-testid="`settings-combat-input-${opt.value}`"
        @click="settings.combatInputScheme = opt.value"
      >
        {{ opt.label }}
      </button>
    </div>
  </div>
</template>
