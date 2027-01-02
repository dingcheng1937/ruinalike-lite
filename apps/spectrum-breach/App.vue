<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue';
import { extractionHud } from './sector04/split-hud';
import beltIcons from './sector04/art/icons.webp?url';
import SpectrumRunView from '../../packages/modules/depth-combat/components/fps/SpectrumRunView.vue';
import {
  prologueEntry,
  type PrologueMode,
} from '../../packages/modules/depth-combat/components/fps/prologue-save';
import {
  buyMetaUpgrade,
  defaultMetaProfile,
  loadMetaProfile,
  loadRecord,
  loadSpectrumStyle,
  META_UPGRADE_DEFS,
  sellStashItem,
  STASH_CAPACITY,
  STYLE_OPTIONS,
  type MetaUpgradeKey,
  type SavedRunRecord,
  type SpectrumMetaProfile,
} from '../../packages/modules/depth-combat/components/fps/spectrum-profile';
import {
  CORRIDOR_STYLE_LABELS,
  saveCorridorStyle,
  type CorridorStylePresetId,
  type Ps1ResolutionTier,
} from '../../packages/modules/depth-combat/components/hud/corridor-postfx';
import {
  FPS_RUN_PRESETS,
  type FpsRunPresetId,
} from '../../packages/modules/depth-combat/engine/fps-run-catalog';
import {
  AGENT_CONTRACT_DEFS,
  BENCHMARK_SEEDS,
  getAgentContractDef,
  getLockdownDef,
  LOCKDOWN_LEVEL_DEFS,
  type AgentContractId,
  type LockdownLevel,
} from '../../packages/modules/depth-combat/engine/fps-run';
import { SPECTRUM_ROUTE_ART } from '../../packages/modules/depth-combat/components/hud/combat-art/spectrum';
import type {
  EconomyDemoStage,
  PackDemoScenario,
} from '../../packages/modules/depth-combat/engine/demo-presets';
import type { DemoLaunchTarget } from './DemoHub.vue';

const savedStyle = loadSpectrumStyle();
const InkDrill = defineAsyncComponent(() => import('./ink/InkDrill.vue'));
const SectorDrill = defineAsyncComponent(() => import('./sector04/SectorDrill.vue'));
const MovementDrill = defineAsyncComponent(() => import('./MovementDrill.vue'));
const DemoHub = defineAsyncComponent(() => import('./DemoHub.vue'));
const DemoPackSandbox = defineAsyncComponent(() => import('./DemoPackSandbox.vue'));
const urlParams = new URLSearchParams(location.search);
// F4 writes a shareable URL during practice. Keep the title's choice for the return trip.
let visorBeforePractice = urlParams.get('visor');
const fieldHud = extractionHud(beltIcons);
const urlSeed = Number(urlParams.get('seed'));
const demoParam = urlParams.get('demo');
const demosHubParam = urlParams.has('demos');
const ink = ref(urlParams.get('drill') === 'ink');
const sector = ref(urlParams.get('drill') === 'sector04');
const movement = ref(urlParams.get('drill') === 'movement');
const drill = ref(urlParams.has('drill'));
const demoPack = ref<PackDemoScenario | null>(
  demoParam === 'pack'
    ? ((urlParams.get('scenario') as PackDemoScenario | null) ?? 'overflow')
    : null,
);
const demoEconomy = ref<EconomyDemoStage | null>(
  demoParam === 'economy'
    ? ((urlParams.get('stage') as EconomyDemoStage | null) ?? 'shop')
    : null,
);
const fromDemoHub = ref(urlParams.get('from') === 'demos');
const classicMode = ref(urlParams.has('classic'));
const mode = ref<'title' | 'demos' | 'run'>(
  demosHubParam
    ? 'demos'
    : drill.value || urlParams.has('kit') || demoPack.value || demoEconomy.value
      ? 'run'
      : 'title',
);
const prologue = ref<PrologueMode | undefined>(mode.value === 'title' ? prologueEntry() : undefined);
const runInstanceKey = ref(0);
const selectedPreset = ref<FpsRunPresetId>('precision_exec');
const selectedSeed = ref<number>(Number.isInteger(urlSeed) && urlSeed > 0 ? urlSeed : BENCHMARK_SEEDS[0]);
const selectedLockdown = ref<LockdownLevel>(0);
const selectedContract = ref<AgentContractId>('standard');
const renderStyle = ref<CorridorStylePresetId>(savedStyle.preset);
const ps1Tier = ref<Ps1ResolutionTier>(savedStyle.ps1Tier);
const settingsOpen = ref(false);
const metaOpen = ref(false);
const metaFeedback = ref('');
const localRecord = ref<SavedRunRecord>(loadRecord());
// Reading a pre-unlock profile also migrates it. Only the real title needs this copy.
const metaProfile = ref<SpectrumMetaProfile>(mode.value === 'title' ? loadMetaProfile() : defaultMetaProfile());

