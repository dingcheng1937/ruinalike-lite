<script setup lang="ts">
import { ref } from 'vue';
import type {
  ArenaActionModel,
  ClockSnapshot,
  PlayerActionSnapshot,
  TimelineEntry,
  TimelineSummary,
} from '../../engine/fps-arena-engine';

export interface TimelineEnemyLane {
  uid: string;
  name: string;
  hp: number;
  maxHp: number;
  aiState: string;
  distance: number;
  chargeMs: number;
  windupMs: number;
  parryWindow: boolean;
  recoveryMs: number;
  downMs: number;
  proneMs: number;
}

export interface TimelinePanelData {
  model: ArenaActionModel;
  clock: ClockSnapshot;
  renderFps: number;
  reducedMotion: boolean;
  player: PlayerActionSnapshot;
  stamina: number;
  maxStamina: number;
  knife: number;
  enemies: TimelineEnemyLane[];
  summary: TimelineSummary;
  entries: readonly TimelineEntry[];
}

const props = defineProps<{
  data: TimelinePanelData;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const copied = ref(false);

function phaseColor(phase: string): string {
  switch (phase) {
    case 'windup':
      return '#f59e0b';
    case 'strike':
    case 'lunge_strike':
    case 'lunge':
      return '#ef4444';
    case 'recovery_locked':
      return '#f97316';
    case 'recovery_open':
    case 'recovery':
      return '#38bdf8';
    case 'guard':
      return '#22d3ee';
    case 'reload':
      return '#a855f7';
    case 'lower':
    case 'raise':
      return '#94a3b8';
    case 'stagger':
    case 'wince':
    case 'prone':
      return '#facc15';
    default:
      return '#4ade80';
  }
}

async function copyJson(): Promise<void> {
  try {
    const payload = JSON.stringify(
      {
        model: props.data.model,
        clock: props.data.clock,
        reducedMotion: props.data.reducedMotion,
        summary: props.data.summary,
        entries: props.data.entries,
      },
      null,
      2,
    );
    await navigator.clipboard.writeText(payload);
    copied.value = true;
    window.setTimeout(() => {
      copied.value = false;
    }, 1200);
  } catch {
    copied.value = false;
  }
}
</script>

<template>
  <aside class="at-panel" data-testid="action-timeline-panel">
    <header class="at-head">
      <div class="at-title-row">
        <span class="at-badge" :class="data.model === 'unified' ? 'is-unified' : 'is-legacy'">
          {{ data.model === 'unified' ? 'UNIFIED · 100Hz (10ms)' : 'LEGACY · VARIABLE DT' }}
        </span>
        <span class="at-meta">
          T{{ data.clock.tickIndex }} · {{ data.clock.simTimeMs }}ms · α={{ data.clock.alpha.toFixed(2) }} ·
          {{ data.renderFps }} FPS
        </span>
        <span v-if="data.reducedMotion" class="at-rm">减弱动态</span>
      </div>
      <div class="at-head-actions">
        <button type="button" class="at-btn" data-testid="timeline-copy-json" @click="copyJson">
          {{ copied ? '已复制' : '复制 JSON' }}
        </button>
        <button type="button" class="at-btn" data-testid="timeline-close" @click="emit('close')">
          F3 隐藏
        </button>
      </div>
    </header>

    <section class="at-lanes">
      <div class="at-lane">
        <div class="at-lane-label">
          <strong>PLAYER</strong>
          <span :style="{ color: phaseColor(data.player.phase) }">{{ data.player.phase }}</span>
          <small v-if="data.player.actionId">#{{ data.player.actionId }}</small>
          <small v-if="data.player.defenseLocked" class="at-tag-warn">锁防</small>
          <small v-if="data.player.buffered" class="at-tag-buf">缓冲: {{ data.player.buffered }}</small>
        </div>
        <div class="at-bar-track">
          <div
            class="at-bar-fill"
            :style="{
              width: `${Math.round(data.player.phaseProgress * 100)}%`,
              background: phaseColor(data.player.phase),
            }"
          />
        </div>
        <div class="at-lane-meta">
          <span>{{ data.player.label }}</span>
          <span>体 {{ Math.round(data.stamina) }}/{{ data.maxStamina }} · 刀 {{ data.knife }}</span>
        </div>
      </div>

      <div v-for="foe in data.enemies" :key="foe.uid" class="at-lane">
        <div class="at-lane-label">
          <strong>{{ foe.uid }}</strong>
          <span>{{ foe.name }}</span>
          <span :style="{ color: phaseColor(foe.aiState) }">{{ foe.aiState }}</span>
          <small v-if="foe.parryWindow" class="at-tag-parry">精防窗</small>
        </div>
        <div class="at-bar-track">
          <div
            class="at-bar-fill"
            :style="{
              width: `${Math.min(100, Math.round((foe.chargeMs > 0 ? foe.chargeMs / Math.max(1, foe.windupMs) : foe.downMs > 0 ? foe.downMs / 2800 : foe.recoveryMs / 520) * 100))}%`,
              background: foe.parryWindow ? '#fde047' : phaseColor(foe.aiState),
            }"
          />
        </div>
        <div class="at-lane-meta">
          <span>HP {{ foe.hp }}/{{ foe.maxHp }}</span>
          <span>{{ foe.distance.toFixed(2) }}m</span>
        </div>
      </div>
    </section>

    <section class="at-summary">
      <span>结算 {{ data.summary.strikeCount }}</span>
      <span>最大单动作结算 {{ data.summary.maxSettlementPerAction }}</span>
      <span>缓冲 {{ data.summary.bufferConsumedCount }}/{{ data.summary.bufferQueuedCount }}</span>
      <span>打断 {{ data.summary.interruptCount }}</span>
    </section>

    <ul class="at-log" data-testid="timeline-event-list">
      <li v-for="entry in data.entries.slice(-18).reverse()" :key="entry.seq">
        <span class="at-t">{{ entry.timeMs }}ms</span>
        <span class="at-a">{{ entry.actor }}</span>
        <span class="at-c" :style="{ color: phaseColor(entry.phase) }">{{ entry.channel }}/{{ entry.phase }}</span>
        <span class="at-d">{{ entry.actionId ? `#${entry.actionId} ` : '' }}{{ entry.detail }}</span>
      </li>
    </ul>
  </aside>
