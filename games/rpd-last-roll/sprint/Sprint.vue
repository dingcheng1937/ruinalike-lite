<script setup lang="ts">
import { ref, shallowRef, onMounted, onUnmounted } from 'vue';
import BeltPanel from '../../../packages/modules/depth-combat/components/BeltPanel.vue';
import CaseCanvas from '../../../packages/shared/case/components/CaseCanvas.vue';
import type { CaseInstance } from '../../../packages/shared/case/engine/case-board';
import type { GridCaseCatalog, DepthEncounterDef } from '../../../packages/schema/index';
import { Run, rewards, seeds } from './run';
const props = defineProps<{ catalog: GridCaseCatalog; waves: DepthEncounterDef[] }>();
const practice = !!document.querySelector('meta[name="mixed-practice"]');
const run = shallowRef(new Run(props.catalog, props.waves, seeds[0], practice));
const rev = ref(0),
  game = ref(0),
  hint = ref(''),
  hover = ref('');
const pick = ref<{
  mode: 'craft' | 'board' | 'tray';
  uid: string;
  itemId: string;
  rotation: number;
} | null>(null);
function cancel(message = '') {
  run.value.cancel();
  pick.value = null;
  hint.value = message;
  rev.value++;
}
function restart(seed: number) {
  run.value = new Run(props.catalog, props.waves, seed, practice);
  game.value++;
  cancel();
}
function retry() {
  const r = run.value;
  if (r.phase === 'fight' && !r.fight.paused) r.fight.toggle();
  rev.value++;
  if (
    r.phase === 'end' ||
    (!r.reports.length && !r.fight?.started) ||
    confirm('放弃当前进度，用相同种子重开？')
  )
    restart(r.seed);
}
function craft(id: string) {
  const reason = run.value.begin(id);
  if (reason) return cancel(reason);
  pick.value = { mode: 'craft', uid: '', itemId: id, rotation: 0 };
  hint.value = '点绿色位置确认，红色表示放不下。取消不扣机芯。';
  rev.value++;
}
function pickup(i: CaseInstance, mode: 'board' | 'tray') {
  if (pick.value) return;
  pick.value = { mode, itemId: i.id, uid: i.uid, rotation: i.rotation };
  hint.value = '';
}
function rotate() {
  if (pick.value) pick.value.rotation = (pick.value.rotation + 1) % 4;
}
function place(x: number, y: number) {
  const p = pick.value,
    r = run.value,
    b = r.board;
  if (!p) return;
  const ok =
    p.mode === 'craft'
      ? r.commit(x, y, p.rotation)
      : p.mode === 'board'
        ? b.moveOnBoard(p.uid, x, y, p.rotation).ok
        : b.placeFromTray(p.uid, x, y, p.rotation).ok;
  if (ok) cancel('已放置 ' + b.getDef(p.itemId)!.name);
  else hint.value = '空间不足或重叠，未消耗。换位置或取消。';
}
function key(e: KeyboardEvent) {
  if (e.repeat && (e.code === 'Enter' || e.code === 'Space')) e.preventDefault();
  if (e.repeat || run.value.phase !== 'prep') return;
  if (e.key === 'Escape') cancel();
  if (e.code === 'KeyR') rotate();
}
onMounted(() => window.addEventListener('keydown', key));
onUnmounted(() => window.removeEventListener('keydown', key));
</script>
<template>
  <BeltPanel
    :data-revision="rev"
    v-if="run.phase === 'fight'"
    :key="game + '-' + run.reports.length"
    :session="run.fight"
    :catalog="catalog"
    :enc="run.stage"
    debug
    @finish="
      run.finish($event);
      rev++;
    "
  >
    <button
      v-if="!practice && !run.reports.length && !run.fight.started"
      @click="restart(seeds[(seeds.indexOf(run.seed) + 1) % seeds.length])"
    >
      换种子
    </button>
    <button @click="retry">同种重开</button>
  </BeltPanel>
  <div v-else class="camp" :data-frame="rev">
    <section>
      <header>
        <span>封 锁 线　 /　{{ practice ? '混合战练习 · 初始装备 + 机芯' : '03' }}</span
        ><span>种子 {{ run.seed }}　 <button @click="retry">同种重开</button></span>
      </header>
      <h1>
        {{
          run.phase === 'end'
            ? run.load.hp
              ? practice
                ? '练习完成'
                : '三战通关'
              : practice
                ? '练习战败'
                : '战败 · 第 ' + run.reports.length + ' 战'
            : run.phase === 'loot'
              ? '战利品 · 三选一'
              : '整备　/　' + run.stage.name.split('　')[1]
        }}
      </h1>
      <div class="status">
        生命 <b>{{ run.load.hp }}</b
        >　手枪弹 <b>{{ run.load.ammo.pistol }}</b
        >　霰弹 <b>{{ run.load.ammo.shotgun }}</b
        >　刀具 {{ run.load.knife }}　草药 {{ run.count('green_herb') }}　护盾
        {{ run.count('shield') }}　机芯 {{ run.count('core') }}
      </div>
      <template v-if="run.phase === 'loot'">
        <p>刚结束的战斗损失 {{ run.reports.at(-1)?.hurt }} 生命。选取一件补给后进入整备。</p>
        <div class="choices">
          <button
            v-for="(s, i) in rewards"
            :key="s"
            @click="
              run.take(i);
              cancel();
            "
          >
            <strong>{{ s }}</strong
            >{{ ['可制护盾或装弹器', '立刻加入余弹', '整备时使用，恢复 30 生命'][i] }}
          </button>
        </div>
      </template>
      <div v-else-if="run.phase === 'prep'" class="layout">
        <div>
          <h3>手提箱　/　全部已解锁格生效</h3>
          <CaseCanvas
            :board="run.preview ?? run.board"
            :revision="rev"
            :selected-uid="pick?.uid ?? null"
            :picking="pick"
            belt
            @hover-item="hover = $event?.id ?? ''"
            @pick-board-item="pickup($event, 'board')"
            @place-at="place"
            @cancel-pick="cancel()"
            @rotate-request="rotate"
          />
          <p>
            {{
              run.board.getDef(pick?.itemId || hover)?.description ||
              '点物品再点空格摆放，右键或 R 旋转，Esc 取消。'
            }}
          </p>
          <button :disabled="!pick" @click="rotate">旋转</button>
          <button
            :disabled="pick?.mode !== 'board'"
            @click="
              run.board.moveToTray(pick!.uid);
              cancel();
            "
          >
            移入托盘
          </button>
          <button :disabled="!pick" @click="cancel()">取消</button>
          <p>托盘 · 不生效　{{ run.board.tray.length ? '' : '空' }}</p>
          <button
            v-for="i in run.board.tray"
            :key="i.uid"
            :disabled="!!pick"
            @click="pickup(i, 'tray')"
          >
            {{ run.board.getDef(i)?.name }}
          </button>
        </div>
        <div>
          <h3>合成　/　每件消耗 1 机芯</h3>
          <button
            v-for="r in catalog.recipes"
            :key="r.id"
            class="recipe"
            :disabled="!!pick || !run.board.placed.some((i) => i.id === 'core')"
            @click="craft(r.id)"
          >
            <b>{{ r.label }}</b
            >　{{ r.id === 'shield' ? '占两格，挡一次飞斧' : '占一格，★ 指向手枪，冷却 1.2 秒' }}
          </button>
          <p>
            {{
              practice
                ? '练打断：合成装弹器放在手枪左侧，选 0.25×，飞斧蓄力时按 Q。'
                : '建议放在手枪左边的空格。机芯和草药需先移出托盘。'
            }}
          </p>
          <button
            :disabled="!!pick || run.load.hp >= 100 || !run.available('green_herb').length"
            @click="
              run.heal();
              cancel('已使用草药');
            "
          >
            用药 +30
          </button>
          <p class="hint">{{ hint }}</p>
          <b
            >出战 · 护盾 {{ run.available('shield').length }}　草药
            {{ run.available('green_herb').length }}　<br />{{
              run.guns
                .map(
                  (g) =>
                    g.name +
                    (g.linked ? ' ★' : '') +
                    ' ' +
                    g.cooldown / 1000 +
                    's · ' +
                    g.cost +
                    '点',
                )
                .join('　') || '请先装入武器'
            }}</b
          >
          <button
            class="go"
            :disabled="!!pick || !run.guns.length"
            @click="
              run.start();
              rev++;
            "
          >
            {{ practice ? '进入混合战' : '进入第 ' + (run.reports.length + 1) + ' 战' }}　→
          </button>
        </div>
      </div>
      <template v-else>
        <article v-for="s in run.reports" :key="s.name">
          <strong>{{ s.name.split('　')[1] }}　 ·　余命 {{ s.hp }}</strong
          ><b>{{ s.reason || '清场' }}</b>
          <p>
            受伤 {{ s.hurt }}　耗手枪弹 {{ s.pistol }}　耗霰弹 {{ s.shotgun }}　刀耗
            {{ s.knife }}　用药 {{ s.meds }}　挡击 {{ s.blocks }}　打断 {{ s.interrupts }}
          </p>
          <small
            >战前补给 {{ s.loot || '初始装备' }}　/　合成 {{ s.made.join('、') || '无' }}</small
          >
        </article>
        <button class="go" @click="retry">同种子再战　→</button>
      </template>
    </section>
  </div>
