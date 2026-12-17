<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import type { LogEntry } from '@core/engine/types';
import { getActiveModules } from '@core/modules/registry';
import { useGameStore } from '@core/stores/game';
import { useSettingsStore } from '@core/stores/settings';

const store = useGameStore();
const settings = useSettingsStore();
const activeModules = getActiveModules();
const logSlotEl = ref<HTMLElement | null>(null);
const speakerPulse = ref(false);
let speakerPulseTimer: number | undefined;

const typingEntryId = ref<number | null>(null);
const typingVisibleChars = ref(0);
const queuedEntryIds = ref<number[]>([]);
let typingTimer: number | undefined;

const isTyping = computed(() => typingEntryId.value !== null);

const INV_COLLAPSED_LIMIT = 6;
const invCollapsed = ref(false);
const displayedOwnedItems = computed(() => {
  const items = store.ownedItems;
  if (!invCollapsed.value || items.length <= INV_COLLAPSED_LIMIT) return items;
  return items.slice(0, INV_COLLAPSED_LIMIT);
});

function prefersReducedMotion(): boolean {
  return settings.effectiveReducedMotion;
}

function clearTypingTimer() {
  if (typingTimer !== undefined) {
    window.clearInterval(typingTimer);
    typingTimer = undefined;
  }
}

function scrollLogToBottom() {
  void nextTick().then(() => {
    if (logSlotEl.value) {
      logSlotEl.value.scrollTop = logSlotEl.value.scrollHeight;
    }
  });
}

function finishTyping() {
  clearTypingTimer();
  typingEntryId.value = null;
  typingVisibleChars.value = 0;
  queuedEntryIds.value = [];
  scrollLogToBottom();
}

function startEntryTyping(entryId: number) {
  clearTypingTimer();
  const entry = store.log.find((e) => e.id === entryId);
  if (!entry || entry.text.length === 0) {
    const nextId = queuedEntryIds.value[0];
    if (nextId !== undefined) {
      queuedEntryIds.value = queuedEntryIds.value.slice(1);
      startEntryTyping(nextId);
    } else {
      finishTyping();
    }
    return;
  }

  const intervalMs = settings.charIntervalMs;
  if (intervalMs <= 0) {
    finishTyping();
    return;
  }

  typingEntryId.value = entryId;
  typingVisibleChars.value = 1;
  typingTimer = window.setInterval(() => {
    const current = store.log.find((e) => e.id === typingEntryId.value);
    if (!current) {
      finishTyping();
      return;
    }
    if (typingVisibleChars.value < current.text.length) {
      typingVisibleChars.value++;
      return;
    }
    const nextId = queuedEntryIds.value[0];
    if (nextId !== undefined) {
      queuedEntryIds.value = queuedEntryIds.value.slice(1);
      startEntryTyping(nextId);
    } else {
      finishTyping();
    }
  }, intervalMs);
}

function isQueued(entryId: number): boolean {
  return queuedEntryIds.value.includes(entryId);
}

function getDisplayedText(entry: LogEntry): string {
  if (typingEntryId.value === null) return entry.text;
  if (entry.id === typingEntryId.value) return entry.text.slice(0, typingVisibleChars.value);
  if (isQueued(entry.id)) return '';
  return entry.text;
}

