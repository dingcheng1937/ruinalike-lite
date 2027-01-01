<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import SpectrumRunView from '../../../packages/modules/depth-combat/components/fps/SpectrumRunView.vue';
import { encounters, isDuel, isMeleeEncounter, sectorEncounter, type EncounterId } from './encounters';
import { loadSectorArt } from './art';
import cover from './art/gate.webp?url';

defineEmits<{ exit: [] }>();
const params = new URLSearchParams(location.search);
const initial = params.get('foe') ?? '';
const anatomy = initial === 'anatomy';
const AnatomyDrill = defineAsyncComponent(() => import('./AnatomyDrill.vue'));
function anatomyUrl(night = false) {
  const url = new URL(location.href);
  for (const key of ['hands', 'hud', 'duel3d', 'impact']) url.searchParams.delete(key);
  url.searchParams.set('foe', 'anatomy');
  if (night) {
    url.searchParams.delete('pressure');
    url.searchParams.set('duel3d', 'ps2');
  }
  return url.href;
}
// Keep Three out of the production graph and all ordinary practice sessions.
const canCompare = import.meta.env.DEV;
const p0 = canCompare && initial === 'duel' && params.get('duel3d') === 'p0';
const spatial = p0 || (canCompare && initial === 'duel' && params.get('duel3d') === '1');
const withHands = !spatial && params.get('hands') === '1';
const split = params.get('hud') === 'split';
const encounter = ref<EncounterId>(Object.hasOwn(encounters, initial) ? initial as EncounterId : 'mixed');
const art = shallowRef<Awaited<ReturnType<typeof prepareArt>>>();
const duelImpact = computed(() => encounter.value === 'duel' && params.get('impact') !== '0');
const presentation = computed(() => art.value && {
  ...art.value, ...sectorEncounter(encounter.value), duelImpact: duelImpact.value,
});
const failed = ref(false);
const close = computed(() => isMeleeEncounter(encounter.value));
const viewError = ref(false);
let disposed = false;

function compareUrl(version = spatial ? '' : '1') {
  const url = new URL(location.href);
  if (version) url.searchParams.set('duel3d', version);
  else url.searchParams.delete('duel3d');
  return url.href;
}

function layoutUrl() {
  const url = new URL(location.href);
  if (split) url.searchParams.delete('hud');
  else url.searchParams.set('hud', 'split');
  return url.href;
}

function encounterUrl(id: EncounterId, hands: boolean) {
  const url = new URL(location.href);
  if (id === 'mixed') url.searchParams.delete('foe');
  else url.searchParams.set('foe', id);
  if (hands) url.searchParams.set('hands', '1');
  else url.searchParams.delete('hands');
  return url.href;
}

function select(id: EncounterId) {
  encounter.value = id;
  history.replaceState(null, '', encounterUrl(id, withHands));
}

async function prepareArt() {
  const [scene, visorHands] = await Promise.all([
    loadSectorArt(split),
    withHands ? import('./hands').then(m => m.loadHands()) : undefined,
  ]);
  const duelScene = import.meta.env.DEV && spatial
    ? (await import('./duel3d/scene')).createDuelScene(
        scene.textures.wall!, () => { viewError.value = true; },
        p0 ? (await import('./duel3d/engagement')).createEngagement : undefined,
      )
    : undefined;
  return { ...scene, visorHands, duelScene };
}

async function load() {
  failed.value = false;
  try {
    const next = await prepareArt();
    if (disposed) next.duelScene?.dispose();
    else art.value = next;
  } catch (error) {
    console.error(error);
    failed.value = true;
  }
}
onMounted(() => { if (!anatomy) void load(); });
onUnmounted(() => {
  disposed = true;
  art.value?.duelScene?.dispose();
});
</script>