</template>
<style scoped>
.camp {
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: radial-gradient(ellipse at 20% 0%, #24383a, transparent 70%), #091114;
  color: #dce8e6;
  font:
    15px/1.6 system-ui,
    sans-serif;
}
section {
  width: min(94%, 990px);
  padding: 22px 0;
}
header,
.choices,
.layout {
  display: flex;
  gap: 20px;
  justify-content: space-between;
  align-items: center;
}
header {
  letter-spacing: 2px;
  color: #a3c6bf;
  border-bottom: 1px solid #476164;
  padding-bottom: 12px;
}
.layout {
  align-items: start;
  flex-wrap: wrap;
}
.layout > div {
  flex: 1;
  min-width: 340px;
}
.status,
article {
  padding: 14px 18px;
  background: #111f23;
  border-left: 3px solid #b39664;
  margin: 12px 0;
}
h1,
h3,
strong,
b {
  color: #efd299;
}
strong {
  font-size: 19px;
  margin-right: 26px;
}
p,
small {
  color: #aec2c3;
  margin: 10px 0;
}
button {
  background: #19292d;
  border: 1px solid #496266;
  color: inherit;
  font: inherit;
  border-radius: 4px;
  padding: 8px 14px;
  cursor: pointer;
  margin-right: 6px;
}
button:hover:enabled {
  border-color: #edc888;
  color: #ffe3ad;
  background: #403624;
}
button:disabled {
  opacity: 0.4;
  cursor: default;
}
.choices button {
  flex: 1;
  padding: 42px 8px;
}
.choices strong {
  display: block;
  margin: 0 0 18px;
}
.recipe,
.go {
  width: 100%;
  margin: 6px 0;
  padding: 14px;
  text-align: left;
}
.go {
  background: #e8c98e;
  color: #192224;
  font-weight: 700;
  text-align: center;
  margin-top: 10px;
}
.hint {
  color: #f1b282;
  min-height: 26px;
}
canvas {
  max-width: 100%;
  height: auto !important;
}
@media (max-height: 780px) {
  section {
    padding: 10px 0;
  }
  h1,
  h3 {
    margin: 8px 0;
  }
  .recipe,
  .go {
    padding: 10px;
  }
  .status {
    padding: 9px 14px;
  }
}
</style>
