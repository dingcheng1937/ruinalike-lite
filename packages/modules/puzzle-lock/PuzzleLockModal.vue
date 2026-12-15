<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { resolveAsset, useGameStore } from '@core/stores/game';
import { useSettingsStore } from '@core/stores/settings';

const SYMBOL_GLYPHS: Record<string, string> = {
  狮子: '🦁',
  枝叶: '🌿',
  飞鸟: '🦅',
  独角兽: '🦄',
  双鱼: '🐟',
  蝎子: '🦂',
  水瓶: '🏺',
  少女: '🗿',
  弓箭: '🏹',
  毒蛇: '🐍',
  皇冠: '👑',
  圣火: '🔥',
  火炬: '🔥',
  天平: '⚖️',
  竖琴: '🎵',
  太阳: '☀️',
};

const store = useGameStore();
const settings = useSettingsStore();
const req = computed(() => store.activePuzzle);
const values = ref<string[]>(['', '', '']);
const errorMsg = ref('');
const shaking = ref(false);
const codeText = ref('');
const keypadInput = ref('');

const safeBounds = computed<[number, number]>(() => {
  if (!req.value || req.value.mode !== 'safe') return [1, 15];
  const raw = req.value.options[0] ?? '1-15';
  const [a, b] = raw.split('-').map((n) => Number.parseInt(n, 10));
  return [Number.isFinite(a) ? a : 1, Number.isFinite(b) ? b : 15];
});

const safeDirs = computed<string[]>(() => {
  const dirOpt = req.value?.options[1];
  if (dirOpt) {
    return dirOpt.split(/[,/|-]/).map((s) => {
      const u = s.trim().toUpperCase();
      if (u === 'L' || u === '左' || u === '左转') return '左转';
      if (u === 'R' || u === '右' || u === '右转') return '右转';
      return s.trim() || '拨盘';
    });
  }
  return ['左转', '右转', '左转'];
});

const disabledKeypadKeys = computed<Set<string>>(() => {
  const set = new Set<string>();
  if (!req.value || req.value.mode !== 'keypad') return set;
  for (const opt of req.value.options) {
    if (opt.startsWith('disabled:')) {
      for (const k of opt.slice('disabled:'.length).split(/[,|]/)) {
        const t = k.trim();
        if (t) set.add(t);
      }
    }
  }
  return set;
});

watch(
  req,
  (next) => {
    errorMsg.value = '';
    shaking.value = false;
    keypadInput.value = '';
    if (!next) return;
    if (next.mode === 'symbols') {
      const first = next.options[0] ?? '狮子';
      const count = Math.max(1, next.answer.split('|').length);
      values.value = Array.from({ length: count }, () => first);
      codeText.value = '';
    } else if (next.mode === 'code') {
      const len = Math.max(1, next.answer.length);
      const init = Array.from({ length: len }, () => 'A');
      values.value = init;
      codeText.value = init.join('');
    } else if (next.mode === 'keypad') {
      values.value = [];
      codeText.value = '';
    } else {
      const [lo] = safeBounds.value;
      const count = Math.max(1, next.answer.split('|').length);
      values.value = Array.from({ length: count }, () => String(lo));
      codeText.value = '';
    }
  },
  { immediate: true },
);

function pressKeypadKey(key: string) {
  if (!req.value || disabledKeypadKeys.value.has(key)) return;
  errorMsg.value = '';
  const maxLen = Math.max(1, req.value.answer.trim().length);
  if (keypadInput.value.length < maxLen) {
    keypadInput.value += key;
  }
}

function clearKeypad() {
  errorMsg.value = '';
  keypadInput.value = '';
}

function backspaceKeypad() {
  errorMsg.value = '';
  keypadInput.value = keypadInput.value.slice(0, -1);
}