const extractionOverview = computed(() => {
  if (prologue.value === 'first') return {
    label: '徒手起步',
    title: '序章 · 失守的装卸区',
    tag: '首次行动 · 基础教学',
    text: '赤手空拳逃出窄廊，搜集材料制作刀弓，学会用弩和手枪。到达升降梯后，带着全部剩余物资进入第一房。',
  };
  if (prologue.value === 'pending') return {
    label: '首战整备',
    title: '第一房 · 出发前整备',
    tag: '序章已完成',
    text: '序章带出的装备和物资已保存在背包里。选好首战武器，记得把对应弹药也放进装备区。',
  };
  return {
    label: '弓刀起步',
    title: '白手求生 · 第一房',
    tag: '2 基础包 · 6 原始素材',
    text: '可选「一键制成并装备弓刀」，带上小刀、木弓和 4 支木箭。第二房能造弩，清场后可缴获手枪和 4 发子弹。',
  };
});

const styleBadgeText = computed(() => CORRIDOR_STYLE_LABELS[renderStyle.value] + ' · 720p');

function setStyle(preset: CorridorStylePresetId): void {
  renderStyle.value = preset;
  saveCorridorStyle(preset, ps1Tier.value);
}

function onChildStyleChange(payload: { preset: CorridorStylePresetId; ps1Tier: Ps1ResolutionTier }): void {
  renderStyle.value = payload.preset;
  ps1Tier.value = payload.ps1Tier;
}

function onRecordUpdated(next: SavedRunRecord): void {
  localRecord.value = next;
  metaProfile.value = loadMetaProfile();
}

function handleTitleUpgrade(key: MetaUpgradeKey): void {
  const res = buyMetaUpgrade(key);
  metaProfile.value = res.profile;
  metaFeedback.value = res.ok ? '特勤养成已升级！本局出发立即生效' : (res.reason ?? '升级失败');
}

function handleTitleSellStash(stashUid: string): void {
  const res = sellStashItem(stashUid);
  metaProfile.value = res.profile;
  metaFeedback.value = res.ok ? `已变现局外物资 +◆${res.gained}` : (res.reason ?? '物资已不在仓库中');
}

function pickRandomSeed(): void {
  selectedSeed.value = Math.floor(1 + Math.random() * 9999);
}

function startRun(entry?: PrologueMode): void {
  prologue.value = entry;
  settingsOpen.value = false;
  const url = new URL(location.href);
  if (classicMode.value) url.searchParams.set('classic', '1');
  else url.searchParams.delete('classic');
  history.replaceState(null, '', url);
  runInstanceKey.value++;
  mode.value = 'run';
}

function startDrillRun(): void {
  visorBeforePractice = new URLSearchParams(location.search).get('visor');
  drill.value = true;
  startRun();
}

