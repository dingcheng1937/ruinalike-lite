<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    name: string;
    durability?: number;
    size?: 'sm' | 'md' | 'lg';
  }>(),
  { size: 'md' },
);

const kind = computed(() => {
  const n = props.name || '';
  if (/霰弹|shotgun|m870|散弹/i.test(n) && !/弹药|弹盒|shell|ammo/i.test(n)) return 'shotgun';
  if (/手枪|pistol|银鹰|9mm/i.test(n) && !/弹药|弹匣|ammo/i.test(n)) return 'pistol';
  if (/弹药|弹匣|弹盒|霰弹|ammo|shell/i.test(n)) return 'ammo';
  if (/刀|knife|blade/i.test(n) || props.durability !== undefined) return 'knife';
  if (/闪光|flare|flash/i.test(n)) return 'flash';
  if (/急救|草药|药|spray|herb|med/i.test(n)) return 'medkit';
  if (/护盾|机芯|ward|core|shield/i.test(n)) return 'core';
  if (/瞄具|装弹|收束|护腕|laser|loader|choke|mod/i.test(n)) return 'attachment';
  if (/情报|档案|notes|intel/i.test(n)) return 'intel';
  return 'other';
});
</script>

<template>
  <svg
    class="hud-item-icon"
    :class="[`is-${size}`, `kind-${kind}`]"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <!-- Shotgun -->
    <template v-if="kind === 'shotgun'">
      <path d="M2 10h14l1-2h4v3l-3 1h-3v1.5l-4 .5-1-1H8l-2.5 3.5L3 16l2-3.5H2z" fill="currentColor" />
      <rect x="11" y="12.5" width="4.5" height="2" rx="0.4" fill="currentColor" opacity="0.65" />
    </template>
    <!-- Pistol -->
    <template v-else-if="kind === 'pistol'">
      <path d="M3 7h14.5v3.6H12l-.8 1.4H9.4L8 18H4.6l1.7-7.4H3z" fill="currentColor" />
      <rect x="5" y="5.5" width="2" height="1.5" fill="currentColor" opacity="0.7" />
      <rect x="14.5" y="5.5" width="2" height="1.5" fill="currentColor" opacity="0.7" />
    </template>
    <!-- Combat Knife -->
    <template v-else-if="kind === 'knife'">
      <path d="M19.5 3.5 11.2 11.8l-1.5-1.5L18 2z" fill="currentColor" />
      <path d="M9.8 10.2 13.8 14.2 12.6 15.4 8.6 11.4z" fill="currentColor" opacity="0.75" />
      <path d="M9.2 12.8 11.2 14.8 6.4 19.6a1.4 1.4 0 0 1-2-2z" fill="currentColor" />
    </template>
    <!-- Flashbang -->
    <template v-else-if="kind === 'flash'">
      <rect x="8.5" y="6.5" width="7" height="13" rx="1.2" fill="currentColor" />
      <path d="M10 4h4v2.5h-4zM14 4.5l3 1.5v3" fill="none" stroke="currentColor" stroke-width="1.5" />
      <line x1="8.5" y1="10.5" x2="15.5" y2="10.5" stroke="#0d0b09" stroke-width="1.2" />
      <line x1="8.5" y1="15.5" x2="15.5" y2="15.5" stroke="#0d0b09" stroke-width="1.2" />
      <path d="M12 1 12.8 2.8M18.5 3.5l-1.4 1.4M5.5 3.5l1.4 1.4" stroke="currentColor" stroke-width="1.3" />
    </template>
    <!-- Medical / Herbs -->
    <template v-else-if="kind === 'medkit'">
      <rect x="4" y="6" width="16" height="13" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8" />
      <path d="M9 6V4.5h6V6" fill="none" stroke="currentColor" stroke-width="1.6" />
      <path d="M10.7 9.2h2.6v2.1h2.1v2.6h-2.1v2.1h-2.6v-2.1H8.6v-2.6h2.1z" fill="currentColor" />
    </template>
    <!-- Shield Core -->
    <template v-else-if="kind === 'core'">
      <path d="M12 2.5 20 7v10l-8 4.5L4 17V7z" fill="none" stroke="currentColor" stroke-width="1.8" />
      <path d="M12 6.5 16.5 9v6L12 17.5 7.5 15V9z" fill="currentColor" opacity="0.72" />
    </template>
    <!-- Weapon Attachment -->
    <template v-else-if="kind === 'attachment'">
      <circle cx="12" cy="12" r="6.5" fill="none" stroke="currentColor" stroke-width="1.6" />
      <circle cx="12" cy="12" r="1.8" fill="currentColor" />
      <path d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22" stroke="currentColor" stroke-width="1.6" />
    </template>
    <!-- Intel Dossier -->
    <template v-else-if="kind === 'intel'">
      <path d="M5 4h10l4 4v12H5z" fill="none" stroke="currentColor" stroke-width="1.7" />
      <path d="M15 4v4h4M8 11h8M8 14.5h6M8 17.5h4" stroke="currentColor" stroke-width="1.4" />
    </template>
    <!-- Ammo -->
    <template v-else-if="kind === 'ammo'">
      <path d="M6.5 19V9.5L8 6l1.5 3.5V19zM11 19V9.5L12.5 6 14 9.5V19zM15.5 19V9.5L17 6l1.5 3.5V19z" fill="currentColor" />
      <line x1="5" y1="19.5" x2="20" y2="19.5" stroke="currentColor" stroke-width="1.6" />
    </template>
    <!-- Fallback -->
    <template v-else>
      <path d="M12 4 20 12 12 20 4 12z" fill="none" stroke="currentColor" stroke-width="1.8" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" />
    </template>
  </svg>
</template>

<style scoped>
.hud-item-icon {
  display: block;
  flex-shrink: 0;
}
.hud-item-icon.is-sm {
  width: 16px;
  height: 16px;
}
.hud-item-icon.is-md {
  width: 22px;
  height: 22px;
}
.hud-item-icon.is-lg {
  width: 34px;
  height: 34px;
}
</style>
