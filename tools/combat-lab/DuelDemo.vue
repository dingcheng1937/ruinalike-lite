<script setup lang="ts">
import { shallowRef } from 'vue';
import DuelPanel from '../../packages/modules/depth-combat/components/DuelPanel.vue';
import type { DepthCombatRequest } from '../../packages/modules/depth-combat/hooks';
import { DepthEncounterDefSchema } from '../../packages/schema/combat';
import data from './duel.json';

const encounter = DepthEncounterDefSchema.parse(data);
const req = shallowRef<DepthCombatRequest>({
  encounterId: encounter.id, encounter, playerHp: 100, maxHp: 100,
  knifeDurability: 100, hasBarrier: true, availableWeapons: ['pistol', 'shotgun'],
  ammo: { pistol: { mag: 5, reserve: 0 }, shotgun: { mag: 3, reserve: 0 } },
  medicalItems: [{ id: 'kit', name: '急救药', healAmount: 40, count: 1 }],
  enemiesSnapshot: null,
});
</script>
<template>
  <DuelPanel :key="req.receipt ? 'score' : 'practice'" :req="req" practice
    @finish="req = { ...req, receipt: $event }" />
</template>
