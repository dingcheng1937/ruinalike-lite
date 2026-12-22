<script setup lang="ts">
import { computed, ref } from 'vue';
import SpectrumRunView, {
  type SavedRunRecord,
} from '../../packages/modules/depth-combat/components/fps/SpectrumRunView.vue';
import {
  CORRIDOR_STYLE_LABELS,
  loadSavedCorridorStyle,
  saveCorridorStyle,
  type CorridorStylePresetId,
  type Ps1ResolutionTier,
} from '../../packages/modules/depth-combat/components/hud/corridor-postfx';
import {
  FPS_RUN_PRESETS,
  type FpsRunPresetId,
} from '../../packages/modules/depth-combat/engine/fps-run-catalog';
import { BENCHMARK_SEEDS } from '../../packages/modules/depth-combat/engine/fps-run';
import { SPECTRUM_ROUTE_ART } from '../../packages/modules/depth-combat/components/hud/combat-art/spectrum';

const RECORD_KEY = 'ruinalike_fps_run_record_v1';
const GRADE_RANK: Record<SavedRunRecord['bestGrade'], number> = { C: 1, B: 2, A: 3, S: 4 };

function loadLocalRecord(): SavedRunRecord {
  try {
    const raw = localStorage.getItem(RECORD_KEY);
    if (!raw) return { bestGrade: 'C', wins: 0, runs: 0 };
    const parsed = JSON.parse(raw) as Partial<SavedRunRecord>;
    return {
      bestGrade: parsed.bestGrade && parsed.bestGrade in GRADE_RANK ? parsed.bestGrade : 'C',
      wins: Number(parsed.wins) || 0,
      runs: Number(parsed.runs) || 0,
    };
  } catch {
    return { bestGrade: 'C', wins: 0, runs: 0 };
  }
}

const savedStyle = loadSavedCorridorStyle();
const mode = ref<'title' | 'run'>('title');
const runInstanceKey = ref(0);
const selectedPreset = ref<FpsRunPresetId>('precision_exec');
const selectedSeed = ref<number>(BENCHMARK_SEEDS[0]);
const renderStyle = ref<CorridorStylePresetId>(savedStyle.preset);
const ps1Tier = ref<Ps1ResolutionTier>(savedStyle.ps1Tier);
const settingsOpen = ref(false);
const localRecord = ref<SavedRunRecord>(loadLocalRecord());

const STYLE_OPTIONS: readonly CorridorStylePresetId[] = ['ps1_retro', 'comic_ink', 'realistic'];

const styleBadgeText = computed(() => {
  if (renderStyle.value === 'ps1_retro') {
    return `${CORRIDOR_STYLE_LABELS.ps1_retro} · ${ps1Tier.value}`;
  }
  return CORRIDOR_STYLE_LABELS[renderStyle.value];
});

function setStyle(preset: CorridorStylePresetId): void {
  renderStyle.value = preset;
  saveCorridorStyle(preset, ps1Tier.value);
}

function setTier(tier: Ps1ResolutionTier): void {
  ps1Tier.value = tier;
  saveCorridorStyle(renderStyle.value, tier);
}

function onChildStyleChange(payload: { preset: CorridorStylePresetId; ps1Tier: Ps1ResolutionTier }): void {
  renderStyle.value = payload.preset;
  ps1Tier.value = payload.ps1Tier;
}

function onRecordUpdated(next: SavedRunRecord): void {
  localRecord.value = next;
}

function pickRandomSeed(): void {
  selectedSeed.value = Math.floor(1 + Math.random() * 9999);
}

function startRun(): void {
  settingsOpen.value = false;
  runInstanceKey.value++;
  mode.value = 'run';
}

function exitToTitle(): void {
  localRecord.value = loadLocalRecord();
  mode.value = 'title';
}
</script>

