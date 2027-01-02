<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue';
import SpectrumRunView from '../../../packages/modules/depth-combat/components/fps/SpectrumRunView.vue';
import { loadSectorArt } from './art';
import { loadHands } from './hands';
import { UNARMED_DISPLAY, UNARMED_ENEMY_SPEC, unarmedEncounter, unarmedStats } from './unarmed';

defineEmits<{ exit: [] }>();
const params = new URLSearchParams(location.search);
const reduced = ref(params.get('motion') === 'low');
const blind = ref(params.get('hints') === '0');
const session = computed(() => JSON.stringify([reduced.value, blind.value]));

function link(original = false) {
  const url = new URL(location.href);
  for (const key of ['motion', 'hints', 'hands', 'hud', 'duel3d', 'impact', 'sprite', 'mutation']) {
    url.searchParams.delete(key);
  }
  if (original) url.searchParams.delete('foe');
  else {
    url.searchParams.set('foe', 'unarmed');
    if (reduced.value) url.searchParams.set('motion', 'low');
    if (blind.value) url.searchParams.set('hints', '0');
  }
  return url.href;
}

watch(session, () => history.replaceState(null, '', link()));

async function preload() {
  const [art, visorHands] = await Promise.all([loadSectorArt(true), loadHands()]);
  return { ...art, visorHands };
}

const scene = shallowRef<Awaited<ReturnType<typeof preload>>>();
const failed = ref(false);
const presentation = computed(
  () =>
    scene.value && {
      ...scene.value,
      ...unarmedEncounter(),
      reducedMotion: reduced.value,
      hideResultHints: blind.value,
    },
);

async function load() {
  failed.value = false;
  try {
    scene.value = await preload();
  } catch (err) {
    failed.value = true;
    console.error(err);
  }
}
onMounted(load);
</script>

