<script setup lang="ts">
import { ref, shallowRef, onUpdated, onMounted, onUnmounted } from 'vue';
import BeltPanel from '../../../packages/modules/depth-combat/components/BeltPanel.vue';
import CaseCanvas from '../../../packages/shared/case/components/CaseCanvas.vue';
import type { CaseInstance } from '../../../packages/shared/case/engine/case-board';
import type { GridCaseCatalog, DepthEncounterDef } from '../../../packages/schema/index';
import { Run, seeds } from './run';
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
function depart() {
  const r = run.value;
  if (
    !practice &&
    r.board.tray.length &&
    !confirm(
      '离开将放弃托盘里的物品：' +
        r.board.tray.map((i) => r.board.getDef(i)?.name).join('、') +
        '。确认出战？',
    )
  )
    return;
  r.start();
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
  hint.value = '点绿色位置确认，红色表示放不下。取消不扣材料。';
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
const host = window as unknown as Record<string, unknown>;
function campState() {
  const r = run.value;
  return JSON.stringify({
    phase: r.phase,
    seed: r.seed,
    stage: r.stage?.name,
    hp: r.load.hp,
    ammo: practice ? r.load.ammo : r.ammo,
    knife: r.load.knife,
    board: r.board.placed,
    tray: r.board.tray,
    choices: r.phase === 'loot' ? r.choices.map((c) => c.title) : [],
    reports: r.reports,
  });
}
function showCamp() {
  if (run.value.phase !== 'fight') host.render_game_to_text = campState;
}
onMounted(() => {
  window.addEventListener('keydown', key);
  showCamp();
});
onUpdated(showCamp);
onUnmounted(() => {
  if (host.render_game_to_text === campState) delete host.render_game_to_text;
});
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
    :breakdown="!practice"
    debug
    @finish="
      run.finish($event);
      rev++;
    "
  >
    <button @click="retry">同种重开</button>
  </BeltPanel>
  <div v-else class="camp" :data-frame="rev">
    <section>
      <header>
        <span
          >封 锁 线　 /　{{ practice ? '混合战练习 · 初始装备 + 机芯' : '分支生存　·　三战' }}</span
        ><span
          >种子 {{ run.seed }}　<button
            v-if="!practice && (!run.reports.length || run.phase === 'end')"
            @click="restart(seeds[(seeds.indexOf(run.seed) + 1) % seeds.length])"
          >
            换种子
          </button>
          <button @click="retry">同种重开</button></span
        >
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
              ? run.reports.length === 1
                ? '选择下一条路线'
                : '途中事件 · 选择补给'
              : '整备　/　' + run.stage.name.split('　')[1]
        }}
      </h1>
      <nav v-if="!practice" class="route">
        <span
          v-for="(node, i) in [
            '近敌战',
            run.selected?.title ?? '机修间 ／ 医务室',
            (run.reports.length === 2 && run.phase === 'prep') || run.reports.length === 3
              ? run.loot
              : '资源事件',
            '交叉火力',
          ]"
          :key="i"
          :class="{
            current:
              i ===
              (run.reports.length === 0
                ? 0
                : run.reports.length === 1
                  ? 1
                  : run.phase === 'loot'
                    ? 2
                    : 3),
          }"
        >
          <small>0{{ i + 1 }}</small
          >　{{ node }}
        </span>
      </nav>
      <div class="status">
        生命 <b>{{ run.load.hp }}</b
        >　手枪弹 <b>{{ practice ? run.load.ammo.pistol : run.ammo.pistol }}</b
        >　霰弹 <b>{{ practice ? run.load.ammo.shotgun : run.ammo.shotgun }}</b
        >　刀具 {{ run.load.knife }}　草药 {{ run.available('green_herb').length }}　护盾
        {{ run.available('shield').length }}　机芯 {{ run.available('core').length }}
      </div>
      <template v-if="run.phase === 'loot'">
        <p>
          刚结束的战斗损失 {{ run.reports.at(-1)?.hurt }} 生命。{{
            run.selected
              ? '已夺取 ' + run.selected.title + ' 补给，选择事件后一起放入箱中。'
              : '选择一次遭遇，胜利后领取奖励。'
          }}
        </p>
        <div class="choices">
          <button
            v-for="(s, i) in run.choices"
            :key="s.title"
            :disabled="!run.canTake(s)"
            @click="
              run.take(i);
              cancel();
            "
          >
            <strong>{{ s.title }}</strong
            >{{ s.detail }}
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
          <p>
            托盘 · {{ practice ? '不生效' : '出战将放弃以下物品' }}　{{
              run.board.tray.length ? '' : '空'
            }}
          </p>
          <button
            v-for="i in run.board.tray"
            :key="i.uid"
            :disabled="!!pick"
            @click="pickup(i, 'tray')"
          >
            {{ run.board.getDef(i)?.name }} {{ i.count ? '×' + i.count : '' }}
          </button>
        </div>
        <div>
          <h3>合成　/　只消耗箱内材料</h3>
          <button
            v-for="r in catalog.recipes"
            :key="r.id"
            class="recipe"
            :disabled="!!pick || !r.ingredients.every((id) => run.available(id).length)"
            @click="craft(r.id)"
          >
            <b>{{ r.label }}</b
            >　{{
              r.id === 'mixed_herb'
                ? '红草＋绿草 · 回满生命'
                : r.id === 'shield'
                  ? '机芯 · 挡一次飞斧'
                  : '机芯 · ★ 指向手枪，间隔 1.2 秒'
            }}
          </button>
          <p>
            配件的 ★ 指向武器才生效。精准机芯强化五米内爆头，截击机芯强化打手打断。{{
              practice ? '' : '手枪弹每格 8 发，霰弹每格 3 发。'
            }}
          </p>
          <button
            v-for="id in ['green_herb', 'mixed_herb']"
            :key="id"
            :disabled="!!pick || run.load.hp >= 100 || !run.available(id).length"
            @click="
              run.heal(id);
              cancel('已使用草药');
            "
          >
            {{ id === 'green_herb' ? '绿草 +30' : '混合草药 · 回满' }}
          </button>
          <p class="hint">
            {{
              hint ||
              run.emergency ||
              (!run.canStart
                ? '请装入可用武器和对应弹药'
                : run.board.tray.length
                  ? '配件可从托盘移入箱内，出战后无法取回。'
                  : '已就绪')
            }}
          </p>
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
          <button class="go" :disabled="!!pick || !run.canStart" @click="depart">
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
          <p>
            行动 {{ s.actions }}　配件触发 {{ s.triggers }}　完美弹反 {{ s.parries }}　处决
            {{ s.executions }}　{{ s.injuries.join(' / ') || '无伤' }}
          </p>
          <small>路线 {{ s.loot || '初始装备' }}　/　合成 {{ s.made.join('、') || '无' }}</small>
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
.route {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}
.route span {
  flex: 1;
  padding: 10px;
  background: #17272a;
  color: #a0b9b6;
  border-top: 2px solid #395054;
}
.route .current {
  color: #ffdea0;
  background: #383329;
  border-color: #e4bb6e;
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
