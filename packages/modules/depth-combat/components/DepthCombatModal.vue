<script setup lang="ts">
import { computed } from 'vue';
import { useGameStore } from '@core/stores/game';
import BeltPanel from './BeltPanel.vue';
import { settleTrack, trackLoad } from '../engine/track-result';
import { DEPTH_COMBAT_MODULE_ID, type DepthCombatRequest } from '../hooks';

const store = useGameStore();
const debugTrack = __RUINALIKE_TEST_HOOK__;

const isOpen = computed(() => store.activeInteraction?.channel === DEPTH_COMBAT_MODULE_ID);
const req = computed(() =>
  isOpen.value ? (store.activeInteraction?.payload as DepthCombatRequest | undefined) : undefined,
);

// The offline practice page owns an isolated request, never the campaign store.
const labEncounter = document.querySelector('meta[name="track-practice"]')
  ? Object.values(store.bundle.combat?.encounters ?? {}).find((enc) => enc.track)
  : undefined;
</script>

<template>
  <Teleport to="body">
    <BeltPanel
      v-if="labEncounter && store.bundle.gridCase"
      :enc="labEncounter"
      :catalog="store.bundle.gridCase"
    />
    <div v-else-if="req?.report" class="track-report" data-testid="track-report">
      <article>
        <small>{{ req.encounter.name }}　 /　 战损清单</small>
        <h2>
          {{
            { victory: '威胁已清除', defeated: '重伤倒地', evacuated: '已脱离战斗' }[
              req.report.outcome
            ]
          }}
        </h2>
        <p>
          生命 {{ req.playerHp }} → {{ req.report.nextHp }}　·　刀具消耗
          {{ req.report.stats.knifeSpent }}　·　防御刀剩余 {{ req.report.nextKnifeDurability }}
        </p>
        <p>
          手枪弹 −{{ req.report.stats.pistolShots }}　余
          {{ req.report.nextAmmo.pistol.mag + req.report.nextAmmo.pistol.reserve }}　·　霰弹 −{{
            req.report.stats.shotgunShots
          }}　余 {{ req.report.nextAmmo.shotgun.mag + req.report.nextAmmo.shotgun.reserve }}
        </p>
        <p>
          用药 {{ req.report.stats.healsUsed }}　·　格挡 {{ req.report.stats.blocks }}（完美
          {{ req.report.stats.parries }}）　·　处决
          {{ req.report.stats.meleeExecutions }}　·　打断
          {{ req.report.summary.interrupts }}　·　用时
          {{ (req.report.summary.elapsed / 1000).toFixed(1) }}s
        </p>
        <p v-if="req.report.summary.activations">
          <small>配件触发次数</small>　精准
          {{ req.report.summary.activations.precision }}　·　截击
          {{ req.report.summary.activations.interrupt }}　·　耐用刀柄
          {{ req.report.summary.activations.guard }}
        </p>
        <p v-if="req.report.outcome === 'evacuated'">
          残敌 {{ req.report.remainingEnemies.map((e) => e.uid + ' · ' + e.hp + ' HP').join(' / ') }}
        </p>

        <button data-testid="track-close" @click="store.resolveModuleInteraction(true)">
          返回现场
        </button>
      </article>
    </div>
    <BeltPanel
      v-else-if="req?.encounter.track && store.bundle.gridCase"
      :enc="req.encounter"
      :catalog="store.bundle.gridCase"
      :load="trackLoad(req)"
      :initial="req.layout"
      :supplied="req.suppliesReceived"
      :debug="debugTrack"
      @finish="store.resolveModuleInteraction(settleTrack($event, req!))"
    />
  </Teleport>
</template>

<style scoped>
.track-report {
  position: fixed;
  z-index: 10010;
  inset: 0;
  display: grid;
  place-items: center;
  background: #070e11ee;
  color: #e8ede9;
  font: 16px/1.6 system-ui;
}
.track-report article {
  background: #152227;
  border: 1px solid #4a6668;
  padding: 36px;
  max-width: 95vw;
}
.track-report small {
  color: #edcb8d;
}
.track-report button {
  border: 0;
  padding: 12px 24px;
  color: #10241d;
  background: #addeca;
  cursor: pointer;
}
</style>