function stepDial(idx: number, delta: number) {
  if (!req.value) return;
  errorMsg.value = '';
  const cur = values.value[idx] ?? '';
  if (req.value.mode === 'symbols') {
    const opts = req.value.options.length ? req.value.options : Object.keys(SYMBOL_GLYPHS);
    const pos = Math.max(0, opts.indexOf(cur));
    const next = opts[(pos + delta + opts.length) % opts.length];
    values.value = values.value.map((v, i) => (i === idx ? next : v));
  } else if (req.value.mode === 'code') {
    const alphabet = (req.value.options.join('') || 'ABCDEFGHIJKLMNOPQRSTUVWXYZ').split('');
    const pos = Math.max(0, alphabet.indexOf(cur.toUpperCase()));
    const next = alphabet[(pos + delta + alphabet.length) % alphabet.length];
    values.value = values.value.map((v, i) => (i === idx ? next : v));
    codeText.value = values.value.join('');
  } else {
    const [lo, hi] = safeBounds.value;
    const span = Math.max(1, hi - lo + 1);
    const num = Number.parseInt(cur, 10);
    const curNum = Number.isFinite(num) ? num : lo;
    const next = lo + ((((curNum - lo + delta) % span) + span) % span);
    values.value = values.value.map((v, i) => (i === idx ? String(next) : v));
  }
}

function setSymbol(idx: number, sym: string) {
  errorMsg.value = '';
  values.value = values.value.map((v, i) => (i === idx ? sym : v));
}

function onCodeInput(e: Event) {
  if (!req.value) return;
  errorMsg.value = '';
  const targetLen = Math.max(1, req.value.answer.length);
  const cleaned = ((e.target as HTMLInputElement).value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, targetLen);
  codeText.value = cleaned;
  values.value = Array.from({ length: targetLen }, (_, idx) => cleaned[idx] ?? values.value[idx] ?? 'A');
}

function onSafeInput(idx: number, e: Event) {
  errorMsg.value = '';
  const [lo, hi] = safeBounds.value;
  const raw = Number.parseInt((e.target as HTMLInputElement).value || '', 10);
  const clamped = Number.isFinite(raw) ? Math.max(lo, Math.min(hi, raw)) : lo;
  values.value = values.value.map((v, i) => (i === idx ? String(clamped) : v));
}

function submit() {
  if (!req.value) return;
  const attempt =
    req.value.mode === 'code'
      ? (codeText.value || values.value.join('')).trim().toUpperCase()
      : req.value.mode === 'keypad'
        ? keypadInput.value.trim().toUpperCase()
        : values.value.join('|');
  const expected =
    req.value.mode === 'code' || req.value.mode === 'keypad'
      ? req.value.answer.trim().toUpperCase()
      : req.value.answer.trim();
  if (attempt === expected) {
    store.resolvePuzzle(true);
    return;
  }
  errorMsg.value =
    req.value.mode === 'keypad'
      ? '面板发出短促的蜂鸣——编号无效或按键缺失。'
      : '机关纹丝不动——组合似乎不对。';
  shaking.value = false;
  if (!settings.effectiveReducedMotion) {
    window.requestAnimationFrame(() => {
      shaking.value = true;
    });
  }
}

function cancel() {
  store.resolvePuzzle(false);
}

function onKeyDown(e: KeyboardEvent) {
  if (!req.value) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    cancel();
  } else if (e.key === 'Enter' && (e.target as HTMLElement | null)?.tagName !== 'BUTTON') {
    e.preventDefault();
    submit();
  }
}

onMounted(() => window.addEventListener('keydown', onKeyDown));
onUnmounted(() => window.removeEventListener('keydown', onKeyDown));
</script>