function openDemoHub(): void {
  const url = new URL(location.href);
  url.searchParams.delete('drill');
  url.searchParams.delete('demo');
  url.searchParams.delete('scenario');
  url.searchParams.delete('stage');
  url.searchParams.delete('enemies');
  url.searchParams.delete('model');
  url.searchParams.delete('from');
  url.searchParams.set('demos', '1');
  history.replaceState(null, '', url);
  movement.value = false;
  ink.value = false;
  drill.value = false;
  demoPack.value = null;
  demoEconomy.value = null;
  fromDemoHub.value = false;
  mode.value = 'demos';
}

function launchDemoTarget(target: DemoLaunchTarget): void {
  // The title may have a first-time or pending prologue. A drill always owns its start.
  prologue.value = undefined;
  const url = new URL(location.href);
  visorBeforePractice = url.searchParams.get('visor');
  url.searchParams.delete('demos');
  url.searchParams.delete('drill');
  url.searchParams.delete('demo');
  url.searchParams.delete('scenario');
  url.searchParams.delete('stage');
  url.searchParams.delete('enemies');
  url.searchParams.delete('model');
  url.searchParams.delete('classic');
  url.searchParams.set('from', 'demos');
  movement.value = false;
  ink.value = false;
  drill.value = false;
  demoPack.value = null;
  demoEconomy.value = null;
  fromDemoHub.value = true;
  if (target.kind === 'movement') {
    url.searchParams.set('drill', 'movement');
    movement.value = true;
    drill.value = true;
  } else if (target.kind === 'drill') {
    url.searchParams.set('drill', target.drill);
    sector.value = target.drill === 'sector04';
    if (target.extra) {
      for (const [k, v] of Object.entries(target.extra)) url.searchParams.set(k, v);
    }
    drill.value = true;
  } else if (target.kind === 'pack') {
    url.searchParams.set('demo', 'pack');
    url.searchParams.set('scenario', target.scenario);
    demoPack.value = target.scenario;
  } else if (target.kind === 'economy') {
    url.searchParams.set('demo', 'economy');
    url.searchParams.set('stage', target.stage);
    demoEconomy.value = target.stage;
  }
  history.replaceState(null, '', url);
  runInstanceKey.value++;
  mode.value = 'run';
}