<template>
  <main class="sector" :class="{ anatomy }" :style="{ '--poster': 'url(' + cover + ')' }">
    <AnatomyDrill v-if="anatomy" @exit="$emit('exit')" />
    <SpectrumRunView v-else-if="presentation && !viewError" :key="encounter" standalone drill
      :presentation="presentation" render-style="realistic" @exit-title="$emit('exit')">
      <template #drill-overlay="{ mode, capture, result, retry, combat }">
        <div v-if="mode === 'lost' && !result" class="lost" @pointerdown.stop @mousedown.stop>
          <strong>鼠标已释放</strong>
          <button type="button" class="enter" data-testid="capture-mouse" @click="capture">继续战斗</button>
          <button type="button" class="back" @click="retry">放弃本局 · 重新选择</button>
          <div v-if="canCompare && encounter === 'duel'">
            <a class="layout" :href="compareUrl()">{{ spatial ? '原版单挑' : '真 3D 单挑' }}</a>
            <a class="layout" :href="compareUrl(p0 ? '1' : 'p0')">{{ p0 ? '上版 3D' : '3D 交锋 P0' }}</a>
            <a v-if="spatial" class="layout" :href="anatomyUrl(true)">夜班枪刀</a>
          </div>
        </div>

        <div v-else-if="result || mode === 'idle' || mode === 'requesting'" class="brief"
          :class="{ report: result, spatial }" @pointerdown.stop @mousedown.stop>
          <section>
            <header>
              <i aria-hidden="true"></i> 封锁异域 <span>/</span> {{ p0 ? '钢管交锋 · P0' : spatial ? '真 3D · 近战对照' : withHands ? '手绘持械' : '实时战斗演练' }}
              <a v-if="canCompare && encounter === 'duel'" :href="compareUrl()" data-testid="duel-compare">{{ spatial ? '切回原版' : '真 3D 单挑' }}</a>
              <a v-if="canCompare && encounter === 'duel'" :href="compareUrl(p0 ? '1' : 'p0')" data-testid="duel-p0">{{ p0 ? '上版 3D' : '3D 交锋 P0' }}</a>
              <a v-if="!result && !spatial" :href="encounterUrl(encounter, !withHands)" data-testid="sector-compare">
                <svg viewBox="0 0 20 16" aria-hidden="true"><path d="M1 5h17l-4-4M19 11H2l4 4"/></svg>
                {{ withHands ? '切至原版' : '手绘持械版' }}
              </a>
            </header>
            <h1 v-if="!result"><em>04</em> 号货梯</h1>
            <h1 v-else>{{ combat.outcome === 'victory' ? '清场完成' : '行动失败' }}</h1>
            <template v-if="!result">
              <nav v-if="!spatial" aria-label="选择遭遇">
                <button v-for="(item,id) in encounters" :key="id" type="button"
                  :data-testid="'sector-' + id" :aria-pressed="encounter === id" @click="select(id)">
                  {{ item.title }}
                </button>
              </nav>
              <p v-if="p0" class="hint">侧举是快劈，过顶是重劈。斧刃闪金时按空格精防。<br>护腕亮蓝时，轻击会被弹开。按住右键蓄力破防，按 E 躲冲抓。</p>
              <p v-else-if="spatial" class="hint">侧举快劈，过顶重劈。斧刃闪金时格挡。<br>蓝光架防时蓄力破防，冲抓时按 E 蹲避。</p>
              <p v-else class="hint">{{ encounters[encounter].hint }}</p>
              <dl v-if="encounter === 'barrel'">
                <div><dt>左键 / 右键</dt><dd>轻击 / 按住蓄力，松开重击</dd></div>
                <div><dt>[　] 切档</dt><dd>Home 基础　End 完整</dd></div>
                <div><dt>H 效果表</dt><dd>↑ ↓ 选择　回车开关　M 声音</dd></div>
                <div><dt>WASD</dt><dd>移动　鼠标瞄准　T 重练并保留设置</dd></div>
              </dl>
              <dl v-else>
                <div v-if="!close"><dt>按住右键</dt><dd>瞄准后左键射击　R 换弹</dd></div>
                <div><dt>{{ close ? '左键 / 右键' : '数字键' }}</dt>
                  <dd>{{ close ? '轻击 / 按住蓄力，松开重击' : '换武器或选药　V 徒手' }}</dd></div>
                <div><dt>空格</dt><dd>格挡　精防后按 F 反踢</dd></div>
                <div><dt>WASD</dt><dd>移动　Shift 闪避　E 蹲下</dd></div>
                <div v-if="isDuel(encounter)"><dt>近战换装</dt><dd>1 刀　2 钢管　3 短斧　V 徒手</dd></div>
                <div v-else-if="close"><dt>数字键</dt><dd>换武器或选药　V 徒手</dd></div>
              </dl>
            </template>
            <template v-else>
              <p class="hint">{{ encounters[encounter].title }}　/　{{ (combat.elapsedMs / 1000).toFixed(1) }} 秒</p>
              <dl data-testid="sector-result">
                <div><dt>击倒</dt><dd>{{ combat.enemies.length - combat.livingEnemies.length }} / {{ combat.enemies.length }}</dd></div>
                <div><dt>剩余生命</dt><dd>{{ Math.max(0, Math.ceil(combat.hp)) }}</dd></div>
                <div><dt>精防 / 格挡</dt><dd>{{ combat.stats.parries }} / {{ combat.stats.blocks }}</dd></div>
                <div v-if="isDuel(encounter)"><dt>打断 / 反击</dt><dd>{{ combat.stats.interrupts }} / {{ combat.stats.counterHits }}</dd></div>
                <div v-else><dt>打断 / 爆头</dt><dd>{{ combat.stats.interrupts }} / {{ combat.stats.headshots }}</dd></div>
              </dl>
            </template>
            <footer>
              <button type="button" class="enter" data-testid="capture-mouse" :disabled="mode === 'requesting'"
                @click="result ? (retry(), capture()) : capture()">
                {{ mode === 'requesting' ? '正在进入' : result ? '再战一次' : encounter === 'barrel' ? '开始实验' : '进入战斗' }}
                <svg viewBox="0 0 44 20" aria-hidden="true"><path d="M1 10h39M29 1l11 9-11 9" /></svg>
              </button>
              <button v-if="result" class="back" type="button" @click="retry">{{ spatial ? '返回说明' : '重选遭遇' }}</button>
              <button v-else class="back" type="button" @click="$emit('exit')">返回菜单</button>
            </footer>
            <small v-if="!result">
              <span v-if="duelImpact">M 音效　·　</span>T 重开　·　Q 回正　·　Esc 释放鼠标
              <a v-if="!spatial" class="layout" :href="anatomyUrl()" data-testid="anatomy-link">枪刀交锋</a>
              <a v-else class="layout" :href="anatomyUrl(true)" data-testid="night-link">夜班枪刀</a>
              <a class="layout" :href="layoutUrl()" data-testid="sector-hud">
                {{ split ? '切回整排 HUD' : '试用双翼 HUD' }}
              </a>
            </small>
          </section>
        </div>
      </template>
    </SpectrumRunView>
    <div v-else-if="spatial && (viewError || failed)" class="lost">
      <strong>3D 场景不可用，请检查 WebGL 与硬件加速</strong>
      <a class="layout" :href="compareUrl()">返回原版单挑</a>
    </div>
    <div v-else class="lost">
      <strong>{{ failed ? '画面载入失败' : '进入 04 号货梯…' }}</strong>
      <button v-if="failed" class="enter" type="button" @click="load">重新载入</button>
    </div>
  </main>
