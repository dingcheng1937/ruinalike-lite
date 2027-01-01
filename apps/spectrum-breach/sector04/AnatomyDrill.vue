<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue';
import SpectrumRunView from '../../../packages/modules/depth-combat/components/fps/SpectrumRunView.vue';
import { loadSectorArt } from './art';
import { anatomyEncounter, rigs, type Rig, type Trial } from './anatomy';
import { loadPairedHands } from './paired-hands';
import { createAnatomyHud } from './anatomy-hud';
import type { MutationMode } from './duel3d/night/scavenger';

defineEmits<{ exit: [] }>();
const params = new URLSearchParams(location.search);
const initial = params.get('rig') ?? '';
const dev = import.meta.env.DEV;
const variant = params.get('duel3d');
// The original ps2&pressure=1 bookmark must still select S09.
const pair = dev && variant === 'ps2-pair';
const flat = dev && !variant && params.get('sprite') === 'paper';
const paper = flat || (dev && variant === 'ps2-paper');
const ending = params.get('mutation');
const mutation = ref<MutationMode>(ending === 'never' || ending === 'chance' ? ending : 'always');
// Refresh to draw a new chance trial. T repeats the same combat seed.
const chanceSeed = paper ? crypto.getRandomValues(new Uint32Array(1))[0] % 9999 + 1 : undefined;
const night = pair || paper || (dev && (variant === 'ps2' || variant === 'ps2-read') && params.get('pressure') !== '1');
const poster = ref('');
let disposed = false;
const trial = reactive<Trial>({
  rig: Object.hasOwn(rigs, initial) ? initial as Rig : 'bare',
  weakened: params.get('stance') === '24',
  pressure: pair || (!paper && params.get('pressure') === '1'),
  focus: params.get('focus') !== '0',
});
const reduced = ref(params.get('motion') === 'low');
const blind = ref(params.get('hints') === '0');
// Pick only the initial stance. Keep the combat seed and T retry identical.
const reading = ref(night && variant === 'ps2-read');
const drawStance = () => crypto.getRandomValues(new Uint8Array(1))[0] < 128;
const drawnWeak = ref(reading.value && drawStance());
const round = ref(0);
function redraw() {
  drawnWeak.value = drawStance();
  round.value++;
}
const session = computed(() => JSON.stringify([trial, reduced.value, blind.value, reading.value, round.value, mutation.value]));
function link(original = false, pressure = trial.pressure && !pair) {
  const url = new URL(location.href);
  for (const key of ['stance', 'pressure', 'focus', 'rig', 'motion', 'hints', 'mutation']) url.searchParams.delete(key);
  if (params.get('sprite') === 'paper') url.searchParams.delete('sprite');
  if (original) {
    url.searchParams.delete('foe');
    url.searchParams.delete('duel3d');
  }
  else {
    if (flat) url.searchParams.set('sprite', 'paper');
    else if (night) url.searchParams.set('duel3d', paper ? 'ps2-paper' : pair ? 'ps2-pair' : reading.value ? 'ps2-read' : 'ps2');
    else if (variant?.startsWith('ps2')) url.searchParams.delete('duel3d');
    if (paper && mutation.value !== 'always') url.searchParams.set('mutation', mutation.value);
    if (!reading.value && trial.weakened) url.searchParams.set('stance', '24');
    if (pressure) url.searchParams.set('pressure', '1');
    if (!trial.focus) url.searchParams.set('focus', '0');
    if (trial.rig !== 'bare') url.searchParams.set('rig', trial.rig);
    if (reduced.value) url.searchParams.set('motion', 'low');
    if (blind.value) url.searchParams.set('hints', '0');
  }
  return url.href;
}
function paperComparison() {
  const url = new URL(link(false, false));
  url.searchParams.delete('sprite');
  url.searchParams.delete('duel3d');
  if (flat) url.searchParams.set('duel3d', 'ps2-paper');
  else url.searchParams.set('sprite', 'paper');
  return url.href;
}
function compare() {
  const url = new URL(link(false, pair));
  url.searchParams.delete('mutation');
  if (night) {
    if (flat) url.searchParams.delete('sprite');
    url.searchParams.delete('duel3d');
  } else {
    url.searchParams.set('duel3d', trial.pressure ? 'ps2-pair' : 'ps2');
  }
  return url.href;
}
function swapActor() {
  const url = new URL(link(false, false));
  url.searchParams.delete('mutation');
  url.searchParams.set('duel3d', paper ? 'ps2' : 'ps2-paper');
  return url.href;
}
function swapCount() {
  const url = new URL(link());
  url.searchParams.set('duel3d', pair ? 'ps2' : 'ps2-pair');
  return url.href;
}
watch(session, () => history.replaceState(null, '', link()), { immediate: reading.value || paper });
async function preload() {
  const [art, visorHands] = await Promise.all([loadSectorArt(), night && !flat ? undefined : loadPairedHands()]);
  if (import.meta.env.DEV && flat) {
    const sprites = await import('./paper2d');
    const duelScene = await sprites.loadPaper2d(art.textures.wall, url => { poster.value = url; });
    return { ...art, visorHands, duelScene, hud: sprites.nightHud, review: sprites.NightReview,
      scavenger: sprites.scavengerEncounter, modes: sprites.mutationModes };
  }
  const spatial = import.meta.env.DEV && night ? await import('./duel3d/night') : undefined;
  const duelScene = await spatial?.loadNightShift(() => { failed.value = true; }, url => { poster.value = url; }, pair, paper);
  return { ...art, visorHands, duelScene, hud: spatial?.nightHud ?? createAnatomyHud, review: spatial?.NightReview,
    scavenger: paper ? spatial?.scavengerEncounter : undefined, modes: spatial?.mutationModes };
}
const scene = shallowRef<Awaited<ReturnType<typeof preload>>>();
const failed = ref(false);
const hidden = computed(() => blind.value || reading.value);
const presentation = computed(() => scene.value && {
  ...scene.value, ...(scene.value.scavenger?.(trial, mutation.value) ??
    anatomyEncounter(reading.value ? { ...trial, weakened: drawnWeak.value } : trial)),
  reducedMotion: reduced.value, hideResultHints: hidden.value, visorHud: scene.value.hud(hidden.value),
});
async function load() {
  failed.value = false;
  scene.value?.duelScene?.dispose();
  scene.value = undefined;
  try {
    const next = await preload();
    if (disposed) next.duelScene?.dispose();
    else scene.value = next;
  }
  catch (err) { failed.value = true; console.error(err); }
}
onMounted(load);
onUnmounted(() => {
  disposed = true;
  scene.value?.duelScene?.dispose();
});
</script>