function exitToTitle(): void {
  const returnToHub = fromDemoHub.value;
  sector.value = false;
  movement.value = false;
  ink.value = false;
  demoPack.value = null;
  demoEconomy.value = null;
  const url = new URL(location.href);
  if (drill.value || url.searchParams.has('kit') || url.searchParams.has('demo') || url.searchParams.has('demos')) {
    if (drill.value || url.searchParams.has('demo')) {
      if (visorBeforePractice === null) url.searchParams.delete('visor');
      else url.searchParams.set('visor', visorBeforePractice);
    }
    if (drill.value) {
      url.searchParams.delete('loadout');
      url.searchParams.delete('room');
    }
    drill.value = false;
    if (url.searchParams.get('drill') === 'ink') url.searchParams.delete('res');
    if (url.searchParams.get('drill') === 'sector04') {
      if (url.searchParams.get('foe') === 'anatomy' || url.searchParams.get('foe') === 'unarmed') {
        for (const key of ['stance', 'rig', 'pressure', 'focus', 'motion', 'hints', 'mutation', 'sprite']) url.searchParams.delete(key);
      }
      url.searchParams.delete('hud');
      url.searchParams.delete('foe');
      url.searchParams.delete('hands');
      url.searchParams.delete('impact');
      url.searchParams.delete('duel3d');
    }
    url.searchParams.delete('drill');
    url.searchParams.delete('kit');
    url.searchParams.delete('demo');
    url.searchParams.delete('scenario');
    url.searchParams.delete('stage');
    url.searchParams.delete('enemies');
    url.searchParams.delete('model');
    url.searchParams.delete('from');
    if (returnToHub) url.searchParams.set('demos', '1');
    else url.searchParams.delete('demos');
    // A demo runs without classic rules, but the returning title and its URL
    // must agree so that refreshing does not change the selected campaign.
    if (classicMode.value) url.searchParams.set('classic', '1');
    else url.searchParams.delete('classic');
    history.replaceState(null, '', url);
  }
  if (!returnToHub) {
    localRecord.value = loadRecord();
    metaProfile.value = loadMetaProfile();
    prologue.value = prologueEntry();
  }
  fromDemoHub.value = false;
  mode.value = returnToHub ? 'demos' : 'title';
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
            <p class="sb-kicker">SECTOR LOCKDOWN · SURVIVAL CRAFT</p>
            <h1 class="sb-heading">SPECTRUM BREACH</h1>
            <h2 class="sb-subheading">封锁异域 · 战术搜打撤</h2>
            <p class="sb-lead" v-if="!classicMode">
              用搜来的材料做出弓和刀。击败第五房的守关者后，带着战利品撤离，或继续深入。
            </p>
            <p class="sb-lead" v-else>选择起始配装，连续突破三场战斗。每一战的剩余生命、弹药和武器耐久会带入下一战。</p>

            <div class="sb-section">
              <div class="sb-section-head">
                <span>行动模式</span>
                <div style="display: flex; gap: 6px">
                  <button
                    type="button"
                    class="sb-chip"
                    :class="{ 'is-active': !classicMode }"
                    data-testid="title-mode-extraction"
                    @click="classicMode = false"
                  >
                    搜打撤主线（{{ extractionOverview.label }}）
                  </button>
                  <button
                    type="button"
                    class="sb-chip"
                    :class="{ 'is-active': classicMode }"
                    data-testid="title-mode-classic"
                    @click="classicMode = true"
                  >
                    经典三战（满配流派）
                  </button>
                </div>
              </div>
              <div v-if="!classicMode" class="sb-preset-grid" style="grid-template-columns: 1fr">
                <div class="sb-preset-card is-active sb-survival" data-testid="title-survival-overview">
                  <div class="sb-preset-top">
                    <strong>{{ extractionOverview.title }}</strong>
                    <span>{{ extractionOverview.tag }}</span>
                  </div>
                  <p>{{ extractionOverview.text }}</p>
                  <button
                    v-if="prologue !== 'first'"
                    type="button"
                    class="sb-chip sb-replay"
                    data-testid="title-replay-prologue"
                    @click="startRun('replay')"
                  >
                    重温序章 <small>物资不带出</small>
                  </button>
                </div>
              </div>
              <div v-else class="sb-preset-grid">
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

            <div
              v-if="!classicMode && metaProfile.unlocked && prologue !== 'first' && prologue !== 'pending'"
              class="sb-replay-controls"
              data-testid="spectrum-replay-controls"
            >
              <div class="sb-seed-row">
                <span class="sb-seed-label">封锁等级</span>
                <button
                  v-for="ld in LOCKDOWN_LEVEL_DEFS"
                  :key="ld.level"
                  type="button"
                  class="sb-chip"
                  :class="{ 'is-active': selectedLockdown === ld.level }"
                  :disabled="ld.level > metaProfile.maxLockdownUnlocked"
                  :data-testid="`title-lockdown-${ld.level}`"
                  @click="selectedLockdown = ld.level"
                >
                  {{ ld.level > metaProfile.maxLockdownUnlocked ? `🔒 Lv.${ld.level}` : ld.shortTag }}
                </button>
              </div>
              <div class="sb-seed-row">
                <span class="sb-seed-label">特勤契约</span>
                <button
                  v-for="ct in AGENT_CONTRACT_DEFS"
                  :key="ct.id"
                  type="button"
                  class="sb-chip"
                  :class="{ 'is-active': selectedContract === ct.id }"
                  :data-testid="`title-contract-${ct.id}`"
                  @click="selectedContract = ct.id"
                >
                  {{ ct.name }}
                </button>
              </div>
              <p class="sb-replay-desc">
                {{ getLockdownDef(selectedLockdown).desc }} ｜ {{ getAgentContractDef(selectedContract).desc }}
              </p>
            </div>

            <div class="sb-actions">
              <button
                type="button"
                class="sb-btn-primary"
                data-testid="spectrum-start-run"
                @click="startRun(classicMode ? undefined : prologueEntry())"
              >
                {{ !classicMode && prologue === 'pending' ? '继续整备' : '开始行动' }}
              </button>
              <button
                v-if="metaProfile.unlocked"
                type="button"
                class="sb-btn-secondary"
                data-testid="spectrum-open-meta"
                @click="metaProfile = loadMetaProfile(); metaFeedback = ''; metaOpen = true"
              >
                局外仓库与养成 (◆{{ metaProfile.supplyPoints }})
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
              <h3>特勤档案 &amp; 局外整备仓</h3>
              <p v-if="!metaProfile.unlocked" class="sb-panel-desc" data-testid="spectrum-meta-locked">
                在搜打撤主线首次成功撤离后，解锁局外整备仓与永久特勤养成。第 5 房可安全撤离，也可深入至第 10 房。
              </p>
              <div v-else class="sb-record-grid">
                <div>
                  <span>配给点数</span>
                  <strong class="sb-grade">◆{{ metaProfile.supplyPoints }}</strong>
                </div>
                <div>
                  <span>成功撤离</span>
                  <strong>{{ metaProfile.extractions }}</strong>
                </div>
                <div>
                  <span>仓库存货</span>
                  <strong>{{ metaProfile.stash.length }}/{{ STASH_CAPACITY }}</strong>
                </div>
              </div>
              <p v-if="metaProfile.unlocked" class="sb-panel-desc" style="margin: 8px 0 0">
                搜打撤主线第 1 房出发前可从仓库取出物资带入，阵亡将损失未投保的携带物。
              </p>
            </div>

            <div class="sb-panel">
              <h3>核心战斗要点</h3>
              <ul v-if="!classicMode" class="sb-tips">
                <li><strong>木弓</strong>　按住右键等准星出现，按住左键蓄力，松开左键放箭</li>
                <li><strong>近战</strong>　左键轻击，按住右键蓄力，松开重击。空格格挡，精防后按 F 反踢</li>
                <li><strong>扑抓</strong>　按 E 蹲避。被抓住后连按 F 挣脱</li>
              </ul>
              <ul v-else class="sb-tips">
                <li><strong>举枪收束：</strong>按住右键，准星出现后左键射击。等准星收紧再打头或腿</li>
                <li><strong>免费体术：</strong>踉跄后按 F 免费回旋踢，震退并撞晕周围敌人</li>
                <li><strong>近战招式</strong>　左键或 V 轻击，右键蓄力松开重击。空格格挡或精防</li>
              </ul>
            </div>

            <details class="sb-panel sb-advanced" data-testid="title-advanced">
              <summary>开发与高级选项</summary>
              <div class="sb-advanced-body">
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
                <h3>画面风格</h3>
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
                <div class="sb-actions">
                  <button
                    type="button"
                    class="sb-btn-secondary"
                    data-testid="spectrum-start-drill"
                    @click="startDrillRun"
                  >
                    走廊战斗练习
                  </button>
                  <button
                    type="button"
                    class="sb-btn-secondary"
                    data-testid="spectrum-open-demos"
                    @click="openDemoHub"
                  >
                    分项 DEMO 检视台
                  </button>
                </div>
              </div>
            </details>
          </aside>
        </main>
      </div>

      <div v-if="metaOpen && metaProfile.unlocked" class="sb-modal-backdrop" data-testid="spectrum-meta-modal" @click.self="metaOpen = false">
        <div class="sb-modal" style="width: min(720px, 92%)">
          <div class="sb-modal-head">
            <h3>局外整备仓 &amp; 特勤永久养成（配给 ◆{{ metaProfile.supplyPoints }}）</h3>
            <button type="button" class="sb-close-btn" @click="metaOpen = false">关闭</button>
          </div>

          <p v-if="metaFeedback" style="margin: 0; font-size: 12px; color: #fde68a">{{ metaFeedback }}</p>

          <div class="sb-modal-block">
            <h4>永久特勤养成（跨局生效）</h4>
            <div class="sb-meta-grid">
              <div v-for="up in META_UPGRADE_DEFS" :key="up.key" class="sb-meta-card">
                <div>
                  <strong>{{ up.title }}（Lv.{{ metaProfile.upgrades[up.key] }}/{{ up.costs.length }}）</strong>
                  <p>{{ up.tiers[metaProfile.upgrades[up.key]] }}</p>
                </div>
                <button
                  type="button"
                  class="sb-style-btn is-active"
                  :disabled="
                    metaProfile.upgrades[up.key] >= up.costs.length ||
                    metaProfile.supplyPoints < up.costs[metaProfile.upgrades[up.key]]
                  "
                  :data-testid="'title-upgrade-' + up.key"
                  @click="handleTitleUpgrade(up.key)"
                >
                  {{
                    metaProfile.upgrades[up.key] >= up.costs.length
                      ? '已满级'
                      : `升级 ◆${up.costs[metaProfile.upgrades[up.key]]}`
                  }}
                </button>
              </div>
            </div>
          </div>

          <div class="sb-modal-block">
            <h4>局外整备仓库（{{ metaProfile.stash.length }} / {{ STASH_CAPACITY }} · 开局整备可取出带入）</h4>
            <p v-if="metaProfile.stash.length === 0" class="sb-panel-desc">
              仓库为空。在第 5 / 10 房升降梯撤离点安全撤离即可将新武器、L/T/U 异形遗物带回仓库。
            </p>
            <div v-else class="sb-stash-list">
              <div v-for="item in metaProfile.stash" :key="item.stashUid" class="sb-stash-row">
                <div>
                  <strong>{{ item.name }} <span v-if="item.count > 1">×{{ item.count }}</span></strong>
                  <small>估值 ◆{{ item.value }}</small>
                </div>
                <button
                  type="button"
                  class="sb-close-btn"
                  :data-testid="'title-sell-' + item.id"
                  @click="handleTitleSellStash(item.stashUid)"
                >
                  变现 +◆{{ item.value }}
                </button>
              </div>
            </div>
          </div>
        </div>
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
            <small>1280 × 720 · 固定第一人称</small>
          </div>

          <div class="sb-modal-block">
            <h4>键鼠操作速查</h4>
            <ul class="sb-keymap">
              <li><kbd>鼠标 / Q</kbd><span>锁定鼠标后转头，准星居中。Q 回正</span></li>
              <li v-if="!classicMode"><kbd>木弓 / 弩</kbd><span>按住右键瞄准。弓按住左键蓄力，松开放箭。弩左键发射，射后自动上弦</span></li>
              <li><kbd>鼠标左键</kbd><span>近战轻击 / 举枪射击 / 击落飞斧 / 引爆机关</span></li>
              <li><kbd>鼠标右键</kbd><span>近战按住蓄力，松开重击。持枪时按住瞄准</span></li>
              <li><kbd>WASD</kbd><span>转头超过 45° 时方向随之转动 90°，贴箱半速绕行</span></li>
              <li><kbd>Shift + WASD</kbd><span>向指定方向闪避一次</span></li>
              <li><kbd>SPACE</kbd><span>格挡消耗 20 体力，闪光时精防只需 5。徒手防御仍会扣血</span></li>
              <li><kbd>V</kbd><span>{{ classicMode ? '快速轻击，持枪时也可使用。武器损坏后出拳' : '切换空手与持械。空手时左键出拳' }}</span></li>
              <li><kbd>E</kbd><span>蹲下躲飞斧或扑抓，扑抓无法格挡或精防</span></li>
              <li><kbd>被抓</kbd><span>快速连按 F 挣脱，停手后进度会回落，生命会持续减少</span></li>
              <li><kbd>F</kbd><span>精防后反踢，靠近倒地目标再按 F 用刀、斧或钢管处决，徒手时踩踏</span></li>
              <li><kbd>C</kbd><span>狙击开镜屏息稳枪</span></li>
              <li><kbd>R</kbd><span>整备旋转物品 / 战斗换弹散热</span></li>
              <li><kbd>1 – 8</kbd><span>切换武器、闪光弹与草药槽位</span></li>
              <li><kbd>TAB / ESC</kbd><span>释放鼠标，战术暂停并查看星标连线</span></li>
            </ul>
          </div>
        </div>
      </div>
    </section>

    <DemoHub v-else-if="mode === 'demos'" @launch="launchDemoTarget" @exit="exitToTitle" />
    <DemoPackSandbox
      v-else-if="demoPack"
      :key="runInstanceKey"
      :initial-scenario="demoPack"
      @exit="exitToTitle"
    />
    <SectorDrill v-else-if="sector" @exit="exitToTitle" />
    <InkDrill v-else-if="ink" @exit="exitToTitle" />
    <MovementDrill v-else-if="movement" @exit="exitToTitle" />
    <SpectrumRunView
      v-else
      :key="runInstanceKey"
      industrial
      :standalone="true"
      :extraction-hud="fieldHud"
      :drill="drill"
      :prologue="prologue"
      :demo-stage="demoEconomy ?? undefined"
      :from-demo-hub="fromDemoHub"
      :initial-preset="selectedPreset"
      :initial-seed="selectedSeed"
      :lockdown-level="metaProfile.unlocked ? selectedLockdown : 0"
      :contract-id="metaProfile.unlocked ? selectedContract : 'standard'"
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
  grid-template-columns: repeat(2, minmax(0, 1fr));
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

.sb-survival {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  column-gap: 12px;
  cursor: default;
}

.sb-survival p {
  grid-column: 1;
  color: #cbd5e1;
}

.sb-replay {
  grid-area: 1 / 2 / 3;
  align-self: center;
  line-height: 1.5;
}

.sb-replay small {
  display: block;
  color: #94a3b8;
}

.sb-replay:hover {
  border-color: #fbbf24;
  color: #fde68a;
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

.sb-chip:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.sb-replay-controls {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 6px;
  background: rgba(10, 15, 26, 0.72);
  border: 1px solid rgba(148, 163, 184, 0.22);
}

.sb-replay-desc {
  margin: 0;
  font-size: 11px;
  line-height: 1.45;
  color: #94a3b8;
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

.sb-advanced {
  display: block;
}
.sb-advanced summary {
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
  color: #cbd5e1;
}
.sb-advanced summary:hover,
.sb-advanced[open] summary {
  color: #fde68a;
}
.sb-advanced-body {
  display: grid;
  gap: 10px;
  margin-top: 14px;
}
.sb-advanced .sb-actions {
  gap: 6px;
}
.sb-advanced .sb-btn-secondary {
  padding: 8px 10px;
  font-size: 12px;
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

.sb-meta-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.sb-meta-card,
.sb-stash-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 6px;
  background: rgba(15, 23, 42, 0.82);
  border: 1px solid rgba(148, 163, 184, 0.24);
}

.sb-meta-card strong,
.sb-stash-row strong {
  display: block;
  font-size: 12px;
  color: #f8fafc;
}

.sb-meta-card p,
.sb-stash-row small {
  margin: 2px 0 0;
  font-size: 11px;
  color: #94a3b8;
}

.sb-stash-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 180px;
  overflow: auto;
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
  .sb-survival {
    padding-block: 6px;
    row-gap: 4px;
  }
  .sb-survival p {
    grid-column: 1 / -1;
  }
  .sb-replay {
    grid-row: 1;
  }
  .sb-keymap {
    grid-template-columns: 1fr;
  }
}
</style>