function onWindowKeyDown(e: KeyboardEvent) {
  if (e.code !== 'Space' && e.code !== 'Enter') return;
  if (
    store.activePuzzle ||
    store.activeInteraction ||
    store.acquireQueue.length > 0 ||
    store.inventoryOpen ||
    store.inspectedItemId ||
    store.filesOpen ||
    store.questLogOpen ||
    store.backlogOpen ||
    store.settingsOpen ||
    store.saveModalMode
  ) {
    return;
  }
  const tag = (document.activeElement as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;

  if (e.code === 'Space' && isTyping.value) {
    e.preventDefault();
    finishTyping();
    return;
  }

  if (store.pendingBeat && !isTyping.value) {
    e.preventDefault();
    store.advanceBeat();
  }
}

watch(
  [() => store.log.length, () => store.latestSpeaker.id, () => store.latestSpeaker.mood],
  ([logLen]) => {
    if (logLen <= 0) return;
    if (prefersReducedMotion()) return;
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

watch(
  () => store.log.length,
  (newLen, oldLen) => {
    const prevLen = oldLen ?? 0;
    if (
      newLen <= prevLen ||
      prefersReducedMotion() ||
      settings.charIntervalMs <= 0 ||
      store.screen !== 'playing' ||
      newLen - prevLen > 3
    ) {
      finishTyping();
      return;
    }
    clearTypingTimer();
    typingEntryId.value = null;
    queuedEntryIds.value = [];
    const newIds = store.log.slice(prevLen).map((e) => e.id);
    if (newIds.length > 0) {
      queuedEntryIds.value = newIds.slice(1);
      startEntryTyping(newIds[0]);
    }
  },
);

onMounted(() => {
  window.addEventListener('keydown', onWindowKeyDown);
});

onUnmounted(() => {
  window.removeEventListener('keydown', onWindowKeyDown);
  window.clearTimeout(speakerPulseTimer);
  clearTypingTimer();
});

watch(
  [() => store.log.length, () => store.activeChoices.length, () => typingEntryId.value, () => Boolean(store.pendingBeat)],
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
          <button
            type="button"
            class="btn-mini"
            data-testid="btn-open-settings"
            title="游戏偏好设置 (,)"
            @click="store.settingsOpen = true"
          >
            设置
          </button>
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
    <section
      ref="logSlotEl"
      class="hud-log-slot"
      data-testid="ruina-disco-log-slot"
      aria-label="对话与线索记录"
      @click="isTyping && finishTyping()"
    >
      <article
        v-for="entry in store.log"
        v-show="!isQueued(entry.id)"
        :key="entry.id"
        class="hud-log-entry"
        :class="{ 'is-system': entry.speakerId === 'system' }"
      >
        <div class="hud-log-meta">
          <span class="hud-log-speaker">{{ entry.speakerName }}</span>
          <span class="hud-log-loc">{{ entry.locationName }}</span>
        </div>
        <p class="hud-log-text">
          {{ getDisplayedText(entry) }}<span v-if="typingEntryId === entry.id" class="hud-typing-caret" aria-hidden="true">▌</span>
        </p>
      </article>

      <button
        v-if="isTyping"
        type="button"
        class="hud-typewriter-skip"
        data-testid="hud-typewriter-skip"
        @click.stop="finishTyping"
      >
        点击或按空格显示全文 ▸
      </button>

      <div v-if="store.pendingBeat && !isTyping" class="hud-beat-bar">
        <button
          type="button"
          class="hud-beat-btn"
          data-testid="narrative-beat-continue"
          @click.stop="store.advanceBeat()"
        >
          {{ store.pendingBeat.label }} ▸ <kbd>Space</kbd>
        </button>
      </div>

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

    <slot />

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

    <!-- Bottom Quick Inventory Strip -->
    <footer class="hud-inv-strip" data-testid="ruina-inv-strip">
      <div class="hud-inv-strip-head">
        <span>
          随身证物（{{ store.ownedItems.length }}）
          <span
            v-if="store.unreadItemIds.length > 0"
            class="hud-unread-count"
            data-testid="hud-unread-items-count"
          >
            {{ store.unreadItemIds.length }}
          </span>
        </span>
        <button
          v-if="store.ownedItems.length > INV_COLLAPSED_LIMIT"
          type="button"
          class="btn-mini"
          data-testid="ruina-inv-toggle"
          :aria-expanded="!invCollapsed"
          @click="invCollapsed = !invCollapsed"
        >
          {{ invCollapsed ? `展开全部 (${store.ownedItems.length})` : '收起证物' }}
        </button>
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
          v-for="item in displayedOwnedItems"
          :key="item.id"
          type="button"
          class="hud-inv-chip"
          :class="{
            active: store.inspectedItemId === item.id,
            'has-unread': store.unreadItemIds.includes(item.id),
          }"
          :data-testid="`ruina-inv-icon-${item.id}`"
          :title="`${item.name}：${item.description}`"
          @click="store.openInventoryModal(item.id)"
        >
          <img v-if="item.icon" :src="item.icon" :alt="item.name" class="hud-inv-chip-img" />
          <span class="hud-inv-chip-name">{{ item.name }}</span>
          <span
            v-if="store.unreadItemIds.includes(item.id)"
            class="hud-inv-unread-dot"
            aria-label="新获得"
          />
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