</template>

<style scoped>
.sector {
  width: 100%; height: 100%; position: relative;
  background: #040f13 var(--poster) center / cover no-repeat;
  color: #ffefd2; --gold: #ffb22c; --ink: #10191a;
  font: 600 clamp(14px, min(1.53vw, 2.67vh), 28px) / 1.45 'Microsoft YaHei', sans-serif;
}
.sector :deep(.fr-forward) { top: 1.5%; font-size: clamp(13px, 1.95vh, 20px); }
.sector :deep(.fr-forward svg) { width: clamp(28px, 5.3vh, 58px); }
.sector.anatomy :deep(.fr-forward) { left: 2.5%; top: 3%; transform: none; flex-direction: row; gap: .5em; opacity: .8; }
.sector.anatomy :deep(.fr-forward svg) { width: clamp(22px, 3.7vh, 45px); }
.sector :deep(.fr-grab) {
  bottom: 6%; width: min(45%, 24em); font-size: clamp(16px, 2.7vh, 26px);
  border-top: 3px solid var(--gold); background: #08161bf5;
}
.sector :deep(.fr-grab-label) { font-size: 1.3em; }
.sector :deep(.fr-grab strong) { color: var(--gold); }
.sector :deep(.fr-grab-bar i) { background: var(--gold); }
.brief, .lost {
  position: absolute; inset: 0; z-index: 45; cursor: default;
  display: flex; align-items: center; overflow: auto;
  color: #fff0d3; text-align: left;
}
.brief {
  background: linear-gradient(90deg,#001015e0,#001015a6 30%,transparent 58%),
    #031418 var(--poster) center / cover no-repeat;
}
.report { animation: settle .38s ease-out .26s both; }
.brief.spatial { background-image: linear-gradient(90deg,#001015f5,#001015c9 37%,transparent 65%),var(--poster); }
.report.spatial { animation-delay: .54s; }
.lost { flex-direction: column; justify-content: center; gap: 1.5em; background: #051419; }
.lost strong { font-size: 1.65em; }
section { margin: auto 0; padding: 1.4em 0 1.4em 5.6vw; letter-spacing: .03em; }
header { display: flex; flex-wrap: wrap; align-items: center; gap: .7em; letter-spacing: .18em; font-size: .86em; }
header i {
  width: 2.1em; height: 1em; transform: skewX(-24deg); margin-right: .3em;
  background: repeating-linear-gradient(90deg, var(--gold) 0 21%, transparent 21% 34%);
}
header span { color: var(--gold); }
header a {
  display: inline-flex; align-items: center; gap: .45em; padding: .22em .65em;
  text-decoration: none; letter-spacing: .04em; color: var(--gold);
  background: #07171bde; border: 1px solid #deab585e;
}
header a:hover, header a:focus-visible { color: var(--ink); background: var(--gold); }
header svg { width: 1em; fill: none; stroke: currentColor; stroke-width: 1.7; }
h1 { margin: .26em 0 .4em; font: 1000 4.2em/1.1 'Microsoft YaHei', sans-serif; letter-spacing: -.045em; transform: skewX(-7deg); }
h1 em { color: var(--gold); font: 1000 1.26em/.95 Impact, 'Arial Black', sans-serif; letter-spacing: -.045em; vertical-align: -.028em; }
button { font: inherit; color: inherit; border: 0; background: none; cursor: pointer; transition: color .16s, background .16s, transform .16s; }
button:focus-visible { outline: 2px solid #fff2cc; outline-offset: 4px; }
nav { display: inline-flex; gap: .3em; border-bottom: 2px solid #ffe9bf4f; }
nav button { color: #c2d1ce; padding: .45em .54em; font-size: .96em; border-bottom: 3px solid transparent; margin-bottom: -2px; }
nav button[aria-pressed="true"] { color: var(--gold); border-color: var(--gold); background: #ffbd2715; }
nav button:hover, .back:hover { color: var(--gold); }
.hint { margin: 1em 0 1.45em; font-size: .96em; color: #ffefd2; }
dl { display: grid; gap: .58em; margin: 0 0 1.8em; font-size: .94em; }
dl div { display: flex; align-items: center; }
dt { min-width: 7em; color: #ffc365; letter-spacing: .055em; }
dd { margin: 0; color: #eef2e6; }
footer { display: flex; align-items: center; gap: 1em; }
.enter {
  display: flex; align-items: center; justify-content: space-between; gap: 1.3em;
  font-size: 1.23em; font-weight: 900; letter-spacing: .12em; padding: .62em 1.18em;
  background: var(--gold); color: var(--ink); clip-path: polygon(.5em 0,100% 0,100% calc(100% - .5em),calc(100% - .5em) 100%,0 100%,0 .5em);
}
.enter:hover { background: #ffcc61; transform: translateX(4px); }
.enter:focus-visible { background: #fff1cf; }
.enter svg { width: 1.8em; stroke: currentColor; stroke-width: 3; fill: none; }
.back { font-size: .9em; color: #c9d6d2; padding: .8em; }
small { display: block; font-size: .8em; color: #adc3c2; margin-top: 1.4em; }
.layout { display: inline-block; margin-left: 1.4em; color: var(--gold); text-underline-offset: .25em; }
.layout:hover, .layout:focus-visible { color: #fff2cf; }
@keyframes settle { from {opacity: 0} to {opacity: 1} }
@media (max-aspect-ratio: 7/5) {
  .brief { background-position: 44% center; background-image: linear-gradient(90deg,#041217f5,#041217c0 48%,#04121714 100%),var(--poster); }
  section { padding-left: 4vw; }
}
@media (max-height: 550px) {
  h1 { font-size: 3.52em; }
  section { padding-block: 1em; }
  dl { gap: .4em; margin-bottom: 1.2em; }
  .hint { margin-block: .9em; }
}
@media (prefers-reduced-motion: reduce) {
  .report { animation: none; }
  button { transition: none; }
}
</style>
