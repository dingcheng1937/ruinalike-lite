<script setup lang="ts">
import { computed } from 'vue';
import { readFlag } from '@core/engine/conditions';
import { useGameStore } from '@core/stores/game';

const store = useGameStore();

const hp = computed(() => {
  const raw = readFlag(store.flags, 'status.hp');
  return typeof raw === 'number' ? Math.max(0, Math.min(100, Math.round(raw * 100 / (store.bundle.combat?.runDefaults.maxHp ?? 100)))) : 100;
});

const conditionInfo = computed(() => {
  if (hp.value >= 70) return { label: 'FINE', tone: 'fine' };
  if (hp.value >= 30) return { label: 'CAUTION', tone: 'caution' };
  return { label: 'DANGER', tone: 'danger' };
});

const knifeUses = computed<number | null>(() => {
  const hasDecl = Object.prototype.hasOwnProperty.call(
    store.bundle.region.flags ?? {},
    'status.knife_uses',
  );
  if (!hasDecl) return null;
  const raw = readFlag(store.flags, 'status.knife_uses');
  return typeof raw === 'number' ? Math.max(0, Math.round(raw)) : 0;
});
</script>

<template>
  <section
    v-if="store.screen === 'playing'"
    class="status-resource-hud"
    data-testid="status-resource-hud"
    aria-label="生理与资源状态"
  >
    <div class="status-bio-left">
      <span class="status-bio-eyebrow">BIOMETRIC STATUS</span>
      <div class="status-bio-badge" :class="conditionInfo.tone" data-testid="status-hp-label">
        <span class="status-pulse-dot" aria-hidden="true" />
        <strong>{{ conditionInfo.label }}</strong>
        <span class="status-hp-val">{{ hp }}%</span>
      </div>
    </div>

    <div class="status-bio-bar-wrap">
      <div class="status-bio-bar" :class="conditionInfo.tone" :style="{ width: `${hp}%` }" />
    </div>

    <div
      v-if="knifeUses !== null"
      class="status-knife-pill"
      :class="{ depleted: knifeUses <= 0 }"
      data-testid="status-knife-uses"
      :title="knifeUses > 0 ? `战斗小刀剩余 ${knifeUses}/3 次防身格挡耐久` : '战斗小刀防身耐久已耗尽（0/3）'"
    >
      <span>小刀防身 {{ knifeUses > 0 ? `${knifeUses}/3` : '已耗尽' }}</span>
      <span class="status-knife-pips" aria-hidden="true">
        <i v-for="n in 3" :key="n" class="status-knife-pip" :class="{ filled: n <= knifeUses }" />
      </span>
    </div>
  </section>
</template>

<style scoped>
.status-resource-hud {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 14px;
  border-bottom: 1px solid var(--border-subtle);
  background: rgba(11, 16, 26, 0.92);
  font-size: 11.5px;
}

.status-bio-left {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex-shrink: 0;
}

.status-bio-eyebrow {
  font-size: 9px;
  letter-spacing: 0.12em;
  color: var(--text-muted);
}

.status-bio-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.status-pulse-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}

.status-bio-badge.fine { color: #4ade80; }
.status-bio-badge.fine .status-pulse-dot { background: #4ade80; }
.status-bio-badge.caution { color: #fbbf24; }
.status-bio-badge.caution .status-pulse-dot { background: #fbbf24; }
.status-bio-badge.danger { color: #f87171; }
.status-bio-badge.danger .status-pulse-dot { background: #f87171; }

.status-hp-val {
  color: var(--text-muted);
  font-size: 11px;
}

.status-bio-bar-wrap {
  flex: 1;
  height: 6px;
  border-radius: 999px;
  background: rgba(148, 173, 214, 0.16);
  overflow: hidden;
}

.status-bio-bar {
  height: 100%;
  transition: width 240ms ease;
}

.status-bio-bar.fine { background: linear-gradient(90deg, #22c55e, #4ade80); }
.status-bio-bar.caution { background: linear-gradient(90deg, #d97706, #fbbf24); }
.status-bio-bar.danger { background: linear-gradient(90deg, #dc2626, #f87171); }

.status-knife-pill {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 7px;
  border-radius: 4px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-card);
  color: var(--text-muted);
  font-size: 11px;
}

.status-knife-pill.depleted {
  border-color: rgba(240, 110, 110, 0.45);
  color: #fca5a5;
}

.status-knife-pips {
  display: inline-flex;
  gap: 3px;
}

.status-knife-pip {
  width: 6px;
  height: 6px;
  border-radius: 2px;
  background: rgba(148, 173, 214, 0.22);
}

.status-knife-pip.filled {
  background: var(--accent-amber);
}
</style>