<template>
  <div class="sb-root" :class="`style-${renderStyle}`">
    <section v-if="mode === 'title'" class="sb-title" data-testid="spectrum-title">
      <div class="sb-bg" :style="{ backgroundImage: `url(${SPECTRUM_ROUTE_ART.armory})` }" />
      <div class="sb-scanlines" />
      <div class="sb-vignette" />

      <div class="sb-shell">
        <header class="sb-topbar">
          <div class="sb-brand-tag">
            <span class="sb-dot" />
            <span>RUINALIKE LITE · 独立战术肉鸽</span>
          </div>
          <div class="sb-top-badges">
            <span class="sb-badge is-style" data-testid="spectrum-style-badge">
              画面：{{ styleBadgeText }}
            </span>
            <span class="sb-badge is-visual">纯视觉 · 零音频</span>
          </div>
        </header>

        <main class="sb-hero">
          <div class="sb-hero-left">
            <p class="sb-kicker">SECTOR LOCKDOWN · 7×4 CASE × REAL-TIME 2.5D FPS</p>
            <h1 class="sb-heading">SPECTRUM BREACH</h1>
            <h2 class="sb-subheading">封锁异域 · 全谱系战术 2D FPS 构筑肉鸽</h2>
            <p class="sb-lead">
              战前在 7×4 海绵手提箱中排布现代枪械、科幻重火、元素法器与方向星标；战中在湿冷暗廊里真实瞄准、开镜收束、打腿处决、凌空断斧并引爆环境机关。
            </p>

            <div class="sb-section">
              <div class="sb-section-head">
                <span>选择初始流派</span>
              </div>
              <div class="sb-preset-grid">
                <button
                  v-for="preset in FPS_RUN_PRESETS"
                  :key="preset.id"
                  type="button"
                  class="sb-preset-card"
                  :class="{ 'is-active': selectedPreset === preset.id }"
                  :data-testid="`title-preset-${preset.id}`"
                  @click="selectedPreset = preset.id"
                >
                  <div class="sb-preset-top">
                    <strong>{{ preset.name }}</strong>
                    <span>{{ preset.tag }}</span>
                  </div>
                  <p>{{ preset.desc }}</p>
                </button>
              </div>
            </div>

            <div class="sb-seed-row">
              <span class="sb-seed-label">行动种子</span>
              <button
                v-for="s in BENCHMARK_SEEDS"
                :key="s"
                type="button"
                class="sb-chip"
                :class="{ 'is-active': selectedSeed === s }"
                @click="selectedSeed = s"
              >
                #{{ s }}
              </button>
              <button type="button" class="sb-chip" @click="pickRandomSeed">随机 (#{{ selectedSeed }})</button>
            </div>

            <div class="sb-actions">
              <button
                type="button"
                class="sb-btn-primary"
                data-testid="spectrum-start-run"
                @click="startRun"
              >
                开始行动
              </button>
              <button
                type="button"
                class="sb-btn-secondary"
                data-testid="spectrum-open-settings"
                @click="settingsOpen = true"
              >
                显示与键位设置
              </button>
            </div>
          </div>

          <aside class="sb-hero-right">
            <div class="sb-panel">
              <h3>本地战绩档案</h3>
              <div class="sb-record-grid">
                <div>
                  <span>最高评级</span>
                  <strong class="sb-grade">{{ localRecord.bestGrade }}</strong>
                </div>
                <div>
                  <span>突破胜场</span>
                  <strong>{{ localRecord.wins }}</strong>
                </div>
                <div>
                  <span>累计行动</span>
                  <strong>{{ localRecord.runs }}</strong>
                </div>
              </div>
            </div>

            <div class="sb-panel">
              <h3>三档后期画风快切</h3>
              <p class="sb-panel-desc">默认锁定 PS1 复古（360p），2.5D 暗廊、敌怪立牌与手持前景同帧统一着色。</p>
              <div class="sb-style-row">
                <button
                  v-for="st in STYLE_OPTIONS"
                  :key="st"
                  type="button"
                  class="sb-style-btn"
                  :class="{ 'is-active': renderStyle === st }"
                  :data-testid="`title-style-${st}`"
                  @click="setStyle(st)"
                >
                  {{ CORRIDOR_STYLE_LABELS[st] }}
                </button>
              </div>
              <div v-if="renderStyle === 'ps1_retro'" class="sb-tier-row">
                <span>PS1 内部分辨率：</span>
                <button
                  type="button"
                  class="sb-chip"
                  :class="{ 'is-active': ps1Tier === '360p' }"
                  data-testid="title-tier-360p"
                  @click="setTier('360p')"
                >
                  640×360 (默认)
                </button>
                <button
                  type="button"
                  class="sb-chip"
                  :class="{ 'is-active': ps1Tier === '270p' }"
                  data-testid="title-tier-270p"
                  @click="setTier('270p')"
                >
                  480×270 (硬核)
                </button>
              </div>
            </div>

            <div class="sb-panel">
              <h3>核心战斗要点</h3>
              <ul class="sb-tips">
                <li><strong>像素脱靶：</strong>射击空白走廊与透明边会真实耗弹</li>
                <li><strong>跨系联动：</strong>冰冻接重击/处决碎冰；挂火接雷电/轨炮过载</li>
                <li><strong>纯视觉警告：</strong>飞斧黄窗亮起时左键断斧或空格弹反</li>
              </ul>
            </div>
          </aside>
        </main>
      </div>

      <div v-if="settingsOpen" class="sb-modal-backdrop" data-testid="spectrum-settings-modal" @click.self="settingsOpen = false">
        <div class="sb-modal">
          <div class="sb-modal-head">
            <h3>显示与键位设置（纯视觉）</h3>
            <button type="button" class="sb-close-btn" @click="settingsOpen = false">关闭</button>
          </div>

          <div class="sb-modal-block">
            <h4>2.5D 统一后期画风</h4>
            <div class="sb-style-row">
              <button
                v-for="st in STYLE_OPTIONS"
                :key="st"
                type="button"
                class="sb-style-btn"
                :class="{ 'is-active': renderStyle === st }"
                :data-testid="`settings-style-${st}`"
                @click="setStyle(st)"
              >
                {{ CORRIDOR_STYLE_LABELS[st] }}
              </button>
            </div>
            <div v-if="renderStyle === 'ps1_retro'" class="sb-tier-row">
              <span>PS1 内部分辨率：</span>
              <button
                type="button"
                class="sb-chip"
                :class="{ 'is-active': ps1Tier === '360p' }"
                data-testid="settings-tier-360p"
                @click="setTier('360p')"
              >
                640×360
              </button>
              <button
                type="button"
                class="sb-chip"
                :class="{ 'is-active': ps1Tier === '270p' }"
                data-testid="settings-tier-270p"
                @click="setTier('270p')"
              >
                480×270
              </button>
            </div>
          </div>

          <div class="sb-modal-block">
            <h4>键鼠操作速查</h4>
            <ul class="sb-keymap">
              <li><kbd>鼠标左键</kbd><span>开火 / 凌空击落飞斧 / 引爆机关</span></li>
              <li><kbd>右键 / Shift</kbd><span>越肩切第一人称瞄准（右键兼容副手）</span></li>
              <li><kbd>A / D</kbd><span>三轨换位，位移期间打断收束</span></li>
              <li><kbd>E</kbd><span>站立 / 蹲伏，躲避高位攻击</span></li>
              <li><kbd>1 – 8</kbd><span>切换武器、闪光弹与草药槽位</span></li>
              <li><kbd>R</kbd><span>整备旋转物品 / 战斗换弹散热</span></li>
              <li><kbd>SPACE</kbd><span>格挡与黄窗完美弹反</span></li>
              <li><kbd>F</kbd><span>跪倒敌人近身处决（冰冻目标碎冰）</span></li>
              <li><kbd>右键 + Shift</kbd><span>瞄准时屏息稳枪</span></li>
              <li><kbd>TAB / ESC</kbd><span>战术暂停并查看星标连线</span></li>
            </ul>
          </div>
        </div>
      </div>
    </section>

    <SpectrumRunView
      v-else
      :key="runInstanceKey"
      :standalone="true"
      :initial-preset="selectedPreset"
      :initial-seed="selectedSeed"
      :render-style="renderStyle"
      :ps1-tier="ps1Tier"
      @exit-title="exitToTitle"
      @style-change="onChildStyleChange"
      @record-updated="onRecordUpdated"
    />
  </div>
</template>

<style scoped>
.sb-root {
  width: 100%;
  height: 100%;
  background: #040609;
  color: #e2e8f0;
  overflow: hidden;
}

.sb-title {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: auto;
  display: flex;
}

.sb-bg {
  position: fixed;
  inset: 0;
  background-size: cover;
  background-position: center;
  opacity: 0.28;
  filter: contrast(1.22) saturate(0.75) brightness(0.65);
  pointer-events: none;
}

.sb-root.style-ps1_retro .sb-bg {
  filter: contrast(1.3) saturate(0.7) brightness(0.58);
}

.sb-scanlines {
  position: fixed;
  inset: 0;
  pointer-events: none;
  background: repeating-linear-gradient(
    to bottom,
    rgba(255, 255, 255, 0) 0,
    rgba(255, 255, 255, 0) 2px,
    rgba(0, 0, 0, 0.16) 3px
  );
}

.sb-vignette {
  position: fixed;
  inset: 0;
  pointer-events: none;
  background: radial-gradient(circle at 38% 35%, rgba(8, 12, 20, 0.32), rgba(2, 4, 8, 0.94) 76%);
}

.sb-shell {
  position: relative;
  z-index: 2;
  width: min(1180px, 100%);
  margin: auto;
  padding: 20px 24px 28px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.sb-topbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.sb-brand-tag {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 11.5px;
  letter-spacing: 0.12em;
  color: #fde68a;
}

.sb-dot {
  width: 8px;
  height: 8px;
  border-radius: 2px;
  background: #f59e0b;
  box-shadow: 0 0 10px rgba(245, 158, 11, 0.7);
}

.sb-top-badges {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.sb-badge {
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 11px;
  padding: 3px 9px;
  border-radius: 4px;
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: rgba(9, 13, 22, 0.82);
  color: #cbd5e1;
}

.sb-badge.is-style {
  border-color: rgba(251, 191, 36, 0.55);
  color: #fde68a;
}

.sb-badge.is-visual {
  border-color: rgba(56, 189, 248, 0.4);
  color: #7dd3fc;
}

.sb-hero {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(260px, 340px);
  gap: 20px;
  align-items: start;
}

.sb-hero-left {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.sb-kicker {
  margin: 0;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 11px;
  letter-spacing: 0.16em;
  color: #f59e0b;
}

.sb-heading {
  margin: 0;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: clamp(34px, 4.5vw, 52px);
  line-height: 1.02;
  letter-spacing: 0.08em;
  color: #f8fafc;
  text-shadow: 0 3px 0 #78350f, 0 12px 30px rgba(0, 0, 0, 0.75);
}

.sb-subheading {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: #fde68a;
}

.sb-lead {
  margin: 0;
  max-width: 660px;
  font-size: 13px;
  line-height: 1.6;
  color: #cbd5e1;
}

.sb-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sb-section-head {
  font-size: 12px;
  font-weight: 600;
  color: #94a3b8;
  letter-spacing: 0.06em;
}

.sb-preset-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.sb-preset-card {
  text-align: left;
  background: rgba(10, 15, 26, 0.86);
  border: 1px solid rgba(148, 163, 184, 0.25);
  border-radius: 6px;
  padding: 10px 11px;
  color: #e2e8f0;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sb-preset-card:hover {
  border-color: rgba(251, 191, 36, 0.6);
}

.sb-preset-card.is-active {
  border-color: #fbbf24;
  background: rgba(251, 191, 36, 0.12);
  box-shadow: inset 0 0 0 1px rgba(251, 191, 36, 0.3);
}

.sb-preset-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.sb-preset-top strong {
  font-size: 12.5px;
  color: #f8fafc;
}

.sb-preset-top span {
  font-size: 10px;
  color: #7dd3fc;
  padding: 1px 5px;
  border-radius: 3px;
  background: rgba(56, 189, 248, 0.14);
}

.sb-preset-card p {
  margin: 0;
  font-size: 11px;
  line-height: 1.45;
  color: #94a3b8;
}

.sb-seed-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.sb-seed-label {
  font-size: 12px;
  color: #94a3b8;
  margin-right: 4px;
}

.sb-chip {
  background: rgba(10, 15, 26, 0.85);
  border: 1px solid rgba(148, 163, 184, 0.28);
  color: #cbd5e1;
  border-radius: 4px;
  padding: 4px 8px;
  font-size: 11px;
  cursor: pointer;
}

.sb-chip.is-active {
  border-color: #fbbf24;
  color: #fde68a;
  background: rgba(251, 191, 36, 0.15);
}

.sb-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 4px;
}

.sb-btn-primary {
  background: linear-gradient(180deg, #d97706 0%, #92400e 100%);
  border: 1px solid #fbbf24;
  color: #fff;
  font-weight: 700;
  font-size: 15px;
  letter-spacing: 0.08em;
  border-radius: 6px;
  padding: 11px 28px;
  cursor: pointer;
  box-shadow: 0 6px 18px rgba(180, 83, 9, 0.35);
}

.sb-btn-primary:hover {
  filter: brightness(1.08);
}

.sb-btn-secondary {
  background: rgba(15, 23, 42, 0.86);
  border: 1px solid rgba(148, 163, 184, 0.35);
  color: #e2e8f0;
  font-size: 13px;
  border-radius: 6px;
  padding: 11px 18px;
  cursor: pointer;
}

.sb-btn-secondary:hover {
  border-color: #fbbf24;
  color: #fde68a;
}

.sb-hero-right {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.sb-panel {
  background: rgba(10, 15, 26, 0.86);
  border: 1px solid rgba(148, 163, 184, 0.22);
  border-radius: 8px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sb-panel h3 {
  margin: 0;
  font-size: 13px;
  color: #fde68a;
}

.sb-panel-desc {
  margin: 0;
  font-size: 11px;
  line-height: 1.45;
  color: #94a3b8;
}

.sb-record-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  text-align: center;
}

.sb-record-grid div {
  background: rgba(2, 6, 23, 0.65);
  border: 1px solid rgba(148, 163, 184, 0.16);
  border-radius: 5px;
  padding: 7px 4px;
}

.sb-record-grid span {
  display: block;
  font-size: 10px;
  color: #94a3b8;
}

.sb-record-grid strong {
  display: block;
  margin-top: 2px;
  font-size: 18px;
  color: #f8fafc;
}

.sb-record-grid .sb-grade {
  color: #fbbf24;
}

.sb-style-row {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.sb-style-btn {
  flex: 1;
  min-width: 78px;
  background: rgba(15, 23, 42, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.28);
  color: #cbd5e1;
  border-radius: 5px;
  padding: 6px 8px;
  font-size: 11.5px;
  cursor: pointer;
}

.sb-style-btn.is-active {
  border-color: #fbbf24;
  color: #fde68a;
  background: rgba(251, 191, 36, 0.16);
}

.sb-tier-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11px;
  color: #7dd3fc;
}

.sb-tips {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 11.5px;
  line-height: 1.45;
  color: #cbd5e1;
}

.sb-tips strong {
  color: #fbbf24;
}

.sb-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
  background: rgba(2, 6, 23, 0.78);
  display: grid;
  place-items: center;
  padding: 16px;
}

.sb-modal {
  width: min(520px, 100%);
  background: #0b1120;
  border: 1px solid rgba(251, 191, 36, 0.5);
  border-radius: 10px;
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.sb-modal-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}

.sb-modal-head h3 {
  margin: 0;
  font-size: 15px;
  color: #fde68a;
}

.sb-close-btn {
  background: rgba(30, 41, 59, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.35);
  color: #e2e8f0;
  border-radius: 5px;
  padding: 4px 10px;
  font-size: 12px;
  cursor: pointer;
}

.sb-modal-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sb-modal-block h4 {
  margin: 0;
  font-size: 12.5px;
  color: #7dd3fc;
}

.sb-keymap {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 10px;
  font-size: 11.5px;
}

.sb-keymap li {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #cbd5e1;
}

.sb-keymap kbd {
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 3px;
  background: rgba(15, 23, 42, 0.95);
  border: 1px solid rgba(251, 191, 36, 0.4);
  color: #fde68a;
  white-space: nowrap;
}

@media (max-width: 960px) {
  .sb-hero {
    grid-template-columns: 1fr;
  }
  .sb-preset-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 560px) {
  .sb-keymap {
    grid-template-columns: 1fr;
  }
}
</style>