<template>
  <SpectrumRunView
    v-if="presentation && !failed"
    :key="session"
    standalone
    drill
    render-style="realistic"
    :presentation="presentation"
    @exit-title="$emit('exit')"
  >
    <template #drill-overlay="{ mode, capture, result, retry, combat }">
      <div
        v-if="result || mode === 'idle' || mode === 'requesting' || mode === 'lost'"
        class="briefing"
        :class="{ paused: mode === 'lost' && !result }"
        @mousedown.stop
        @pointerdown.stop
      >
        <section v-if="mode === 'lost' && !result" class="pause">
          <small>鼠标已释放</small>
          <h1>暂停交锋</h1>
          <p>左键轻拳牵制（{{ UNARMED_DISPLAY.fistDamage }} 伤）　右键蓄力重拳削韧破防（{{ UNARMED_DISPLAY.heavyDamage }} 伤 / {{ UNARMED_DISPLAY.heavyStance }} 削韧）　空格精防（260ms）　F 追踢 / 踩踏处决　E 蹲避扑抓</p>
          <p class="tip">
            当前：精防 {{ unarmedStats(combat).parries }} 次 · 普通格挡 {{ unarmedStats(combat).blocks }} 次 · 未防挨打
            {{ unarmedStats(combat).directHits }} 次（精防率 {{ unarmedStats(combat).parryRate }}%）
          </p>
          <footer>
            <button type="button" class="go" data-testid="capture-mouse" @click="capture">继续战斗</button>
            <button type="button" @click="retry">重新开始</button>
            <button type="button" @click="$emit('exit')">返回菜单</button>
          </footer>
        </section>

        <section v-else>
          <header><i></i>封锁异域 <span>/</span> 04 号货梯 <span>/</span> S15 空手实战</header>
          <template v-if="!result">
            <h1>空手迎敌</h1>
            <p class="lead">默认双拳出战，无武器、无弹药。空手伤害极低且防御仍掉血，靠高频精防与踩踏处决取胜。</p>
            <dl>
              <div>
                <dt>空手进攻</dt>
                <dd>
                  <kbd>左键</kbd> 轻拳（{{ UNARMED_DISPLAY.fistDamage }} 伤、22 体力，左右拳随机；不破防，有概率牵制敌人取消攻击转为架防）·
                  <kbd>右键蓄力</kbd> 重拳（{{ UNARMED_DISPLAY.heavyDamage }} 伤、34–48 体力，每次削韧
                  {{ UNARMED_DISPLAY.heavyStance }}，累计击空 55 架势才破防）· <kbd>F</kbd> 精防追踢（{{
                    UNARMED_DISPLAY.kickDamage
                  }}
                  伤）→ 倒地再按 <kbd>F</kbd> 踩踏处决（{{ UNARMED_DISPLAY.stompDamage }} 伤）
                </dd>
              </div>
              <div>
                <dt>防御代价</dt>
                <dd>
                  <kbd>空格</kbd> 见斧刃闪光精防（−{{ UNARMED_DISPLAY.parryChip }} 震伤，开反踢）· 提前普通格挡（−{{
                    UNARMED_DISPLAY.blockChip
                  }}
                  残伤）· 未防挨打（−{{ UNARMED_DISPLAY.hitDamage }}）
                </dd>
              </div>
              <div>
                <dt>1v1 达标线</dt>
                <dd>
                  初始持斧者 {{ UNARMED_ENEMY_SPEC.maxHp }} 生命（约 8 轮弹反处决）· 需精防 ≥80% 且至多挨打 3
                  次（第 4 次必败）· 扑抓按 <kbd>E</kbd> 蹲避
                </dd>
              </div>
            </dl>
            <div class="options">
              <button
                type="button"
                data-testid="unarmed-motion"
                :aria-pressed="reduced"
                @click="reduced = !reduced"
              >
                {{ reduced ? '低动态' : '默认动态' }}
              </button>
              <button type="button" data-testid="unarmed-hints" :aria-pressed="blind" @click="blind = !blind">
                {{ blind ? '隐藏结果' : '显示提示' }}
              </button>
            </div>
          </template>

          <template v-else>
            <h1>{{ combat.outcome === 'victory' ? '空手制胜' : '行动失败' }}</h1>
            <p class="tip" data-testid="unarmed-verdict">
              {{
                unarmedStats(combat).meetsTarget
                  ? '达成设计目标：精防 ≥80% 且未防受击 ≤3 次'
                  : combat.outcome === 'victory'
                    ? '已击败敌人（可继续对照 80% 精防与 ≤3 次受击）'
                    : '受击或硬挡残伤累计耗尽生命，请卡准 260ms 精防窗口'
              }}
            </p>
            <dl data-testid="unarmed-result">
              <div>
                <dt>剩余生命</dt>
                <dd>{{ unarmedStats(combat).hpLeft }} / 100</dd>
              </div>
              <div>
                <dt>精防率</dt>
                <dd>
                  {{ unarmedStats(combat).parryRate }}%（精防 {{ unarmedStats(combat).parries }} / 格挡
                  {{ unarmedStats(combat).blocks }} / 挨打 {{ unarmedStats(combat).directHits }}）
                </dd>
              </div>
              <div>
                <dt>处决 / 耗时</dt>
                <dd>{{ unarmedStats(combat).executions }} 次　/　{{ (combat.elapsedMs / 1000).toFixed(1) }} 秒</dd>
              </div>
            </dl>
          </template>

          <footer>
            <button
              type="button"
              class="go"
              data-testid="capture-mouse"
              :disabled="mode === 'requesting'"
              @click="result ? (retry(), capture()) : capture()"
            >
              {{ result ? '再战一次' : '进入空手实战' }}
              <svg viewBox="0 0 48 20" aria-hidden="true"><path d="M1 10h43M34 1l11 9-11 9" /></svg>
            </button>
            <a v-if="!result" :href="link(true)" data-testid="unarmed-return">原版货梯</a>
            <button type="button" @click="$emit('exit')">返回菜单</button>
          </footer>
          <small>WASD 移动 · Shift 闪避 · Q 回正 · T 重开 · Esc 释放鼠标</small>
        </section>
      </div>
    </template>
  </SpectrumRunView>
  <div v-else class="briefing paused">
    <section>
      <p>{{ failed ? '空手演练素材载入失败' : '正在进入 04 号货梯（空手 1v1）…' }}</p>
      <button v-if="failed" class="go" type="button" @click="load">重新载入</button>
    </section>
  </div>
