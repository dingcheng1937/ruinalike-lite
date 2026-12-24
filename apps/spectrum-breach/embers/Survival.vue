<script setup>
import { ref, computed, nextTick, onBeforeUnmount } from 'vue';
import * as R from './run.ts';
import { startBattle } from './fight.js';
import { ITEM_ART } from '@modules/depth-combat/components/hud/combat-art/items.ts';
import art from '@combat-art';
const key = 'survival-demo-v3';
const s = ref(),
  page = ref('menu'),
  panel = ref('制作'),
  info = ref(''),
  selected = ref(''),
  paused = ref(false),
  help = ref(false),
  seed = ref(42),
  variant = ref('标准'),
  luck = ref('随机'),
  canvas = ref(),
  rotation = ref(0),
  confirm = ref(''),
  history = ref([]);
const saveData = ref(localStorage.getItem(key));
const img = {
  knife: ITEM_ART.knife,
  gun: ITEM_ART.pistol,
  ammo: ITEM_ART.ammo9mm,
  med: ITEM_ART.herbMixed,
  green: ITEM_ART.herbGreen,
  red: ITEM_ART.herbRed,
  iron: ITEM_ART.bladeSpare,
  mod: ITEM_ART.laserSight,
};
const paths = {
  bow: 'M8 53 Q47 47 53 8 L8 53 M10 10 L52 52 M51 44 L52 52 L44 51 M12 12 L12 20 M12 12 L20 12',
  cross: 'M8 15 Q31 28 56 15 L32 40 Z M29 23 L29 55 L35 55 L35 23 M32 9 V37 M28 14 L32 9 L36 14',
  knife: 'M9 51 L24 36 L30 42 L15 57 Z M22 31 L35 44 M26 34 L50 10 L58 7 L54 20 L33 40',
  gun: 'M7 16 H55 V27 H49 L54 49 H43 L37 30 H28 V26 H7 Z M27 29 V36 H38',
};
const controls = [
  ['W A S D', '前进、横移、后退。持续退过后线 5 秒撤离'],
  ['右键按住', '举起远程武器，松开取消瞄准'],
  ['左键', '射击或刀击。弓按住蓄力，松开发射'],
  ['1 / 2 / 3 / 4', '匕首、弓、弩、手枪。滚轮切换已装备武器'],
  ['V / R / H', '快刀、装填、使用装备栏中的药'],
  ['空格', '格挡。命中前 0.26 秒精防，持刀时接左键反刺'],
  ['E / F', '蹲避扑抓、飞斧。F 踢开失衡敌人或连按挣脱'],
  ['Tab / Esc', '暂停和查看操作。清场后 3 秒自动返回'],
];
const tabs = ['制作', '维修', '改装', '配件'];
const ids = computed(() => Object.keys(s.value.bag).filter((k) => s.value.bag[k]));
const count = computed(() => s.value.gear.reduce((sum, i) => sum + i.w * i.h, 0));
const label = (k) => (k === 'mod' ? R.modName(s.value) : R.upName(s.value, k));
const slot = (k) => R.slot(s.value, k);
const canEquip = (k) => R.weapons.includes(k) || R.limits[k] || k === 'mod';
const mix = ref('');
function pair(k) {
  const other = mix.value;
  mix.value = '';
  if (!other || other === k) return;
  const recipe = R.recipes.find((r) => r[1][other] && r[1][k] && R.canMake(s.value, r));
  if (recipe) build(recipe);
  else info.value = '这两件物品没有可用配方';
}
const loadout = computed(() => {
  const z = s.value,
    k = z.main;
  if (!slot(k)) return '未指定主手，点击「配装」快速装备';
  if (k === 'knife') return '普通攻击 ' + z.dur.knife + ' 次';
  const ammo =
    k === 'bow'
      ? slot('arrow')?.n || 0
      : k === 'cross'
        ? Number(!!z.loaded) + (slot('bolt')?.n || 0) + (slot('ap')?.n || 0)
        : z.mag + (slot('ammo')?.n || 0);
  return (
    '含备弹可射 ' +
    Math.min(ammo, z.dur[k] ?? Infinity) +
    ' 次' +
    (ammo > z.dur[k] ? ' · 耐久不足' : '')
  );
});
const amount = (k) => s.value.bag[k] || 0;
const canUse = (k) => R.ready(s.value, k);
const mat = (k) => (k === 'bow' ? 'rope' : 'iron');
const sub = (k) =>
  s.value.step === 4 && !s.value.sub && s.value.up?.slice(0, -1) === k && !amount(mat(k));