</template>

<style scoped>
.at-panel {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 32;
  width: 370px;
  max-height: calc(100% - 24px);
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 7px;
  background: rgba(7, 11, 18, 0.88);
  border: 1px solid rgba(148, 163, 184, 0.32);
  color: #e2e8f0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  pointer-events: auto;
  backdrop-filter: blur(4px);
}

.at-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.at-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.at-badge {
  padding: 1px 6px;
  border-radius: 4px;
  font-weight: 700;
  font-size: 10px;
}

.at-badge.is-unified {
  background: rgba(34, 211, 238, 0.18);
  color: #67e8f9;
  border: 1px solid rgba(34, 211, 238, 0.45);
}

.at-badge.is-legacy {
  background: rgba(245, 158, 11, 0.18);
  color: #fde68a;
  border: 1px solid rgba(245, 158, 11, 0.45);
}

.at-meta {
  color: #94a3b8;
  font-size: 10px;
}

.at-rm {
  background: rgba(168, 85, 247, 0.2);
  color: #d8b4fe;
  padding: 1px 5px;
  border-radius: 3px;
  font-size: 10px;
}

.at-head-actions {
  display: flex;
  gap: 4px;
}

.at-btn {
  background: rgba(30, 41, 59, 0.85);
  border: 1px solid rgba(148, 163, 184, 0.32);
  color: #e2e8f0;
  border-radius: 4px;
  padding: 2px 6px;
  font-size: 10px;
  cursor: pointer;
}

.at-btn:hover {
  border-color: #38bdf8;
  color: #bae6fd;
}

.at-lanes {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.at-lane {
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid rgba(148, 163, 184, 0.18);
  border-radius: 5px;
  padding: 4px 6px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.at-lane-label,
.at-lane-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.at-lane-label {
  justify-content: flex-start;
}

.at-lane-meta {
  color: #94a3b8;
  font-size: 10px;
}

.at-bar-track {
  height: 4px;
  border-radius: 2px;
  background: rgba(51, 65, 85, 0.7);
  overflow: hidden;
}

.at-bar-fill {
  height: 100%;
  transition: none;
}

.at-tag-warn {
  background: rgba(239, 68, 68, 0.2);
  color: #fca5a5;
  padding: 0 4px;
  border-radius: 3px;
}

.at-tag-buf {
  background: rgba(56, 189, 248, 0.2);
  color: #7dd3fc;
  padding: 0 4px;
  border-radius: 3px;
}

.at-tag-parry {
  background: rgba(250, 204, 21, 0.25);
  color: #fef08a;
  padding: 0 4px;
  border-radius: 3px;
}

.at-summary {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  color: #cbd5e1;
  font-size: 10px;
  border-top: 1px solid rgba(148, 163, 184, 0.2);
  border-bottom: 1px solid rgba(148, 163, 184, 0.2);
  padding: 3px 0;
}

.at-log {
  margin: 0;
  padding: 0;
  list-style: none;
  overflow-y: auto;
  max-height: 180px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.at-log li {
  display: grid;
  grid-template-columns: 48px 46px 96px 1fr;
  gap: 4px;
  line-height: 1.3;
  font-size: 10px;
  color: #cbd5e1;
}

.at-t {
  color: #64748b;
}

.at-a {
  color: #f8fafc;
  font-weight: 600;
}

.at-d {
  color: #94a3b8;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