</template>

<style scoped>
.briefing {
  position: absolute;
  inset: 0;
  z-index: 46;
  display: flex;
  align-items: center;
  overflow: auto;
  background: linear-gradient(90deg, #001115fc 0%, #021317eb 28%, #041518b8 55%, transparent 82%),
    #031417 var(--poster) center/cover;
  font: 600 clamp(13px, min(1.38vw, 2.43vh), 25px) / 1.48 'Microsoft YaHei', sans-serif;
  color: #f7ecd3;
  cursor: default;
  text-align: left;
  letter-spacing: 0.025em;
}
.paused {
  background: #031013e8;
}
section {
  margin: auto 0;
  padding: 1.4em 2em 1.4em 5.7vw;
  max-width: 52em;
}
header,
footer,
.options,
dl div,
.go {
  display: flex;
  align-items: center;
}
header {
  font-size: 0.86em;
  gap: 0.9em;
  letter-spacing: 0.16em;
  color: #ebdab8;
}
header span {
  color: #608784;
}
header i {
  width: 2.8em;
  height: 1.05em;
  transform: skew(-25deg);
  background: repeating-linear-gradient(90deg, #ffb12e 0 23%, transparent 23% 34%);
}
h1 {
  font-size: 4.1em;
  line-height: 1.15;
  letter-spacing: -0.05em;
  font-weight: 1000;
  margin: 0.18em 0 0.08em;
  transform: skew(-7deg);
}
p {
  margin: 0;
}
.lead {
  margin-bottom: 1.1em;
  font-weight: 500;
  color: #dfd8c7;
  font-size: 1.02em;
}
button,
a {
  color: inherit;
  cursor: pointer;
  font: inherit;
  letter-spacing: inherit;
  padding: 0;
  background: none;
  border: 0;
  text-decoration: none;
}
a:hover,
button:hover {
  color: #ffc75e;
}
.tip {
  font-size: 0.94em;
  margin: 0.7em 0 1.2em;
  color: #ffca7c;
}
dl {
  margin: 0 0 1.15em;
  padding: 0;
  font-size: 0.92em;
}
dl div {
  min-height: 2.1em;
  align-items: baseline;
  margin-bottom: 0.35em;
}
dt {
  width: 6.8em;
  flex: 0 0 auto;
  color: #9ac9c4;
}
dd {
  margin: 0;
}
kbd {
  font: 700 0.95em Consolas, monospace;
  color: #ffca76;
}
.options {
  gap: 1.24em;
  font-size: 0.86em;
  flex-wrap: wrap;
}
.options button {
  padding: 0.3em 0;
}
.options button::before {
  content: '';
  display: inline-block;
  width: 0.57em;
  height: 0.57em;
  margin-right: 0.45em;
  border: 1px solid #94aaa7;
  transform: skew(-12deg);
}
.options button[aria-pressed='true']::before {
  background: #ffb22c;
  border-color: #ffb22c;
}
footer {
  gap: 1.65em;
  margin: 1.35em 0 0.75em;
  color: #ded7c9;
}
.go {
  padding: 0.62em 1.45em;
  gap: 1.2em;
  font-size: 1.12em;
  font-weight: 900;
  background: #ffb32e;
  color: #0c191b;
  clip-path: polygon(5% 0, 100% 0, 95% 100%, 0 100%);
}
.go:hover {
  background: #ffd077;
  color: #091617;
}
svg {
  width: 2.2em;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.5;
}
small {
  color: #a6b7b4;
  font-size: 0.8em;
}
</style>