const scrapItem = { bow: '木板', knife: '铁片', cross: '弩机' };
const active = computed(() => R.weapons.filter((k) => slot(k)));
const status = (k) => {
  const z = s.value;
  if (k === 'gun') return z.mag + '/6 发';
  if (z.dur[k] != null)
    return z.dur[k]
      ? z.dur[k] + '/' + R.maxDur(z, k) + (k === 'cross' && z.loaded ? ' · 已装' : '')
      : '已损坏';
  if (k === 'mod') return R.linked(z) ? '已生效' : '未连接';
  return '×' + amount(k);
};
const tips = computed(() => {
  const z = s.value;
  if (z.evaded) return '撤退成功。残敌保留伤势，整备后可再次挑战。';
  if (z.step === 0) {
    if (!z.bag.knife) return '01 / 先用铁片和布条制作简易匕首。';
    if (!z.bag.bow) return '02 / 制作简易弓，学会在敌人靠近前出手。';
    if (!z.bag.arrow && z.bag.twig) return '03 / 一捆木条可制 4 支木箭。';
    if (!slot('bow') || !slot('arrow')) return '04 / 点「配装 · 弓」把弓、刀和箭放进装备栏。';
    return '右键举弓，按住左键到满弓再松开。敌人靠近时按 V。';
  }
  if (z.step === 1) return '获得弩图纸。用弩机和木板造弩，木条可制弩矢。出发前记得预装。';
  if (!z.picked) return '先看敌情，再选一份补给。领取的材料可以立即制作。';
  if (z.bag.kit) return '组件包已入库，制作手枪弹后可以在整备时直接装填。';
  if (!z.up) return '本局可免费改装一件武器。配件需要装入格子，箭头指向武器才生效。';
  return '检查弹药和武器耐久。战斗中只能取用装备栏。';
});
let battle;
function save() {
  saveData.value = JSON.stringify(s.value);
  localStorage.setItem(key, saveData.value);
}
function prep() {
  page.value = 'prep';
  history.value = [];
  selected.value = '';
  confirm.value = '';
  info.value = '';
  panel.value = s.value.step > 1 && !s.value.up ? '改装' : '制作';
  save();
}
function begin(i = -1) {
  s.value = R.begin(Number(seed.value) || 1, variant.value, luck.value, i);
  prep();
}
function resume() {
  s.value = JSON.parse(saveData.value);
  seed.value = s.value.seed;
  variant.value = s.value.variant;
  luck.value = s.value.luck;
  prep();
}
function menu() {
  battle?.cleanup();
  battle = null;
  page.value = 'menu';
  help.value = false;
  paused.value = false;
}
function random() {
  seed.value = Math.floor(Math.random() * 999999) + 1;
}
function remember() {
  history.value.push(JSON.stringify(s.value));
  if (history.value.length > 20) history.value.shift();
}
function undo() {
  s.value = JSON.parse(history.value.pop());
  info.value = '已撤销';
  confirm.value = '';
  save();
}
function doAction(fn, message) {
  remember();
  if (fn() === false) {
    history.value.pop();
    info.value = '无法操作，请检查材料和剩余格子';
    return;
  }
  info.value = message;
  confirm.value = '';
  save();
}
function select(k) {
  selected.value = k;
  rotation.value = slot(k)?.r || 0;
  info.value = R.notes[k] || label(k);
  confirm.value = '';
}
function place(k, x, y) {
  if (!k) return;
  doAction(() => R.equip(s.value, k, x, y, rotation.value), '已放入装备栏');
}
function pack(k) {
  doAction(() => R.autoPack(s.value, k), '已重新摆放 · ' + label(k));
  selected.value = '';
}
function twist(k) {
  rotation.value = (rotation.value + 1) % 4;
  const i = slot(k);
  if (i) place(k, i.x, i.y);
}
function build(rec) {
  doAction(() => R.make(s.value, rec), '已制作 ' + R.names[rec[0]] + ' ×' + rec[2]);
  selected.value = rec[0];
}
function choose(i) {
  R.supply(s.value, i);
  history.value = [];
  panel.value = '制作';
  save();
}
function assist() {
  const msg = R.aid(s.value);
  if (!msg) return;
  if (msg.includes('45')) s.value.hp = 45;
  else s.value.mag = 2;
  s.value.aid = true;
  history.value = [];
  info.value = '已用本局救急 · ' + msg;
  save();
}
function check() {
  const z = s.value;
  if (!active.value.some((k) => canUse(k))) return '当前仅能徒手作战';
  if (!slot(z.main)) z.main = active.value.find(canUse);
  if (z.main === 'bow' && !slot('arrow')) return '弓没有装备木箭';
  if (z.main === 'cross' && !z.loaded) return '弩没有预装弩矢';
  if (z.main === 'gun' && !z.mag) return '手枪弹匣为空';
  if (!canUse(z.main)) return '主手武器已损坏';
  return '';
}
async function fight() {
  const z = s.value;
  if (z.step >= 2 && !z.picked) return;
  const warning = check();
  if (warning && confirm.value !== 'fight') {
    info.value = warning + '，再次点击仍可出战';
    confirm.value = 'fight';
    return;
  }
  save();
  page.value = 'combat';
  paused.value = false;
  await nextTick();
  battle = startBattle(
    canvas.value,
    z,
    (result) => {
      battle = null;
      paused.value = false;
      if (result === 'dead' || (result === 'win' && z.step === 4)) {
        page.value = result;
        saveData.value = null;
        localStorage.removeItem(key);
        return;
      }
      if (result === 'win') R.arrive(z, z.step + 1);
      prep();
    },
    (flag) => (paused.value = flag),
  );
}
function hotkey(e) {
  if (page.value === 'combat') return;
  if (e.code === 'Escape') help.value = false;
  if (page.value === 'prep' && !help.value && e.code === 'KeyR' && selected.value)
    twist(selected.value);
}
window.addEventListener('keydown', hotkey);
onBeforeUnmount(() => {
  battle?.cleanup();
  window.removeEventListener('keydown', hotkey);
});
window.advanceTime = (ms) => battle?.advance(ms);
window.render_game_to_text = () => {
  const a = battle?.state();
  return JSON.stringify({
    page: page.value,
    run: s.value,
    paused: paused.value,
    arena: a && {
      t: a.t,
      main: a.main,
      aim: a.aim,
      retreat: a.retreat,
      player: a.p,
      coords: '1280x720 top left, y down',
      enemies: a.units.map((e) => ({ ...e, screen: a.project(e) })),
    },
  });
};
</script>
<template>
  <div v-if="page === 'combat'" class="arena">
    <canvas width="1280" height="720" ref="canvas" />
  </div>
  <main v-else-if="page === 'menu'" class="home">
    <header>
      <b class="brand">R / L　<span>RUINALIKE</span></b
      ><button @click="help = true">操作说明　?</button>
    </header>
    <div class="lead">
      <div class="kicker"><i /> 生存试验　/　03</div>
      <h1>余烬行动</h1>
      <p>空手进入封锁走廊。用搜到的物资制造武器，<br />撑过两次遭遇和最后三波进攻。</p>
      <div class="row">
        <button class="primary big" id="begin" @click="begin()">从空手开始　↗</button
        ><button v-if="saveData" @click="resume">继续整备</button>
      </div>
    </div>
    <div class="bottom">
      <div class="section">
        <h3>快速试用 <small>从第三战开始</small></h3>
        <div class="row options">
          <label
            >终战
            <select v-model="variant">
              <option v-for="v in ['标准', '再生', '盾卫']" :key="v">{{ v }}</option>
            </select></label
          >
          <label
            >掉落
            <select v-model="luck">
              <option v-for="v in ['随机', '固定', '全空']" :key="v">{{ v }}</option>
            </select></label
          >
          <label
            >种子 <input type="number" min="1" max="999999" v-model="seed" /><button
              class="dice"
              title="随机种子"
              @click="random"
            >
              ⟳
            </button></label
          >
        </div>
      </div>
      <div class="builds">
        <button
          v-for="([name, k, , , desc], i) in R.builds"
          :key="k"
          :id="'build-' + k"
          @click="begin(i)"
        >
          <svg viewBox="0 0 64 64"><path :d="paths[k]" /></svg>
          <div>
            <strong>{{ name }}</strong
            ><small>{{ desc }}</small>
          </div>
          <span>↗</span>
        </button>
      </div>
    </div>
  </main>
  <main v-else-if="page === 'prep'" class="prep">
    <header>
      <div class="row"><button @click="menu">‹ 返回</button><b>战前整备</b></div>
      <div class="steps">
        <span
          v-for="(stage, i) in R.stages"
          :key="i"
          :class="{ now: s.step === i, past: s.step > i }"
          >{{ s.step > i ? '✓ ' : '' }}{{ stage }}</span
        >
      </div>
      <button @click="help = true">操作说明</button>
    </header>
    <div class="directive">
      <b>{{ tips }}</b
      ><span># {{ s.seed }}　/　{{ s.luck }}掉落</span>
    </div>
    <div class="columns">
      <section>
        <h3>
          装备栏 <small>{{ count }} / 10 格</small>
        </h3>
        <div class="grid">
          <button
            v-for="j in 10"
            :key="j"
            class="cell"
            :style="{ gridColumn: ((j - 1) % 5) + 1, gridRow: j > 5 ? 2 : 1 }"
            @dragover.prevent
            @drop.prevent="place(selected, (j - 1) % 5, j > 5 ? 1 : 0)"
            @click="place(selected, (j - 1) % 5, j > 5 ? 1 : 0)"
          >
            ＋
          </button>
          <button
            v-for="i in s.gear"
            :key="i.k"
            class="tile"
            draggable="true"
            :class="{ marked: selected === i.k, bad: i.k === 'mod' && !R.linked(s) }"
            :style="{ gridColumn: i.x + 1 + ' / span ' + i.w, gridRow: i.y + 1 + ' / span ' + i.h }"
            @dragstart="select(i.k)"
            @click="select(i.k)"
            @dblclick="doAction(() => R.remove(s, i.k), '已收回')"
          >
            <img v-if="img[i.k]" :src="img[i.k]" /><svg v-else-if="paths[i.k]" viewBox="0 0 64 64">
              <path :d="paths[i.k]" />
            </svg>
            <b>{{ i.k === 'mod' ? ['→', '↓', '←', '↑'][i.r] : label(i.k) }}</b>
            <small>{{ R.limits[i.k] ? '×' + i.n : status(i.k) }}</small>
          </button>
        </div>
        <div class="row packs">
          <button
            v-for="k in R.weapons.filter((k) => amount(k))"
            :key="k"
            :class="{ on: s.main === k && slot(k) }"
            @click="pack(k)"
          >
            配装 · {{ R.names[k].at(-1) === '首' ? '刀' : R.names[k].at(-1) }}
          </button>
        </div>
        <div class="sub">点空格放置 · 双击穿脱 · R 旋转 · 拖到另一份材料上合成</div>
        <h3>主背包 <small>含已装备物品</small></h3>
        <div class="inventory">
          <button
            v-for="k in ids"
            :key="k"
            :class="{ marked: selected === k, on: slot(k) }"
            @click="select(k)"
            draggable="true"
            @dragstart="
              select(k);
              mix = k;
            "
            @dragover.prevent
            @drop.prevent="pair(k)"
            @dragend="mix = ''"
            @dblclick="
              canEquip(k) && doAction(() => (slot(k) ? R.remove(s, k) : R.fit(s, k)), '装备已更新')
            "
          >
            {{ slot(k) ? '◆ ' : '' }}{{ label(k) }} <small>{{ status(k) }}</small>
          </button>
        </div>
        <div v-if="amount(selected) && canEquip(selected)" class="row actions">
          <button
            @click="
              doAction(
                () => (slot(selected) ? R.remove(s, selected) : R.fit(s, selected)),
                '装备已更新',
              )
            "
          >
            {{ slot(selected) ? '收回' : '装备' }}
          </button>
          <button @click="twist(selected)">旋转 R</button>
          <button
            v-if="R.weapons.includes(selected) && slot(selected)"
            @click="
              doAction(() => {
                s.main = selected;
              }, '已设为主手')
            "
          >
            设为主手
          </button>
        </div>
        <div class="sub">{{ info || '绿色菱形代表已装备。拖动可调整布局。' }}</div>
      </section>
      <section class="bench">
        <div class="row tabs">
          <button
            v-for="(v, i) in tabs"
            :key="v"
            @click="
              panel = v;
              confirm = '';
            "
            :class="{ on: panel === v }"
            :disabled="i >= 2 && s.step < 2"
          >
            {{ v }}</button
          ><button :disabled="!history.length" @click="undo">撤销</button>
        </div>
        <div v-if="panel === '制作'">
          <p class="sub">选择配方自动取材 · 制作后记得装备</p>
          <button
            v-for="r in R.recipes.filter((a) => (a[3] || 0) <= s.step)"
            :key="r[0]"
            class="recipe"
            :id="'make-' + r[0]"
            :disabled="!R.canMake(s, r)"
            @click="build(r)"
          >
            <div>
              <b>{{ R.names[r[0]] }} {{ r[2] > 1 ? '×' + r[2] : '' }}</b
              ><small>{{ R.packText(r[1]) }}</small>
            </div>
            <span>{{
              R.weapons.includes(r[0]) && amount(r[0])
                ? '已拥有'
                : R.canMake(s, r)
                  ? '制作 ＋'
                  : '缺材料'
            }}</span>
          </button>
        </div>
        <div v-if="panel === '维修'">
          <p class="sub">损坏武器可修复。拆解损失强化与部分材料。</p>
          <div v-for="k in R.weapons.slice(0, 3).filter((k) => amount(k))" :key="k" class="fix">
            <b>{{ label(k) }}　{{ status(k) }}</b>
            <small
              >{{ R.names[sub(k) ? (mat(k) === 'rope' ? 'iron' : 'rope') : mat(k)] }} ×1　耐久 +{{
                k === 'bow' ? 4 : 3
              }}</small
            >
            <div class="row">
              <button
                :disabled="s.dur[k] >= R.maxDur(s, k)"
                @click="doAction(() => R.repair(s, k, sub(k)), '维修完成')"
              >
                {{ sub(k) ? '替代维修' : '维修' }}
              </button>
              <button
                @click="confirm === k ? doAction(() => R.scrap(s, k), '已拆解') : (confirm = k)"
              >
                {{ confirm === k ? '确认拆解' : '拆出' + scrapItem[k] }}
              </button>
            </div>
          </div>
        </div>
        <div v-if="panel === '改装' || panel === '配件'">
          <p class="sub">
            {{
              panel === '改装'
                ? s.up
                  ? '改装已使用'
                  : '整局一次 · 赠送图纸与材料'
                : s.swapped
                  ? '本次已更换 · 记得配装'
                  : '选一件或替换 · 星标箭头指向武器'
            }}
          </p>
          <template v-for="k in R.weapons" :key="k">
            <button
              v-for="([name, detail], i) in (panel === '改装' ? R.upgrades : R.mods)[k]"
              :key="name"
              class="recipe"
              :class="{ on: (panel === '改装' ? s.up : s.mod) === k + i }"
              :disabled="!amount(k) || (panel === '改装' ? !!s.up || !canUse(k) : s.swapped)"
              @click="
                doAction(
                  () => (panel === '改装' ? R.improve(s, k, i) : R.attach(s, k, i)),
                  name + ' 已领取',
                )
              "
            >
              <div>
                <b>{{ name }}</b
                ><small>{{ detail }}</small>
              </div>
              <span>{{ R.names[k] }}</span>
            </button>
          </template>
        </div>
      </section>
      <section class="mission">
        <div class="stage">
          <small>0{{ s.step + 1 }}　/　05</small>
          <h2>{{ R.stages[s.step] }}</h2>
        </div>
        <div class="enemies">
          <div v-for="(k, i) in R.enemies(s.step, s.variant)" :key="i">
            <b>{{ R.foes[k][0] }}　{{ s.saved?.[i]?.hp ?? R.foes[k][1] }} HP</b
            ><small>{{ R.foes[k][5] }}</small>
          </div>
        </div>
        <p class="drop">
          {{
            s.evaded
              ? '撤退 · 本波物资不刷新'
              : s.step
                ? '已获得　' + s.drop
                : '已收集木板、铁片、布条、绳子和木条束。'
          }}
        </p>
        <template v-if="s.step >= 2 && !s.picked">
          <h3>补给四选一</h3>
          <div class="supply">
            <button v-for="([name, , desc], i) in R.supplies" :key="name" @click="choose(i)">
              {{ name }}<small>{{ desc }}</small>
            </button>
          </div>
        </template>
        <div v-else>
          <div class="row">
            <b class="hp">生命 {{ s.hp }} / 100</b
            ><button
              :disabled="s.hp >= 100 || (!amount('green') && !amount('med'))"
              @click="doAction(() => R.heal(s, true), '已使用药物')"
            >
              治疗
            </button>
          </div>
          <div v-if="amount('cross')" class="row actions">
            <button
              @click="
                doAction(() => {
                  if (s.loaded) {
                    R.add(s, { [s.loaded]: 1 });
                    s.loaded = null;
                  } else return R.load(s, 'cross', true);
                }, '弩状态已更新')
              "
            >
              {{ s.loaded ? '卸下' + R.names[s.loaded] : '预装弩矢' }}</button
            ><button
              v-if="amount('ap') && amount('bolt')"
              @click="s.boltType = s.boltType === 'ap' ? 'bolt' : 'ap'"
            >
              优先{{ R.names[s.boltType] }}
            </button>
          </div>
          <button
            v-if="amount('gun')"
            :disabled="!amount('ammo') || s.mag >= 6"
            @click="doAction(() => R.load(s, 'gun', true), '已装入枪弹')"
          >
            装填手枪 {{ s.mag }} / 6
          </button>
          <button v-if="R.aid(s)" @click="assist">救急一次 · {{ R.aid(s) }}</button>
          <p class="sub">
            {{ s.picked ? '补给 · ' + s.picked + '　' : '' }}主手 ·
            {{ slot(s.main) ? label(s.main) : '徒手或备用' }}<br />{{ loadout }}
          </p>
        </div>
        <div class="go">
          <small v-if="confirm === 'fight'" class="bad">{{ info }}</small
          ><button
            id="fight"
            class="primary big"
            @click="fight"
            :disabled="s.step >= 2 && !s.picked"
          >
            {{
              confirm === 'fight'
                ? '仍然出战'
                : s.step >= 2 && !s.picked
                  ? '请先选择补给'
                  : '进入战斗　↗'
            }}
          </button>
        </div>
      </section>
    </div>
  </main>
  <main v-else class="home">
    <div class="lead">
      <div class="kicker">行动报告　/　#{{ s.seed }}</div>
      <h1>{{ page === 'dead' ? '行动失败' : '突破封锁' }}</h1>
      <p>{{ R.stages[s.step] }}　·　{{ Math.floor(s.clock) }} 秒　·　生命 {{ s.hp }}</p>
      <div class="stats">
        <div
          v-for="(value, title) in {
            击杀: s.kills,
            精防: s.parries,
            射击: s.shots,
            命中: s.hits,
            合成: s.crafts,
            维修: s.repairs,
            撤退: s.retreats,
          }"
          :key="title"
        >
          <small>{{ title }}</small
          ><strong>{{ value }}</strong>
        </div>
      </div>
      <p>剩余　{{ R.packText(s.bag) }}　·　弹匣 {{ s.mag }}</p>
      <div class="row">
        <button class="primary big" @click="begin(s.build)">同种子重试</button
        ><button
          @click="
            random();
            begin(s.build);
          "
        >
          随机新局</button
        ><button @click="menu">返回主页</button>
      </div>
    </div>
  </main>
  <div v-if="help || paused" class="overlay">
    <section>
      <h2>{{ paused ? '行动暂停' : '操作说明' }}</h2>
      <p v-for="[a, b] in controls" :key="a">
        <b>{{ a }}</b> {{ b }}
      </p>
      <div class="row">
        <button class="primary" @click="paused ? battle.pause(false) : (help = false)">
          {{ paused ? '继续行动' : '知道了' }}</button
        ><button v-if="paused" @click="menu">返回主页 · 读档回到战前</button>
      </div>
    </section>
  </div>
</template>