<template>
  <div v-if="req" class="modal-backdrop" data-testid="puzzle-lock-backdrop" @click.self="cancel">
    <section
      class="puzzle-lock-modal"
      :class="{ shaking }"
      data-testid="puzzle-lock-modal"
      role="dialog"
      aria-modal="true"
      :aria-label="req.title"
    >
      <header class="modal-head">
        <div>
          <span class="modal-eyebrow">MECHANICAL LOCK</span>
          <h3 class="modal-title">{{ req.title }}</h3>
        </div>
        <button type="button" class="btn-mini" data-testid="puzzle-cancel-top" @click="cancel">离开机关</button>
      </header>

      <figure
        v-if="req.image"
        class="puzzle-closeup-frame"
        data-testid="puzzle-closeup-frame"
      >
        <img
          :src="resolveAsset(req.image)"
          :alt="req.imageHint || req.title"
          class="puzzle-closeup-img"
          data-testid="puzzle-closeup-img"
        />
        <figcaption
          v-if="req.imageHint"
          class="puzzle-closeup-caption"
          data-testid="puzzle-closeup-caption"
        >
          {{ req.imageHint }}
        </figcaption>
      </figure>

      <p v-if="req.hint" class="puzzle-lock-hint">{{ req.hint }}</p>

      <div v-if="req.mode === 'keypad'" class="puzzle-keypad-wrap" data-testid="puzzle-keypad-panel">
        <div class="puzzle-keypad-display" data-testid="puzzle-keypad-display">
          {{ keypadInput || '_'.repeat(Math.max(1, req.answer.length)) }}
        </div>
        <div class="puzzle-keypad-grid">
          <button
            v-for="k in ['1', '2', '3', '4', '5', '6', '7', '8', '9']"
            :key="k"
            type="button"
            class="puzzle-keypad-btn"
            :class="{ damaged: disabledKeypadKeys.has(k) }"
            :disabled="disabledKeypadKeys.has(k)"
            :data-testid="`puzzle-key-${k}`"
            @click="pressKeypadKey(k)"
          >
            <span>{{ k }}</span>
            <small v-if="disabledKeypadKeys.has(k)">缺失</small>
          </button>
          <button
            type="button"
            class="puzzle-keypad-btn fn"
            data-testid="puzzle-key-clear"
            @click="clearKeypad"
          >
            清除
          </button>
          <button
            type="button"
            class="puzzle-keypad-btn"
            :class="{ damaged: disabledKeypadKeys.has('0') }"
            :disabled="disabledKeypadKeys.has('0')"
            data-testid="puzzle-key-0"
            @click="pressKeypadKey('0')"
          >
            <span>0</span>
            <small v-if="disabledKeypadKeys.has('0')">缺失</small>
          </button>
          <button
            type="button"
            class="puzzle-keypad-btn fn"
            data-testid="puzzle-key-back"
            @click="backspaceKeypad"
          >
            退格
          </button>
        </div>
      </div>

      <div v-else class="puzzle-dials" :class="`mode-${req.mode}`">
        <div
          v-for="(val, idx) in values"
          :key="idx"
          class="puzzle-dial"
          :data-testid="`puzzle-dial-${idx}`"
        >
          <span class="puzzle-dial-label">
            {{ req.mode === 'safe' ? `${safeDirs[idx] ?? '拨盘'} ${idx + 1}` : `第 ${idx + 1} 轮` }}
          </span>
          <button
            type="button"
            class="puzzle-dial-step"
            :data-testid="`puzzle-dial-prev-${idx}`"
            @click="stepDial(idx, -1)"
          >
            ▲
          </button>
          <div class="puzzle-dial-face">
            <template v-if="req.mode === 'symbols'">
              <span class="puzzle-symbol-glyph">{{ SYMBOL_GLYPHS[val] ?? '◆' }}</span>
              <span class="puzzle-symbol-text">{{ val }}</span>
            </template>
            <template v-else-if="req.mode === 'safe'">
              <input
                type="number"
                class="puzzle-safe-num"
                :min="safeBounds[0]"
                :max="safeBounds[1]"
                :value="val"
                :data-testid="`puzzle-safe-${idx}`"
                @input="onSafeInput(idx, $event)"
              />
            </template>
            <template v-else>
              <span class="puzzle-code-char">{{ val }}</span>
            </template>
          </div>
          <button
            type="button"
            class="puzzle-dial-step"
            :data-testid="`puzzle-dial-next-${idx}`"
            @click="stepDial(idx, 1)"
          >
            ▼
          </button>
          <select
            v-if="req.mode === 'symbols'"
            class="puzzle-symbol-select"
            :value="val"
            :aria-label="`选择第 ${idx + 1} 枚符号`"
            :data-testid="`puzzle-select-${idx}`"
            @change="setSymbol(idx, ($event.target as HTMLSelectElement).value)"
          >
            <option v-for="opt in req.options" :key="opt" :value="opt">{{ SYMBOL_GLYPHS[opt] ?? '' }} {{ opt }}</option>
          </select>
        </div>
      </div>

      <div v-if="req.mode === 'code'" class="puzzle-code-row">
        <label class="puzzle-code-label" for="puzzle-code-direct">直接输入字母密码：</label>
        <input
          id="puzzle-code-direct"
          type="text"
          class="puzzle-code-input"
          :value="codeText"
          :maxlength="req.answer.length"
          placeholder="如 NED"
          data-testid="puzzle-code-input"
          @input="onCodeInput"
        />
      </div>

      <p v-if="errorMsg" class="puzzle-lock-error" data-testid="puzzle-error" role="alert">{{ errorMsg }}</p>

      <footer class="modal-actions">
        <button type="button" class="btn-secondary" data-testid="puzzle-cancel" @click="cancel">收手离开</button>
        <button type="button" class="btn-primary" data-testid="puzzle-submit" @click="submit">确认对齐</button>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.puzzle-lock-modal {
  width: min(540px, 94vw);
  max-height: 90vh;
  overflow-y: auto;
  padding: 20px 22px;
  border-radius: 12px;
  background: var(--bg-panel);
  border: 1px solid var(--border-strong);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.8);
}

