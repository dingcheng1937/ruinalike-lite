<script setup lang="ts">
import { nextTick, onUnmounted, ref, watch } from 'vue';
import { getActiveModules } from '@core/modules/registry';
import { useGameStore } from '@core/stores/game';

const store = useGameStore();
const activeModules = getActiveModules();
const logSlotEl = ref<HTMLElement | null>(null);
const speakerPulse = ref(false);
let speakerPulseTimer: number | undefined;

watch(
  [() => store.log.length, () => store.latestSpeaker.id, () => store.latestSpeaker.mood],
  ([logLen]) => {
    if (logLen <= 0) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
    speakerPulse.value = false;
    window.clearTimeout(speakerPulseTimer);
    window.requestAnimationFrame(() => {
      speakerPulse.value = true;
      speakerPulseTimer = window.setTimeout(() => {
        speakerPulse.value = false;
      }, 650);
    });
  },
);

onUnmounted(() => {
  window.clearTimeout(speakerPulseTimer);
});

watch(
  [() => store.log.length, () => store.activeChoices.length],
  async () => {
    await nextTick();
    if (logSlotEl.value) {
      logSlotEl.value.scrollTop = logSlotEl.value.scrollHeight;
    }
  },
  { flush: 'post' },
);

function openSave() {
  store.refreshSaveList();
  store.saveModalMode = 'save';
}

function openLoad() {
  store.refreshSaveList();
  store.saveModalMode = 'load';
}
</script>

