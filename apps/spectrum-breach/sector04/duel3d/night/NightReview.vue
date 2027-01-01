<script setup lang="ts">
import { computed, toRaw } from 'vue';
import type { FpsArenaEngine } from '../../../../../packages/modules/depth-combat/engine/fps-arena-engine';
import { nightReview } from './review';

const props = defineProps<{ combat: FpsArenaEngine }>();
const rows = computed(() => nightReview(toRaw(props.combat)));
const wide = window.matchMedia('(min-width: 900px)').matches;
</script>

<template>
  <details class="review" data-testid="night-review" :open="wide">
    <summary>
      本局复盘
      <span>游戏时间　/　{{ combat.paired?.focus ? '专注可用' : '全程常速' }}</span>
    </summary>
    <div class="scroll" tabindex="0" aria-label="战斗记录" @wheel.stop>
      <table aria-label="关键动作与剩余资源">
        <thead>
          <tr>
            <th>秒</th><th>动作</th><th>生命</th><th>弹匣 / 备弹</th><th>刀耐久</th><th>体力</th>
            <th v-if="combat.paired?.focus">专注</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, i) in rows" :key="i" data-testid="night-event">
            <td>{{ (row.ms / 1000).toFixed(2) }}</td>
            <th scope="row">{{ row.action }}<span v-if="row.detail">{{ row.detail }}</span></th>
            <td>{{ row.hp }}</td>
            <td>{{ row.mag }} / {{ row.reserve }}</td>
            <td>{{ row.knife }}</td>
            <td>{{ row.stamina }}</td>
            <td v-if="combat.paired?.focus">{{ row.focus }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </details>
</template>

<style scoped>
.review {
  min-width: 0;
  width: 43%;
  max-width: 39em;
  flex: 0 0 auto;
  margin: auto 4vw auto auto;
  color: #e9f0f1;
  letter-spacing: 0;
  font-size: .9em;
  border-top: .16em solid var(--accent);
  background: linear-gradient(120deg, #111e2df7, #090e18f2);
  box-shadow: 0 1em 3em #02071061;
}
summary {
  padding: .86em 1em;
  font-weight: 800;
  color: var(--accent);
  cursor: pointer;
}
summary span { float: right; font-size: .86em; color: #bed2e1; }
.scroll { max-height: 57vh; overflow: auto; overscroll-behavior: contain; scrollbar-color: #607887 transparent; }
summary:focus-visible, .scroll:focus-visible { outline: 2px solid var(--accent); }
table {
  width: 100%;
  border-spacing: 0;
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  font-size: .94em;
}
thead { position: sticky; top: 0; background: #1c3043; }
thead th { color: var(--ice); font-size: .89em; }
th, td { padding: .62em .4em; border-bottom: 1px solid #adc6d527; }
th:first-child, td:first-child { padding-left: .85em; }
th:last-child, td:last-child { padding-right: .85em; }
th:nth-child(2) { text-align: left; padding-left: .9em; }
td:first-child { color: #a6bac9; }
tbody th { white-space: normal; min-width: 5em; }
tbody th span { color: #ffcc83; display: block; font-size: .86em; }
tbody tr:last-child { color: var(--accent); background: #402e1970; }
@media (max-width: 899px) {
  :global(.sector .briefing.night:has(> .review)) {
    flex-wrap: wrap;
    align-content: safe center;
  }
  .review { margin: .5em 5vw 1.2em; width: 90%; max-width: none; font-size: max(12px, .9em); }
  .scroll { max-height: 40vh; }
}
</style>
