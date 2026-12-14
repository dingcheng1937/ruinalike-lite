<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useGameStore } from '@core/stores/game';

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
};

const store = useGameStore();
const req = computed(() => store.activePuzzle);
const values = ref<string[]>(['', '', '']);
const errorMsg = ref('');
const shaking = ref(false);
const codeText = ref('');

const safeBounds = computed<[number, number]>(() => {
  if (!req.value || req.value.mode !== 'safe') return [1, 15];
  const raw = req.value.options[0] ?? '1-15';
  const [a, b] = raw.split('-').map((n) => Number.parseInt(n, 10));
  return [Number.isFinite(a) ? a : 1, Number.isFinite(b) ? b : 15];
});

const safeDirs = ['左转', '右转', '左转'];

watch(
  req,
  (next) => {
    errorMsg.value = '';
    shaking.value = false;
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
    } else {
      const [lo] = safeBounds.value;
      const count = Math.max(1, next.answer.split('|').length);
      values.value = Array.from({ length: count }, () => String(lo));
      codeText.value = '';
    }
  },
  { immediate: true },
);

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
      : values.value.join('|');
  const expected = req.value.mode === 'code' ? req.value.answer.trim().toUpperCase() : req.value.answer.trim();
  if (attempt === expected) {
    store.resolvePuzzle(true);
    return;
  }
  errorMsg.value = '机关纹丝不动——组合似乎不对。';
  shaking.value = false;
  window.requestAnimationFrame(() => {
    shaking.value = true;
  });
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

      <p v-if="req.hint" class="puzzle-lock-hint">{{ req.hint }}</p>

      <div class="puzzle-dials" :class="`mode-${req.mode}`">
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
</style>
