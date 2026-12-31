<script setup lang="ts">
import { computed } from 'vue';
import type { FpsArenaEngine } from '../../engine/fps-arena-engine';

// Mounted only while combat is stopped. Slot order comes from the actual loadout,
// including consumables, rather than the order of the starter recipes.
const props = defineProps<{ combat: FpsArenaEngine; openingSlot?: number }>();
const emit = defineEmits<{ select: [index: number] }>();
const shortcuts = computed(() => {
  const { combat } = props;
  const rows: { key: number; name: string; action: string; usable?: boolean }[] = [];
  let hasMelee = false;
  let hasGun = false;
  combat.slots.slice(0, 8).forEach((slot, index) => {
    if (slot.kind === 'heal') {
      rows.push({ key: index + 1, name: '治疗', action: '切换后按左键，使用一份治疗物品' });
      return;
    }
    if (slot.kind !== 'weapon') return;
    const spec = combat.activeSpecs[slot.key];
    if (!spec) return;
    const item = combat.board.placed.find((i) => i.uid === slot.caseUid);
    let name = slot.label;
    let action: string;
    let usable = true;
    if (spec.id === 'bow' || spec.id === 'crossbow') {
      const bow = spec.id === 'bow';
      usable = item?.durability !== 0 && !!spec.caseAmmoId && combat.countGridAmmo(spec.caseAmmoId) > 0;
      if (item?.durability === 0) action = '已损坏，换武器后再战，整备时可修理';
      else if (!usable) {
        action = bow ? '没有可用木箭，换武器或按 V 切换空手' : '没有可用弩矢，换武器或按 V 切换空手';
      } else {
        action = bow
          ? '按住右键等准星出现，再按住左键蓄力，松开左键放箭'
          : '按住右键等准星出现，左键发射，射后自动上弦';
      }
    } else if (spec.paradigm === 'melee' && !hasMelee) {
      hasMelee = true;
      if (item?.durability === 0 || spec.id === 'unarmed') {
        name = '双拳';
        action = '左键出拳，空格格挡，精防后按 F 反踢';
      } else {
        action = '左键轻击，按住右键蓄力后松开重击，空格格挡';
      }
    } else if (spec.resType === 'ammo' && !hasGun) {
      hasGun = true;
      usable = !spec.caseAmmoId || combat.countGridAmmo(spec.caseAmmoId) > 0;
      action = !usable
        ? '没有随身弹药，换武器或按 V 切换空手'
        : '按住右键等准星出现，左键射击，按 R 换弹';
    } else return;
    rows.push({ key: index + 1, name, action, usable });
  });
  return rows;
});
const choosing = computed(() => props.openingSlot !== undefined && shortcuts.value.some(row => row.usable));
</script>

<template>
  <div v-if="shortcuts.length" class="shortcuts" data-testid="extraction-controls">
    <div class="label">{{ choosing ? '点击选择起手武器　·　进战后按数字键切换' : '数字键切换装备' }}</div>
    <component v-for="row in shortcuts" :key="row.key" class="shortcut"
      :is="choosing && row.usable ? 'button' : 'div'"
      :data-testid="choosing && row.usable ? 'opening-slot-' + row.key : undefined"
      :aria-pressed="choosing && row.usable ? openingSlot === row.key - 1 : undefined"
      @click="choosing && row.usable && emit('select', row.key - 1)">
      <kbd>{{ row.key }}</kbd>
      <b>{{ row.name }}</b>
      <span>{{ row.action }}</span>
      <strong v-if="choosing && row.usable">{{ openingSlot === row.key - 1 ? '已选' : '选择' }}</strong>
    </component>
  </div>
</template>

<style scoped>
.shortcuts {
  margin: 0 0 14px;
  padding: 6px 12px;
  border-left: 2px solid #77dec3;
  background: #6fdfd00d;
  text-align: left;
  font-size: 13px;
  line-height: 1.65;
  color: #dbe9f1;
}
.label { color: #aec1cc; font-size: 12px; letter-spacing: .08em; margin-bottom: 3px; }
.shortcut {
  display: grid;
  grid-template-columns: 24px 5em 1fr auto;
  align-items: center;
  gap: 8px;
  padding: 6px;
}
.shortcut + .shortcut { border-top: 1px solid #b1d3da26; }
button.shortcut {
  color: inherit;
  background: #6fcddd09;
  font: inherit;
  text-align: left;
  border: 1px solid transparent;
  cursor: pointer;
  width: 100%;
}
button.shortcut:is(:hover, :focus-visible) { background: #65ddce20; border-color: #68d8c4; }
button.shortcut[aria-pressed="true"] { background: #76efcf18; border-color: #72dbc699; }
.shortcut strong { font-size: 12px; line-height: 1.5; color: #9cb5c5; }
[aria-pressed="true"] strong { color: #87ffdb; }
.shortcut b { color: #8aefdb; }
.shortcut kbd {
  text-align: center;
  border: 1px solid #f4c37780;
  border-bottom-width: 2px;
  border-radius: 4px;
  font: bold 14px/21px monospace;
  color: #ffcf84;
  background: #f4c3770d;
}
</style>
