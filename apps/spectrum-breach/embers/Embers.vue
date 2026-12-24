<script setup lang="ts">
import { shallowRef, ref, triggerRef, onMounted, nextTick } from 'vue';
import SpectrumRunView from '../../../packages/modules/depth-combat/components/fps/SpectrumRunView.vue';
import FieldKit from '../../../packages/modules/depth-combat/components/fps/FieldKit.vue';
import {
  resolveSpectrumItemArt,
  SPECTRUM_ROUTE_ART,
} from '../../../packages/modules/depth-combat/components/hud/combat-art/spectrum';
import type { Formula } from '../../../packages/modules/depth-combat/engine/field-kit';
import { parseMode } from './workshop';
import { Expedition, defaults, saveKey, benchmark, builds, type Build } from './expedition';
import source from './mode.yaml?raw';
import './field.css';
import { itemArt } from './item-art';

const content = parseMode(source),
  seed = ref(Number(new URLSearchParams(location.search).get('seed')) || 211);
const settings = ref({ ...defaults }),
  rev = ref(0),
  title = ref(true),
  warn = ref('');
const run = shallowRef(new Expedition(content, seed.value));
const saved = ref(''),
  legacy = ref(false);
try {
  saved.value = localStorage.getItem(saveKey) ?? '';
  legacy.value = !!localStorage.getItem('survival-demo-v3');
} catch {
  warn.value = '本次会话无法存档';
}
function expose() {
  if (!__RUINALIKE_TEST_HOOK__) return;
  Object.assign(window, {
    render_game_to_text: () => {
      const r = run.value;
      return JSON.stringify({
        phase: title.value ? 'title' : r.result || 'prep',
        hp: r.hp,
        stage: r.stageIndex,
        stock: r.board.snapshotLayout(),
        log: r.log,
      });
    },
    advanceTime: () => {},
  });
}
onMounted(expose);
function sync() {
  const r = run.value;
  rev.value++;
  triggerRef(run);
  try {
    if (r.result) {
      saved.value = '';
      localStorage.removeItem(saveKey);
    } else if (!r.battle) {
      saved.value = r.checkpoint();
      localStorage.setItem(saveKey, saved.value);
    }
  } catch {
    warn.value = '本次会话无法存档';
  }
}
function begin(resume = false, build?: Build) {
  if (!resume && saved.value && !confirm('新行动会替换当前整备进度。确定开始吗？')) return;
  const s = Math.max(1, Math.trunc(seed.value) || 211);
  try {
    const r = resume
      ? Expedition.resume(content, saved.value)
      : build
        ? benchmark(content, s, { ...settings.value }, build)
        : new Expedition(content, s, { ...settings.value });
    seed.value = r.seed;
    settings.value = { ...r.settings };
    for (const i of Object.values(r.catalog.items))
      i.icon = itemArt(i.id) ?? resolveSpectrumItemArt(i.id, i.name);
    run.value = r;
    title.value = false;
    sync();
  } catch (e) {
    warn.value = '读取失败 · ' + String(e);
  }
}
function start() {
  const r = run.value;
  if (!r.readyWeapons.some((w) => w.count > 0) && !confirm(r.attacks + '，仍要冒险出战吗？'))
    return;
  sync();
  run.value.start();
  triggerRef(run);
}
function settle() {
  run.value.settle();
  sync();
  nextTick(expose);
}
function exit() {
  title.value = true;
  nextTick(expose);
}
function craft(f: Formula) {
  const r = run.value;
  let position = '';
  const error = r.craft(f, (l) => {
    const dst = f.zone === 'gear' ? l.placed : l.tray;
    position = dst
      .filter((i) => i.id === f.result && i.count !== r.all.find((j) => j.uid === i.uid)?.count)
      .map((i) => '第 ' + ((i.y % 4) + 1) + ' 行 ' + (i.x + 1) + ' 列')
      .join('、');
  });
  if (error) return error;
  if (
    !confirm(
      f.input.map((i) => r.name(i.id) + ' ×1').join(' + ') +
        ' → ' +
        r.name(f.result) +
        ' ×' +
        content.recipes[f.result][0] +
        '\\n' +
        (f.zone === 'gear' ? '装备区' : '主背包') +
        ' · ' +
        position,
    )
  )
    return '已取消';
  return r.craft(f);
}
function dismantle(uid: string) {
  const r = run.value,
    i = r.all.find((i) => i.uid === uid)!;
  return confirm(
    (r.all.filter((j) => r.catalog.items[j.id].type === 'weapon').length === 1
      ? '这是最后一件武器。'
      : '') +
      '拆解返还' +
      r.name(content.tools[i.id][3]) +
      '，失去改装，解除装填和配件关联。',
  )
    ? r.use(uid, 'scrap')
    : '已取消';
}
const supply: Record<string, string> = {
  parts: '组件包 · 可制 3 发',
  sticks: '木条束 · 4 箭 / 3 矢',
  repair: '铁片 + 绳子',
  green_herb: '绿草 · +35',
};
</script>
<template>
  <SpectrumRunView
    v-if="run.battle"
    :battle="run.battle"
    :initial-seed="run.seed"
    standalone
    @settle="settle"
  />
  <main
    v-else-if="title || run.result"
    class="ember-home"
    :style="{
      backgroundImage:
        'linear-gradient(90deg,#060e13 1%,#081218e8 34%,#08121838 95%), url(' +
        SPECTRUM_ROUTE_ART.armory +
        ')',
    }"
  >
    <section v-if="title">
      <small> SPECTRUM BREACH　 /　 03　　生存构筑 </small>
      <h1>余烬行动</h1>
      <p>
        空手进场，捡起铁片和布条。活过两间教学房，<br />拿到手枪和三发弹药，再用自制武器守住最后三波。
      </p>
      <div class="ember-set">
        <label>行动种子<input v-model.number="seed" type="number" min="1" /></label>
        <label
          >物资掉落<select v-model="settings.drop">
            <option value="random">随机</option>
            <option value="fixed">固定</option>
            <option value="empty">全空</option>
          </select></label
        >
        <label
          >末波精英<select v-model="settings.elite">
            <option value="random">随机</option>
            <option value="brute">重甲电锯</option>
            <option value="regenerator">再生体</option>
            <option value="shield_guard">盾卫</option>
          </select></label
        >
      </div>
      <p>
        <label><input type="checkbox" v-model="settings.fast" /> B 波高速幼体</label>　<label
          ><input type="checkbox" v-model="settings.alternative" /> 末波替代维修</label
        >
      </p>
      <button class="hot" data-testid="empty-start" @click="begin()">空手进入　→</button>
      <button v-if="saved" @click="begin(true)">继续整备</button>
      <div class="quick">
        <small>第二房后快照　 /　 80 HP　·　3 发枪弹</small>
        <div>
          <button
            v-for="(spec, id) in builds"
            :key="id"
            :data-testid="'build-' + id"
            @click="begin(false, id)"
          >
            {{ spec[0] }}
          </button>
        </div>
      </div>
      <p v-if="legacy">已保留旧原型存档，新行动使用独立进度。</p>
    </section>
    <section v-else>
      <small>行动报告　 /　 #{{ run.seed }}</small>
      <h1>{{ run.result }}</h1>
      <div class="result-line" v-for="(row, j) in run.log" :key="j">
        <b
          >{{ row.label }} ·
          {{ row.result === 'victory' ? '通过' : row.result === 'evacuated' ? '撤退' : '阵亡' }}　{{
            row.hp
          }}
          HP</b
        >　击杀 {{ row.kills }}　发射 {{ row.shots }}　承伤 {{ row.damage }}　{{ row.cause }}
        <div>首招 {{ row.first }}　打断 {{ row.interrupts }}　{{ row.loadout }}　{{ row.aid }}</div>
        <div>消耗　{{ row.cost }}</div>
      </div>
      <button class="hot" @click="begin()">同种子重试</button
      ><button
        @click="
          seed = Math.floor(Math.random() * 99999) + 1;
          begin();
        "
      >
        随机新局</button
      ><button @click="exit">返回标题</button>
    </section>
    <p v-if="warn">{{ warn }}</p>
  </main>
  <FieldKit
    v-else
    :run="run"
    class="ember-kit"
    custom
    :revision="rev"
    :blocked="run.needsSupply"
    :on-recipe="craft"
    standalone
    @start="start"
    @change="sync"
    @exit="exit"
  >
    <template #controls="{ busy, selected: i, refresh }">
      <div class="ember-controls" :inert="busy">
        <div>
          <b>{{
            run.remaining
              ? '重战 · ' +
                run.remaining
                  .map(
                    (e) =>
                      run.nextWave.enemies.find((j) => j.spec.id === e.specId)?.spec.name +
                      ' ' +
                      e.hp +
                      ' HP',
                  )
                  .join(' / ')
              : run.nextWave.enemies.map((e) => e.spec.name).join(' · ')
          }}</b>
          　{{
            [
              '铁片贴布条做刀，木板贴绳子做弓，木条束做 4 箭。双击装备武器和箭。',
              '已学弩图纸 · 弩机贴木板制弩，木条束制短矢。也可修弓或留料。',
            ][run.stageIndex] ??
            '随机物 · ' +
              (run.state.drop === 'empty' ? '无' : run.name(run.state.drop)) +
              '　补给 · ' +
              (supply[run.state.picked] ?? '四选一')
          }}
          <span v-if="warn">{{ warn }}</span>
        </div>
        <div>
          {{ run.attacks }}　<span>{{ run.warnings }}</span
          >　<span v-if="run.stageIndex === 0"
            >右键举弓，左键按住蓄力、松开发射。数字键切换，Tab 查看操作。</span
          >
        </div>
        <div v-if="run.needsSupply" class="ember-row">
          <button
            v-for="(label, id) in supply"
            :key="id"
            :data-pick="id"
            @click="
              run.pick(String(id));
              refresh('补给已入包');
            "
          >
            {{ label }} · {{ run.supplyHint(String(id)) }}
          </button>
        </div>
        <div class="ember-row">
          <button
            v-for="(n, id) in run.state.pending"
            :key="id"
            @click="refresh(run.claim(String(id)))"
          >
            领取 {{ run.name(String(id)) }} ×{{ n }}
          </button>
          <template v-if="run.suppliesReady">
            <select
              v-if="!run.state.swapped"
              value=""
              @change="refresh(run.accessory(($event.target as HTMLSelectElement).value))"
            >
              <option value="" disabled>
                {{ run.state.accessory ? '交换配件' : '选择配件' }} · 本波一次
              </option>
              <option
                v-for="([target, note, desc], id) in content.accessories"
                :key="id"
                :value="id"
                :disabled="run.state.accessory === id"
              >
                {{ note }} · {{ run.name(target) }} · {{ desc }}
              </option>
            </select>
            <span v-else
              >{{ run.name(run.state.accessory) }} ·
              {{ run.board.beltLinks().length ? '已连接' : '星标需指向对应武器' }}</span
            >
            <span v-if="!run.state.modified">选中武器可改装一次</span>
            <button v-for="opt in run.aidOptions" :key="opt" @click="refresh(run.rescue(opt))">
              {{ opt === 'heal' ? '救急到 45 HP' : '救急 2 发' }} · 每局一次
            </button>
          </template>
          <template v-if="i">
            <span v-if="i.id === 'sls_pistol'"
              >装填 {{ i.loaded ?? 0 }} / 装备共 {{ run.count('pistol_round', run.gear) }} 发</span
            >
            <b v-if="i.upgrade">{{ content.modifications[i.upgrade][1] }}</b>
            <template v-if="run.suppliesReady && !run.state.modified">
              <template v-for="([target, name, desc], id) in content.modifications" :key="id">
                <button
                  v-if="target === i.id"
                  :title="desc"
                  @click="refresh(run.modify(i.uid, String(id)))"
                >
                  {{ name }} · {{ desc }}
                </button>
              </template></template
            >
            <button v-if="content.healing[i.id]" @click="refresh(run.use(i.uid, 'heal'))">
              治疗 +{{ Math.min(100 - run.hp, content.healing[i.id]) }}
            </button>
            <template v-if="i.id === 'crossbow'">
              <button
                v-for="id in ['bolt', 'piercer', '']"
                :key="id"
                @click="refresh(run.preload(i.uid, id))"
              >
                {{ id ? '预装' + run.name(id) : '卸矢' }}
              </button>
              <b>{{ i.loaded ? run.name(i.chamber ?? 'bolt') : '空弦' }}</b>
            </template>
            <template v-if="content.tools[i.id]">
              <b>耐久 {{ i.durability }} / {{ run.max(i) }}</b>
              <button
                :disabled="i.durability === run.max(i)"
                @click="refresh(run.use(i.uid, 'repair'))"
              >
                用{{ run.name(content.tools[i.id][1]) }}修理 +{{
                  Math.min(content.tools[i.id][2], run.max(i) - i.durability!)
                }}
              </button>
              <button
                v-if="
                  run.settings.alternative &&
                  run.stageIndex === 4 &&
                  i.upgrade &&
                  !run.state.alternate &&
                  !run.count(content.tools[i.id][1])
                "
                @click="refresh(run.use(i.uid, 'repair', true))"
              >
                替代维修一次
              </button>
              <button @click="refresh(dismantle(i.uid))">拆解</button>
            </template>
          </template>
        </div>
      </div>
    </template>
  </FieldKit>
</template>