<template>
  <aside class="ruina-hud" data-testid="ruina-hud" aria-label="状态与叙事记录">
    <!-- Top Compact Status Header -->
    <header class="hud-header">
      <div class="hud-header-top">
        <span class="hud-area">{{ store.bundle.region.hud?.areaLabel }}</span>
        <span class="hud-badge" :class="{ alert: store.hudBadge.alert }">{{ store.hudBadge.text }}</span>
      </div>
      <div class="hud-pills-row">
        <div class="hud-pills">
          <span
            v-for="pill in store.hudPills"
            :key="pill.id"
            class="hud-pill"
            :class="{ lit: pill.lit }"
          >
            {{ pill.label }}
          </span>
        </div>
        <div class="hud-sys-btns">
          <button
            v-if="store.hasFilesCatalog"
            type="button"
            class="btn-mini"
            data-testid="btn-open-files"
            title="档案线索册 (F)"
            @click="store.openFilesModal()"
          >
            档案<span v-if="store.unreadFileIds.length > 0" class="hud-unread-count">{{ store.unreadFileIds.length }}</span>
          </button>
          <button
            type="button"
            class="btn-mini"
            data-testid="btn-open-quests"
            title="任务与阶段目标 (J)"
            @click="store.questLogOpen = true"
          >
            任务
          </button>
          <button
            type="button"
            class="btn-mini"
            data-testid="btn-open-backlog"
            title="对话回顾 (L)"
            @click="store.backlogOpen = true"
          >
            回顾
          </button>
          <button type="button" class="btn-mini" data-testid="btn-open-save" @click="openSave">存档</button>
          <button type="button" class="btn-mini" data-testid="btn-open-load-hud" @click="openLoad">读档</button>
        </div>
      </div>
    </header>

    <component
      :is="mod.sidebarSlotComponent"
      v-for="mod in activeModules.filter((m) => Boolean(m.sidebarSlotComponent))"
      :key="`side-${mod.id}`"
    />

    <!-- Current Speaker Card -->
    <section
      class="hud-speaker-card"
      :class="{ 'is-speaking': speakerPulse }"
      :data-speaker-id="store.latestSpeaker.id"
      :data-speaker-mood="store.latestSpeaker.mood"
      data-testid="ruina-speaker-card"
    >
      <div v-if="store.latestSpeaker.portrait" class="hud-speaker-portrait-wrap">
        <Transition name="portrait-swap" mode="out-in">
          <img
            :key="`${store.latestSpeaker.id}:${store.latestSpeaker.mood}:${store.latestSpeaker.portrait}`"
            :src="store.latestSpeaker.portrait"
            :alt="store.latestSpeaker.name"
            class="hud-speaker-portrait"
            data-testid="ruina-speaker-portrait"
          />
        </Transition>
      </div>
      <div class="hud-speaker-info">
        <span class="hud-speaker-eyebrow">SPEAKER</span>
        <strong data-testid="ruina-speaker-name">{{ store.latestSpeaker.name }}</strong>
      </div>
    </section>

    <!-- Scrollable Cross-Room Disco Log -->
    <section ref="logSlotEl" class="hud-log-slot" data-testid="ruina-disco-log-slot" aria-label="对话与线索记录">
      <article v-for="entry in store.log" :key="entry.id" class="hud-log-entry">
        <div class="hud-log-meta">
          <span class="hud-log-speaker">{{ entry.speakerName }}</span>
          <span class="hud-log-loc">{{ entry.locationName }}</span>
        </div>
        <p class="hud-log-text">{{ entry.text }}</p>
      </article>

      <!-- Inline Ink Choices (ready for branching narrative) -->
      <div v-if="store.activeChoices.length > 0" class="hud-choices">
        <button
          v-for="ch in store.activeChoices"
          :key="ch.index"
          type="button"
          class="hud-choice-btn"
          :data-testid="`narrative-choice-${ch.index}`"
          @click="store.chooseNarrativeOption(ch.index)"
        >
          ▸ {{ ch.text }}
        </button>
      </div>
    </section>

    <!-- Quest Objective Strip -->
    <button
      v-if="store.activeQuestSummary"
      type="button"
      class="hud-quest-strip"
      data-testid="hud-quest-strip-btn"
      title="点击展开任务与阶段目标 (J)"
      @click="store.questLogOpen = true"
    >
      <span class="hud-quest-tag">{{ store.activeQuestSummary.completed ? '已完成' : '当前目标' }}</span>
      <span class="hud-quest-text">{{ store.activeQuestSummary.objectiveText }}</span>
    </button>

    <!-- File Unlock Banner -->
    <button
      v-if="store.fileBanner"
      type="button"
      class="hud-item-banner hud-file-banner"
      data-testid="ruina-file-banner"
      role="status"
      @click="store.openFilesModal(store.fileBanner.id)"
    >
      <span>📄 收录档案：<strong>{{ store.fileBanner.title }}</strong>（点击查阅）</span>
    </button>

    <!-- Item Gain Banner -->
    <div v-if="store.itemBanner" class="hud-item-banner" data-testid="ruina-item-banner" role="status">
      <img v-if="store.itemBanner.icon" :src="store.itemBanner.icon" :alt="store.itemBanner.name" class="hud-banner-icon" />
      <span>获得道具：<strong>{{ store.itemBanner.name }}</strong> ×{{ store.itemBanner.count }}</span>
    </div>

    <!-- Bottom Quick Inventory Strip -->
    <footer class="hud-inv-strip" data-testid="ruina-inv-strip">
      <div class="hud-inv-strip-head">
        <span>随身证物（{{ store.ownedItems.length }}）</span>
        <button
          v-if="store.readyCombines.length > 0"
          type="button"
          class="hud-combine-ready-pill"
          data-testid="ruina-inv-combine-ready"
          @click="store.openInventoryModal(store.readyCombines[0].inputs[0])"
        >
          ✦ 可组合道具
        </button>
      </div>
      <div class="hud-inv-chips">
        <button
          v-for="item in store.ownedItems"
          :key="item.id"
          type="button"
          class="hud-inv-chip"
          :class="{ active: store.inspectedItemId === item.id }"
          :data-testid="`ruina-inv-icon-${item.id}`"
          :title="`${item.name}：${item.description}`"
          @click="store.openInventoryModal(item.id)"
        >
          <img v-if="item.icon" :src="item.icon" :alt="item.name" class="hud-inv-chip-img" />
          <span class="hud-inv-chip-name">{{ item.name }}</span>
        </button>
        <span v-if="store.ownedItems.length === 0" class="hud-inv-empty">暂无证物</span>
      </div>
      <div
        v-if="store.inspectedItem"
        class="hud-inv-inspect-card"
        data-testid="ruina-inv-inspect-card"
      >
        <div class="hud-inv-inspect-head">
          <strong>{{ store.inspectedItem.name }}</strong>
          <button
            type="button"
            class="btn-mini"
            data-testid="ruina-inv-inspect-close"
            @click="store.inspectedItemId = ''"
          >
            收起
          </button>
        </div>
        <p>{{ store.inspectedItem.description }}</p>
      </div>
    </footer>
  </aside>
</template>