<template>
  <SpectrumRunView v-if="presentation && !failed" :key="session" standalone drill render-style="realistic"
    :initial-seed="mutation === 'chance' ? chanceSeed : undefined"
    :presentation="presentation" @exit-title="$emit('exit')">
    <template #drill-overlay="{ mode, capture, result, retry, combat }">
      <div v-if="result || mode === 'idle' || mode === 'requesting' || mode === 'lost'"
        class="briefing" :style="poster ? { '--night-scene': 'url(' + poster + ')' } : undefined"
        :class="{ night, paper, paused: mode === 'lost' && !result }" @mousedown.stop @pointerdown.stop>
        <section v-if="mode === 'lost' && !result" class="pause">
          <small>鼠标已释放</small>
          <h1>暂停交锋</h1>
          <p>右键举枪　左键射击　空格格挡　V 短刺　F 追击</p>
          <p v-if="paper" class="tip">打中眼睛后击倒他。左手离地时按空格，或提前后撤。</p>
          <details v-if="reading" class="answer" data-testid="read-answer">
            <summary>核对读招</summary>
            本轮为{{ drawnWeak ? '伤腿' : '满韧' }}斧手　·　打断 {{ combat.stats.interrupts }} 次
            ·　{{ combat.kickReady ? '当前可追踢' : '当前不可追踢' }}
          </details>
          <footer>
            <button type="button" class="go" data-testid="capture-mouse" @click="capture">继续战斗</button>
            <button type="button" @click="retry">调整配装</button>
            <button v-if="reading" type="button" data-testid="read-next" @click="redraw">重新抽取</button>
            <button type="button" @click="$emit('exit')">返回菜单</button>
          </footer>
        </section>
        <section v-else>
          <header v-if="paper"><i></i> 封锁异域 <span>/</span> 病院货梯口 <span>/</span> 04</header>
          <header v-else-if="night"><i></i> 封锁异域 <span>/</span> 星港运输线 <span>/</span> 2000</header>
          <header v-else><i></i>封锁异域 <span>/</span> 04 号货梯 <span>/</span> S09</header>
          <template v-if="!result">
            <h1>{{ paper ? '纸人忌点睛' : night ? '夜班货梯' : '枪刀交锋' }}</h1>
            <div v-if="paper" class="night-tag">SCAVENGER <b>持斧拾荒者</b> {{ flat ? '2D' : '3D' }}</div>
            <div v-else-if="night" class="night-tag">NIGHT SHIFT <b>{{ pair ? '04 / 双敌' : '04' }}</b></div>
            <p v-if="paper" class="lead">射中一眼，双眼变黑。击杀后，盯住撑地的左手。</p>
            <p v-else-if="pair" class="lead">前排持斧，后排投掷。打中投掷手的持械手两次，他会近身。</p>
            <p v-else-if="reading" class="lead">随机韧性 · 举斧时打手或打膝，观察下一步动作。</p>
            <p v-else class="lead">{{ night ? '左枪右刀，举斧时射击持械手，打断劈砍。' : '左手一发在膛，右手一把短刀。' }}</p>
            <div class="kit" aria-label="枪械配件">
              <button v-for="(item,id) in rigs" :key="id" type="button"
                :data-testid="'rig-' + id" :aria-pressed="trial.rig === id"
                @click="trial.rig = id">{{ item.title }}</button>
            </div>
            <p v-if="paper" class="tip">先按 R 换弹。打膝、追踢、补刀可练三轮，留一枪点睛。</p>
            <p v-else class="tip">{{ night && !pair && trial.rig === 'disrupt_core'
              ? '举斧时打断攻击，返还两发子弹。' : rigs[trial.rig].hint }}</p>
            <dl>
              <div><dt>右键 + 左键</dt><dd>举枪射击　<kbd>R</kbd> 换弹</dd></div>
              <div v-if="trial.focus"><dt>{{ night ? '举稳后按住 X' : '长按 X' }}</dt><dd>慢瞄　<kbd>1</kbd> {{ paper ? '眼' : '头' }}　<kbd>2</kbd> 手　<kbd>3</kbd> 胸　<kbd>4</kbd> 腿</dd></div>
              <div v-else><dt>常速</dt><dd>移动鼠标，将准星对准部位</dd></div>
              <div v-if="paper"><dt>空格 / S</dt><dd>左手离地时格挡，或后撤躲开横扫</dd></div>
              <div v-else><dt>空格</dt><dd>举刀防御，斧刃闪光时按下可精防</dd></div>
              <div><dt>V / F</dt><dd>短刺 / 近身追踢，倒地后再按 F</dd></div>
              <div v-if="paper"><dt>E 蹲下</dt><dd>可躲扑抓，躲不开贴地横扫</dd></div>
              <div v-else><dt>E 蹲下</dt><dd>{{ night && !pair ? '躲开扑抓，被抓后连按 F' : '躲开扑抓或飞斧，被抓后连按 F' }}</dd></div>
            </dl>
            <div v-if="paper" class="endings" aria-label="点睛击杀后">
              <span>点睛击杀后</span>
              <button v-for="(name,id) in scene?.modes" :key="id" type="button"
                :data-testid="'mutation-' + id" :aria-pressed="mutation === id" @click="mutation = id">{{ name }}</button>
            </div>
            <div class="options">
              <button v-if="!reading" type="button" data-testid="weak" :aria-pressed="trial.weakened" @click="trial.weakened=!trial.weakened">
                {{ trial.weakened ? '伤腿斧手' : '满韧斧手' }}</button>
              <button v-if="!night" type="button" data-testid="pressure" :aria-pressed="trial.pressure" @click="trial.pressure=!trial.pressure">
                {{ trial.pressure ? '加投掷手' : '单人迎战' }}</button>
              <button type="button" data-testid="focus" :aria-pressed="trial.focus" @click="trial.focus=!trial.focus">
                {{ trial.focus ? '专注可用' : '全程常速' }}</button>
              <button type="button" data-testid="motion" :aria-pressed="reduced" @click="reduced=!reduced">
                {{ reduced ? '低动态' : '默认动态' }}</button>
              <button v-if="!reading" type="button" data-testid="hints" :aria-pressed="blind" @click="blind=!blind">
                {{ blind ? '隐藏结果' : '显示提示' }}</button>
              <button v-if="night && !pair && !paper" type="button" data-testid="read" :aria-pressed="reading"
                @click="reading = !reading; if (reading) redraw()">读招盲测</button>
              <a v-if="night && !reading && !paper" class="swap-count" data-testid="night-count" :href="swapCount()">
                {{ pair ? '返回单挑' : '双敌实战' }} ↗</a>
              <a v-if="dev && (paper || (!night && !trial.pressure))" class="swap-count"
                data-testid="paper-compare" :href="paperComparison()">{{ flat ? '3D 拾荒者' : '2D 拾荒者' }} ↗</a>
              <a v-if="night && !pair && !reading && !flat" class="swap-count" data-testid="night-actor" :href="swapActor()">
                {{ paper ? '原版夜班斧手' : '持斧拾荒者' }} ↗</a>
            </div>
          </template>
          <template v-else>
            <h1>{{ combat.outcome === 'victory' ? '清场完成' : '行动失败' }}</h1>
            <p v-if="paper" class="tip" data-testid="paper-result">{{ combat.enemies[0].revival?.eye ?
              (combat.enemies[0].revival?.eye === 'left' ? '左眼点睛' : '右眼点睛') : '双眼留白' }}　·　
              {{ combat.enemies[0].revival?.willRise ? '已异变' : '未异变' }}</p>
            <p v-if="reading" class="tip">本轮为{{ drawnWeak ? '伤腿' : '满韧' }}斧手</p>
            <p class="lead">{{ rigs[trial.rig].title }}　/　{{ (combat.elapsedMs / 1000).toFixed(1) }} 秒</p>
            <dl data-testid="anatomy-result">
              <div><dt>生命</dt><dd>{{ Math.max(0, Math.ceil(combat.hp)) }}</dd></div>
              <div><dt>弹匣 / 备弹</dt><dd>{{ combat.activeAmmo?.mag }} / {{ combat.activeAmmo?.reserve }}</dd></div>
              <div><dt>刀耐久</dt><dd>{{ combat.knife }}</dd></div>
              <div><dt>打断 / 精防</dt><dd>{{ combat.stats.interrupts }} / {{ combat.stats.parries }}</dd></div>
            </dl>
          </template>
          <footer>
            <button type="button" class="go" data-testid="capture-mouse" :disabled="mode === 'requesting'"
              @click="result ? (retry(), capture()) : capture()">
              {{ result ? '再战一次' : '进入战斗' }}
              <svg viewBox="0 0 48 20" aria-hidden="true"><path d="M1 10h43M34 1l11 9-11 9"/></svg>
            </button>
            <button v-if="result" type="button" @click="retry">调整配装</button>
            <button v-if="result && reading" type="button" @click="redraw">重新抽取</button>
            <a v-if="!result" :href="link(true)" data-testid="anatomy-return">原版货梯</a>
            <a v-if="dev" :href="compare()" data-testid="night-compare">{{ night ? '原版枪刀' : '3D 夜班' }}</a>
            <button type="button" @click="$emit('exit')">返回菜单</button>
          </footer>
          <small v-if="reading">WASD 移动　·　Q 回正　·　T 重试同一轮　·　Esc 暂停核对</small>
          <small v-else>WASD 移动　·　Q 回正　·　T 重开　·　Esc 释放鼠标</small>
        </section>
        <component :is="scene.review" v-if="scene?.review && (result || (mode === 'lost' && !hidden))"
          :combat="combat" />
      </div>
    </template>
  </SpectrumRunView>
  <div v-else class="briefing paused"><section>
    <p>{{ failed ? (night && !flat ? '3D 场景不可用，请检查 WebGL 与硬件加速' : '货梯素材载入失败') : '正在进入 04 号货梯…' }}</p>
    <a v-if="failed && paper && !flat" :href="paperComparison()">改用 2D 拾荒者</a>
    <a v-if="failed && night" :href="compare()">返回原版枪刀</a>
    <button v-if="failed" class="go" type="button" @click="load">重新载入</button>
  </section></div>