.puzzle-lock-modal.shaking {
  animation: modalShake 280ms ease;
}

@keyframes modalShake {
  0%, 100% { transform: translateX(0); }
  25% { transform: translateX(-7px); }
  75% { transform: translateX(7px); }
}

.puzzle-lock-hint {
  margin: 0 0 14px;
  font-size: 13px;
  color: var(--text-muted);
}

.puzzle-closeup-frame {
  position: relative;
  margin: 0 0 14px;
  border-radius: 9px;
  overflow: hidden;
  border: 1px solid var(--border-subtle);
  background: #05080f;
}

.puzzle-closeup-frame::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(to top, rgba(4, 7, 13, 0.85) 0%, rgba(4, 7, 13, 0.12) 48%, transparent 100%);
}

.puzzle-closeup-img {
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  max-height: min(200px, 28vh);
  object-fit: cover;
}

.puzzle-closeup-caption {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 1;
  padding: 6px 10px;
  font-size: 11.5px;
  color: var(--text-main);
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.85);
}

@media (prefers-reduced-motion: no-preference) {
  .puzzle-closeup-img {
    animation: puzzleCloseupIn 320ms ease-out;
  }
}

@keyframes puzzleCloseupIn {
  from {
    opacity: 0.75;
    transform: scale(1.04);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

.puzzle-dials {
  display: flex;
  justify-content: center;
  gap: 12px;
  flex-wrap: wrap;
}

.puzzle-dial {
  min-width: 112px;
  padding: 10px;
  border-radius: 8px;
  background: var(--bg-card);
  border: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.puzzle-dial-label {
  font-size: 11px;
  color: var(--text-muted);
}

.puzzle-dial-step {
  width: 100%;
  padding: 3px;
  border-radius: 4px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-elevated);
}

.puzzle-dial-face {
  min-height: 44px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.puzzle-code-char {
  font-size: 24px;
  font-weight: 700;
  color: var(--accent-amber);
}

.puzzle-symbol-glyph {
  font-size: 22px;
}

.puzzle-symbol-text {
  font-size: 12px;
}

.puzzle-symbol-select,
.puzzle-code-input,
.puzzle-safe-num {
  width: 100%;
  padding: 5px 8px;
  border-radius: 5px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-deep);
  color: var(--text-main);
}

.puzzle-code-row {
  margin-top: 14px;
  display: flex;
  align-items: center;
  gap: 10px;
}

.puzzle-code-label {
  font-size: 13px;
  color: var(--text-muted);
  white-space: nowrap;
}

.puzzle-lock-error {
  margin: 12px 0 0;
  font-size: 13px;
  color: var(--accent-danger);
}

.puzzle-keypad-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.puzzle-keypad-display {
  width: 240px;
  padding: 10px 14px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  background: #050a0d;
  color: var(--accent-emerald);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 24px;
  font-weight: 700;
  letter-spacing: 0.3em;
  text-align: center;
}

.puzzle-keypad-grid {
  width: 240px;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.puzzle-keypad-btn {
  height: 46px;
  border-radius: 7px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-card);
  font-size: 16px;
  font-weight: 700;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.puzzle-keypad-btn:hover:not(:disabled) {
  border-color: var(--accent-amber);
  background: var(--bg-elevated);
}

.puzzle-keypad-btn.fn {
  font-size: 12px;
  color: var(--text-muted);
}

.puzzle-keypad-btn.damaged {
  border-style: dashed;
  border-color: rgba(240, 110, 110, 0.45);
  color: var(--accent-danger);
  opacity: 0.45;
}

.puzzle-keypad-btn small {
  font-size: 9px;
}
</style>