</template>

<style scoped>
.briefing {
  position:absolute; inset:0; z-index:46; display:flex; align-items:center; overflow:auto;
  background:linear-gradient(90deg,#001115fc 0%,#021317eb 24%,#04151899 43%,transparent 68%),#031417 var(--poster) center/cover;
  font:600 clamp(13px,min(1.38vw,2.43vh),27px)/1.45 "Microsoft YaHei",sans-serif; color:#f7ecd3;
  cursor:default; text-align:left; letter-spacing:.028em;
}
.paused { background:#031013e8; }
section { margin:auto 0; padding:1.4em 2em 1.4em 5.7vw; }
header,footer,.kit,.options,dl div,.go { display:flex; align-items:center; }
header { font-size:.86em; gap:.9em; letter-spacing:.16em; color:#ebdab8; }
header span { color:#608784; }
header i { width:2.8em; height:1.05em; transform:skew(-25deg); background:repeating-linear-gradient(90deg,#ffb12e 0 23%,transparent 23% 34%); }
h1 { font-size:4.5em; line-height:1.2; letter-spacing:-.06em; font-weight:1000; margin:.18em 0 .05em; transform:skew(-7deg); }
p { margin:0; }
.lead { margin-bottom:1.35em; font-weight:500; color:#dfd8c7; font-size:1.04em; }
button, a { color:inherit; cursor:pointer; font:inherit; letter-spacing:inherit; padding:0; background:none; border:0; text-decoration:none; }
a:hover,button:hover { color:#ffc75e; }
a:focus-visible,button:focus-visible { outline:2px solid #ffc75e; outline-offset:3px; }
.kit { gap:.38em; }
.kit button { border-bottom:2px solid #70868480; background:#22333399; padding:.46em 1.16em; color:#c8d3c8; }
.kit button[aria-pressed=true],.kit button:hover { background:#69461d77; color:#ffc252; border-color:#ffb22c; }
.tip { font-size:.92em; margin:.75em 0 1.3em; color:#ffca7c; }
dl { margin:0 0 1.2em; padding:0; font-size:.94em; }
dl div { min-height:2.05em; }
dt { width:7.6em; color:#9ac9c4; }
dd { margin:0; }
kbd { font:700 .95em Consolas,monospace; color:#ffca76; }
.options { gap:1.24em; font-size:.86em; flex-wrap:wrap; }
.options button { padding:.3em 0; }
.options button::before { content:''; display:inline-block; width:.57em; height:.57em; margin-right:.45em; border:1px solid #94aaa7; transform:skew(-12deg); }
.options button[aria-pressed=true]::before { background:#ffb22c; border-color:#ffb22c; }
footer { gap:1.65em; margin:1.45em 0 .78em; color:#ded7c9; }
.go { padding:.62em 1.45em; gap:1.3em; font-size:1.15em; font-weight:900; background:#ffb32e; color:#0c191b; clip-path:polygon(5% 0,100% 0,95% 100%,0 100%); }
.go:hover { background:#ffd077; color:#091617; }
svg { width:2.2em; fill:none; stroke:currentColor; stroke-width:2.5; }
small { color:#a6b7b4; font-size:.8em; }
@media (max-aspect-ratio: 5/4) {
  .briefing { background-position:60% center; background-color:#06151a; background-blend-mode:normal,soft-light; }
  section { padding:1.2em 5vw; }
  .options,footer { gap:.9em; }
  .go { gap:.6em; padding:.62em 1em; }
}
</style>
