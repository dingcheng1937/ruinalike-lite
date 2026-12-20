<script setup lang="ts">
import { ref, shallowRef, onMounted, onUnmounted, markRaw } from 'vue';
import type { DepthEncounterDef, GridCaseCatalog } from '../../../schema/index';
import CaseCanvas from '../../../shared/case/components/CaseCanvas.vue';
import {
  AttacheCaseBoard,
  type CaseInstance,
  type SerializedCaseState,
} from '../../../shared/case/engine/case-board';
import TrackField from './TrackField.vue';
import { describe, labels, type Part } from '../engine/track';
import { BeltFight, trialBoard, trialLoad, type Loadout } from '../engine/belt';

const props = defineProps<{
  enc: DepthEncounterDef;
  catalog: GridCaseCatalog;
  initial?: SerializedCaseState;
  supplied?: { pistol: number; repair: number };
  load?: Loadout;
  debug?: boolean;
  session?: BeltFight;
}>();
const emit = defineEmits<{ finish: [fight: BeltFight] }>();
const lab = !props.load && !props.session;
const preset = ref(0);
const speed = ref(props.session ? 1 : 0.5);
function preparing() {
  const b = fight.value;
  return !b.focus.enemy && !b.fleeing && !b.strikes.length && !b.pending && !b.consumed.length;
}
const rev = ref(0);
const observed = ref('');
const records = ref(false);
const report = ref(false);
let finishTimer = 0;
function gun() {
  return fight.value.guns.find((g) => g.uid === selected.value);
}
function species() {
  return fight.value.living.find((e) => e.uid === observed.value);
}
function training(mode: boolean) {
  fight.value.resetKnowledge(mode);
  hint.value = mode ? '教官 · 先观察一名敌人，再学习其弱点' : '已掌握全部部位';
  rev.value++;
}
function teach() {
  const b = fight.value,
    e = species();
  if (!e) return;
  const next = e.spec.anatomy?.find((a) => !b.known(e).includes(a));
  if (!next?.lesson) {
    hint.value = '已掌握该敌种全部部位';
    return;
  }
  b.learn(e, next.lesson);
  hint.value =
    '教官 · ' +
    e.spec.name +
    '的' +
    labels[next.part] +
    { legs: '受到攻击会减速并失衡', head: '近距离受到更高伤害', hand: '受击可打断蓄力', body: '' }[
      next.part
    ];
  rev.value++;
}
const selected = ref('');
const edit = ref(false);
const pick = ref<{ mode: 'board' | 'tray'; uid: string; itemId: string; rotation: number } | null>(
  null,
);
const hint = ref('');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const hover = ref('');
function hoverWeapon(uid: string) {
  hover.value = uid;
}
function create(board?: AttacheCaseBoard) {
  const grid =
    board ??
    (lab
      ? trialBoard(props.catalog, preset.value)
      : AttacheCaseBoard.deserialize(props.initial, props.catalog));
  return markRaw(
    new BeltFight(props.enc, grid, props.load ?? trialLoad(props.catalog, preset.value)),
  );
}
const fight = shallowRef(props.session ?? create());
if (!props.session) {
  if (!lab) fight.value.readyWeapon();
  fight.value.toggle();
} else observed.value = fight.value.focus.enemy;
function reset(index: number, keep = false) {
  preset.value = index;
  const old = fight.value;
  const b = create(keep ? old.board : undefined);
  fight.value = b;
  report.value = records.value = false;
  clearTimeout(finishTimer);
  if (keep) {
    b.focus = old.focus;
    b.foes = old.foes;
    b.time = old.time;
    b.started = true;
    b.paused = true;
    b.teaching = old.teaching;
    b.lessons = old.lessons;
    for (const g of b.guns) {
      const prev = old.guns.find((p) => p.uid === g.uid);
      g.active = prev?.active ?? false;
      g.order = prev?.order;
      g.waiting = prev?.waiting ?? true;
    }
    if (old.guns.some((p) => !b.guns.some((g) => g.uid === p.uid)))
      b.log('武器离开腰带 · 该指派已解除');
    if (b.guns.some((g) => !old.guns.some((p) => p.uid === g.uid)))
      b.log('武器已放入腰带 · 请点选握持');
  } else {
    observed.value = '';
    edit.value = false;
    b.toggle();
    last = performance.now();
  }
  selected.value = '';
  hover.value = '';
  pick.value = null;
  hint.value = '';
  rev.value++;
}
function retry() {
  if (window.confirm('放弃本次战斗并返回整备？')) reset(preset.value);
}
function join() {
  const g = gun();
  if (g) {
    g.order = undefined;
    g.intercept = undefined;
    g.waiting = !fight.value.focus.enemy;
  }
  selected.value = '';
  rev.value++;
}
function changeMode() {
  if (!preparing()) return;
  if (!fight.value.paused) toggle();
  edit.value = !edit.value;
  selected.value = '';
  pick.value = null;
  rev.value++;
}
function pickup(i: CaseInstance, mode: 'board' | 'tray') {
  if (!edit.value) return;
  pick.value = { mode, uid: i.uid, itemId: i.id, rotation: i.rotation };
}
function rotate() {
  if (pick.value) pick.value.rotation = (pick.value.rotation + 1) % 4;
}
function place(x: number, y: number, toTray = false) {
  const p = pick.value;
  if (!p || !edit.value) return;
  const board = fight.value.board;
  const result = toTray
    ? board.moveToTray(p.uid)
    : p.mode === 'board'
      ? board.moveOnBoard(p.uid, x, y, p.rotation)
      : board.placeFromTray(p.uid, x, y, p.rotation);
  hint.value = result.ok ? '' : (result.reason ?? '无法放置');
  if (result.ok) reset(preset.value, true);
}
function select(uid: string | null) {
  if (edit.value) return;
  const b = fight.value;
  hint.value = '';
  const item = b.board.placed.find((i) => i.uid === uid);
  if (item && !b.board.inBelt(item)) {
    hint.value = '储物区锁定 · 整件放入金框才可使用';
    return;
  }
  if (uid && b.supplies.some((i) => i.uid === uid)) {
    if (b.started) b.orderAction(uid);
    else hint.value = '交战后可用 · 暂停时点击可预选';
    rev.value++;
    return;
  }
  const g = b.guns.find((g) => g.uid === uid);
  if (g && !g.active) {
    if (b.switchTo(g.uid, selected.value)) {
      hint.value = g.waiting ? '已激活 · 点敌人开始攻击' : b.history[0];
      selected.value = g.waiting ? '' : g.uid;
    } else hint.value = b.history[0];
  } else selected.value = g && selected.value !== g.uid ? g.uid : '';
  rev.value++;
}
function observe(id: string) {
  observed.value = id;
  const b = fight.value;
  if (!id || edit.value) return;
  if (species()?.down) {
    selected.value = '';
    return;
  }
  const waiting = b.guns.filter((g) => g.active && g.waiting);
  if (waiting.length) {
    if (!b.focus.enemy) b.aim(id, 'body');
    else
      for (const g of waiting) {
        if (b.focus.enemy === id) g.waiting = false;
        else b.aim(id, 'body', g.uid);
      }
    selected.value = '';
    hint.value = '';
  } else if (gun()?.active) {
    b.aim(id, 'body', selected.value);
  }
  rev.value++;
}
function kick() {
  const b = fight.value;
  if (edit.value) return;
  hint.value = b.kickReason(observed.value);
  if (!hint.value) b.orderAction('kick', observed.value);
  rev.value++;
}
function aim(id: string, part: Part) {
  if (edit.value || !fight.value.used) {
    hint.value = '先点腰带武器或按数字键激活';
    return;
  }
  if (!fight.value.focus.enemy) fight.value.aim(id, 'body');
  hint.value = '';
  fight.value.aim(id, part, selected.value);
  selected.value = '';
  rev.value++;
}
function toggle() {
  if (edit.value) return;
  records.value = false;
  hint.value = '';
  fight.value.toggle();
  last = performance.now();
  rev.value++;
}
function key(e: KeyboardEvent) {
  if (fight.value.outcome) return;
  if (!edit.value && !e.altKey && !e.ctrlKey && !e.metaKey) {
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (digit || e.code === 'KeyF') {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (!digit) kick();
      else {
        const g = fight.value.guns[Number(digit[1]) - 1];
        if (g) select(g.uid);
      }
      return;
    }
  }
  if (e.code === 'Space') {
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) toggle();
  }
  if (e.code === 'Escape') {
    e.stopPropagation();
    observed.value = '';
    records.value = false;
    selected.value = '';
    pick.value = null;
  }
}
function detail() {
  const b = fight.value;
  const g = gun() ?? b.guns.find((g) => g.uid === hover.value);
  const item = b.board.placed.find((i) => i.uid === hover.value);
  if (!g && item) {
    const def = b.board.getDef(item)!;
    const effect = def.beltEffect;
    const reason = !b.board.inBelt(item)
      ? '不在腰带内'
      : b.consumed.includes(item.uid)
        ? '已消耗'
        : def.healAmount
          ? '生命 +' + def.healAmount
          : effect?.restore
            ? '体力 +' + effect.restore + ' · 饮用后移除回体加成'
            : effect?.cooldown
              ? '相邻武器冷却 ' + effect.cooldown / 1000 + 's'
              : effect?.stamina
                ? '相邻武器消耗 ' + effect.stamina + ' 体力'
                : '不可使用';
    return def.name + ' · ' + reason;
  }
  if (!b.used) return '点腰带武器或按 1–9 激活，再点敌人';
  if (b.guns.some((g) => g.active && g.waiting)) return '武器就绪 · 点敌人开始攻击';
  if (!g) return b.fleeing ? '撤离中 · 武器停火' : '点部位切换集火位置 · F 踢击 · 空格暂停';
  const order = b.current(g);
  return (
    '#' +
    (b.guns.indexOf(g) + 1) +
    ' ' +
    g.name +
    ' · ' +
    g.cost +
    '点 · ' +
    g.range +
    'm · ' +
    g.cooldown / 1000 +
    's · ' +
    (g.intercept ? '单发 ' : g.order ? '独立 ' : '集火 ') +
    order.enemy +
    labels[order.part]
  );
}
function threats() {
  const b = fight.value;
  return b.living.filter(
    (e) => e.charge && e.spec.ranged && b.known(e).some((a) => a.part === 'hand'),
  );
}
function seconds(ms: number) {
  return (ms / 1000).toFixed(2) + 's';
}
function tiles(b: BeltFight) {
  const states = Object.fromEntries(
    b.guns.map((g, i) => [
      g.uid,
      {
        active: g.active,
        fraction: g.progress / g.cooldown,
        badge:
          '#' +
          (i + 1) +
          (!g.active
            ? ' ' + g.name
            : g.waiting
              ? ' 待选敌'
              : (g.intercept ? '↗' : g.order ? '◇' : '◆') +
                b.current(g).enemy +
                labels[b.current(g).part]),
        text: b.fleeing
          ? '撤离'
          : !g.ammo && !b.knife
            ? '已损坏'
            : !g.active
              ? '激活'
              : g.waiting
                ? '待命'
                : g.ammo && !b.ammo[g.ammo]
                  ? '缺弹'
                  : g.status === '充能'
                    ? Math.floor((g.progress / g.cooldown) * 100) + '%'
                    : g.status,
        warning: g.active && ['缺弹', '缺体力'].includes(g.status),
        flash: !reduced && b.time - g.fired < 160,
      },
    ]),
  );
  for (const item of b.board.placed) {
    if (!b.board.inBelt(item) || states[item.uid]) continue;
    const spent = b.consumed.includes(item.uid);
    const star = b.board
      .beltLinks()
      .find(
        (l) => l.sourceUid === item.uid && b.guns.some((g) => g.uid === l.targetUid && g.linked),
      );
    const use = b.supplies.some((s) => s.uid === item.uid);
    const shield = b.shields.some((s) => s.uid === item.uid);
    const flash =
      !reduced && !!star && b.guns.some((g) => g.uid === star.targetUid && b.time - g.fired < 160);
    states[item.uid] = {
      active: !spent && (!!star || use || shield),
      fraction: 0,
      badge: '',
      warning: false,
      flash,
      text: spent ? '已用' : shield ? '防重击' : star ? '★' : use ? '可用' : '停用',
    };
  }
  return states;
}
let timer = 0,
  last = 0;
function step(ms: number) {
  const b = fight.value;
  if (b.paused || b.outcome) return;
  const seq = b.strikes[0]?.seq;
  b.advance(ms);
  if (b.strikes[0]?.seq !== seq) hint.value = '';
  rev.value++;
  if (!species()) observed.value = '';
  if (b.outcome)
    finishTimer = window.setTimeout(() => {
      report.value = true;
      if (!lab) emit('finish', b);
    }, 620);
}
const host = window as unknown as Record<string, unknown>;
onMounted(() => {
  window.addEventListener('keydown', key, true);
  last = performance.now();
  timer = window.setInterval(() => {
    const now = performance.now();
    if (!document.hidden) step(Math.min(250, now - last) * speed.value);
    last = now;
  }, 25);
  if (props.debug) {
    host.advanceTime = step;
    host.render_game_to_text = () =>
      JSON.stringify({
        ...fight.value,
        speed: speed.value,
        board: undefined,
        selected: selected.value,
      });
  }
});
onUnmounted(() => {
  window.removeEventListener('keydown', key, true);
  clearInterval(timer);
  clearTimeout(finishTimer);
  if (host.advanceTime === step) {
    delete host.advanceTime;
    delete host.render_game_to_text;
  }
});
</script>

<template>
  <div class="command" data-testid="track" :data-speed="speed" :data-frame="rev" @keydown.stop>
    <div class="deck" :inert="!!fight.outcome && !report">
      <header>
        <b>{{ lab ? '战术实验室' : enc.name }}</b>
        <slot />
        <span v-if="supplied && preparing()"
          >首次补给 · 手枪弹 +{{ supplied.pistol
          }}<template v-if="supplied.repair">　刀具修复 +{{ supplied.repair }}</template></span
        >
        <nav v-if="lab && preparing()">
          <button
            v-for="(t, i) in catalog.trials"
            :key="i"
            :class="{ gold: preset === i }"
            @click="reset(i)"
          >
            {{ t.label }}
          </button>
        </nav>
        <nav aria-label="战斗速度">
          <button
            v-for="v in [0.25, 0.5, 1, 2]"
            :key="v"
            :data-testid="'speed-' + v"
            :class="{ gold: speed === v }"
            @click="speed = v"
          >
            {{ v }}×
          </button>
        </nav>
        <span
          >{{ (fight.time / 1000).toFixed(1) }} s　{{
            !fight.started ? '整备中' : fight.paused ? '战术暂停' : '交战中'
          }}</span
        >
        <button v-if="lab && !preparing()" @click="retry">重试</button>
      </header>
      <main>
        <TrackField
          :fight="fight"
          :revision="rev"
          :selected="selected"
          :hover="hover"
          :observed="observed"
          @observe="observe"
          @kick="kick"
          @aim="aim"
        />
        <aside v-for="e in threats()" :key="e.uid" class="race">
          <b>{{ e.uid }} 飞斧 {{ seconds(e.spec.windup - e.charge) }}</b>
          <template v-for="(g, i) in fight.guns" :key="g.uid">
            <button
              v-if="g.active"
              :data-testid="'interrupt-' + i"
              :class="{ gold: g.intercept === e.uid }"
              :disabled="!g.intercept && !!fight.blockReason(g, e)"
              title="只改下一发，命中后回到集火。再次点击可取消。"
              @click="
                g.intercept === e.uid ? (g.intercept = undefined) : fight.intercept(e, g);
                selected = '';
                hint = '';
                rev++;
              "
            >
              #{{ i + 1 }} {{ seconds(fight.eta(g)) }} ·
              {{ g.intercept === e.uid ? '取消单发' : fight.blockReason(g, e) || '单发打断' }}
            </button>
          </template>
        </aside>
        <footer>
          <div class="row">
            <b
              >{{ observed ? '观察 ' + observed : '点击敌人观察' }}　{{
                !fight.focus.enemy
                  ? '等待指令'
                  : gun()
                    ? '指派 #' + (fight.guns.indexOf(gun()!) + 1)
                    : '◆ 集火 ' + fight.focus.enemy + labels[fight.focus.part]
              }}</b
            >
            <button v-if="lab" @click="training(!fight.teaching)">
              {{ fight.teaching ? '全部已知' : '教学演示' }}
            </button>
            <button v-if="lab && fight.teaching" :disabled="!species()" @click="teach">
              教官指导
            </button>
            <button v-if="lab && fight.teaching" @click="training(true)">重置知识</button>
            <button @click="records = !records">战斗记录</button>
          </div>
          <div class="feed">
            {{
              hint ||
              (fight.strikes[0]
                ? describe(fight.strikes[0])
                : session
                  ? '空格开始或暂停 · 数字键换握 · 点敌人再选部位 · 失衡按 F 追踢'
                  : '点腰带武器可独立指派 ◇　空格暂停　Esc 取消')
            }}
          </div>
        </footer>
        <div v-if="records" class="log">
          <button @click="records = false">关闭记录</button>
          <p v-for="s in fight.strikes" :key="s.seq">
            {{ (s.time / 1000).toFixed(2) }}　{{ describe(s) }}
          </p>
          <p v-if="!fight.strikes.length">尚未发生交锋</p>
        </div>
      </main>
      <div class="console">
        <div>
          <div class="row">
            <b>生命 {{ fight.hp }} / {{ fight.maxHp }}</b
            ><span
              >体力 {{ Math.floor(fight.stamina) }} / {{ fight.rules.stamina }}　+{{
                fight.regen
              }}/s</span
            >
          </div>
          <progress :value="fight.hp" :max="fight.maxHp"></progress>
          <progress class="energy" :value="fight.stamina" :max="fight.rules.stamina"></progress>
          <p>
            手枪弹 {{ fight.ammo.pistol }}　霰弹 {{ fight.ammo.shotgun }}　刀具 {{ fight.knife }}
            <template v-if="session">　盾 {{ fight.shields.length }}</template>
          </p>
          <div class="row">
            <b>快捷腰带　{{ fight.used }} / {{ fight.cap }} 控制点</b>
            <button v-if="preparing()" @click="changeMode">
              {{ edit ? '完成整理' : '整理背包' }}
            </button>
            <button
              v-else
              @click="
                fight.rally();
                selected = '';
                rev++;
              "
            >
              全员集火
            </button>
          </div>
        </div>
        <div class="case" :title="detail()">
          <CaseCanvas
            :board="fight.board"
            :revision="rev"
            :selected-uid="selected"
            :picking="pick"
            belt
            :combat="edit ? undefined : tiles(fight)"
            @hover-item="hoverWeapon($event?.uid ?? '')"
            @select-item="select"
            @pick-board-item="pickup($event, 'board')"
            @place-at="place"
            @cancel-pick="pick = null"
            @rotate-request="rotate"
          />
        </div>
        <div class="orders">
          <template v-if="edit">
            <p>金框内才可用。点击物品再点空格放置，右键旋转。</p>
            <div class="row">
              <button :disabled="!pick" @click="rotate">旋转</button>
              <button :disabled="pick?.mode !== 'board'" @click="place(0, 0, true)">
                移入托盘
              </button>
              <button @click="pick = null">取消</button>
            </div>
            <p>托盘 · {{ hint || '跨区物品停用' }}</p>
            <div class="tray">
              <button
                v-for="i in fight.board.tray"
                :key="i.uid"
                :class="{ gold: pick?.uid === i.uid }"
                @click="pickup(i, 'tray')"
              >
                {{ fight.board.getDef(i)?.name }}
              </button>
            </div>
          </template>
          <template v-else>
            <b data-testid="next-shot">下一发 {{ fight.nextShot }}</b>
            <div class="detail">{{ detail() }}</div>
            <div class="row">
              <template v-if="gun()">
                <button
                  :disabled="!!fight.fleeing"
                  @click="
                    fight.hold(selected);
                    hint = fight.history[0];
                    rev++;
                  "
                >
                  {{ gun()?.active ? '挂起' : '握持' }}
                </button>
                <button @click="join">归队</button>
                <button @click="selected = ''">取消选择</button>
              </template>
              <small v-else>{{
                fight.used ? '金框内可用 · 点击物品使用或选择武器' : '空格暂停 · 金框外物品锁定'
              }}</small>
              <button
                v-if="preparing()"
                @click="
                  fight.rally();
                  selected = '';
                  rev++;
                "
              >
                全员集火
              </button>
            </div>
            <div class="row" v-if="fight.pending">
              <b
                >待执行 ·
                {{
                  fight.pending.id === 'kick'
                    ? '踢击 ' + fight.pending.target
                    : fight.board.getDef(
                        fight.board.placed.find((i) => i.uid === fight.pending?.id)!,
                      )?.name
                }}</b
              >
              <button
                @click="
                  fight.pending = undefined;
                  rev++;
                "
              >
                取消
              </button>
            </div>
            <small v-else>{{
              fight.fleeing ? '撤离中 · 武器停火' : fight.history[0] || '◆ 跟随集火　◇ 独立指派'
            }}</small>
          </template>
        </div>
        <div v-if="!edit" class="stats">
          <button class="primary" :disabled="edit" data-testid="track-toggle" @click="toggle">
            {{ !fight.started ? '开始交战' : fight.paused ? '继续' : '暂停' }}　空格
          </button>
          <div class="row">
            <button data-testid="kick" :disabled="!!fight.kickReason(observed)" @click="kick">
              F ·
              <span>{{
                fight.kickWait
                  ? '踢击 ' + (fight.kickWait / 1000).toFixed(1) + 's'
                  : '踢击 −' + fight.rules.kick.cost
              }}</span>
            </button>
            <button
              v-if="!session"
              :disabled="edit"
              @click="
                fight.withdraw();
                if (!fight.started) fight.toggle();
                rev++;
              "
            >
              {{ fight.fleeing ? '撤离 ' + (fight.fleeing / 1000).toFixed(1) + 's' : '撤离 · 3s' }}
            </button>
          </div>
          <small
            >{{
              observed
                ? observed + ' · ' + (fight.kickReason(observed) || '按 F 踢击')
                : '先点敌人再按 F'
            }}
            · 近踢 2m · 失衡可追踢</small
          >
        </div>
      </div>
      <div v-if="report && fight.outcome && lab" class="end">
        <div>
          <h2>
            {{
              { victory: '威胁已清除', defeated: '重伤倒地', evacuated: '撤离成功' }[fight.outcome]
            }}
          </h2>
          <p>
            {{ (fight.time / 1000).toFixed(2) }} 秒　受伤 {{ fight.damageTaken }}　打断
            {{ fight.interrupts }} 次
          </p>
          <p>
            消耗手枪弹 {{ trialLoad(catalog, preset).ammo.pistol - fight.ammo.pistol }}　霰弹
            {{ trialLoad(catalog, preset).ammo.shotgun - fight.ammo.shotgun }}　踢击
            {{ fight.kicks }}　缺体等待 {{ (fight.energyWait / 1000).toFixed(2) }}s
          </p>
          <div class="history">
            <p v-for="(line, i) in fight.history" :key="i">{{ line }}</p>
          </div>
          <button v-if="lab" class="primary" @click="reset(preset)">重新整备</button>
        </div>
      </div>
    </div>
  </div>
</template>
<style scoped>
.command {
  position: fixed;
  inset: 0;
  z-index: 10010;
  overflow: auto;
  background: #060b0d;
  color: #e6eee9;
  font:
    14px/1.45 system-ui,
    sans-serif;
  color-scheme: dark;
}
.command * {
  box-sizing: border-box;
}
.deck {
  position: relative;
  width: min(100%, 1390px);
  height: 100%;
  min-height: 600px;
  margin: auto;
  display: grid;
  background: #0d1518;
}
header,
.row,
nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
header {
  background: #111c20;
  padding: 0 2%;
  border-bottom: 1px solid #526066;
  letter-spacing: 1px;
}
b {
  color: #efd299;
}
button {
  background: #18272c;
  border: 1px solid #3b5057;
  border-radius: 4px;
  color: #dce9e8;
  padding: 7px 11px;
  font: inherit;
  cursor: pointer;
}
button:hover:not(:disabled),
button.gold {
  border-color: #e2ba73;
  color: #ffe0a3;
  background: #393224;
}
button:disabled {
  opacity: 0.48;
  cursor: default;
}
.console .case {
  display: flex;
  align-items: center;
  justify-content: center;
}
.case :deep(canvas) {
  width: 100% !important;
}
.tray {
  display: flex;
  gap: 3px;
  flex-wrap: wrap;
  max-height: 90px;
  overflow: auto;
}
.detail {
  color: #c8e6df;
}
small {
  display: block;
  color: #a3bbbf;
  font-size: 12px;
}
.stats button {
  width: 100%;
  margin: 3px 0;
}
.primary {
  background: #edcf94;
  color: #181f21;
  font-weight: 700;
}
.history {
  max-height: 35vh;
  overflow: auto;
  font: 13px monospace;
  color: #bed0cd;
  margin-bottom: 14px;
}
progress.energy {
  accent-color: #eac077;
}
progress {
  display: block;
  accent-color: #8edebf;
  width: 100%;
  height: 10px;
}
p {
  margin: 8px 0;
}
.end {
  position: absolute;
  inset: 0;
  background: #060c0fd9;
  z-index: 200;
  display: grid;
  place-items: center;
}
.end > div {
  background: #152226;
  border: 1px solid #5a7476;
  padding: 30px;
  min-width: 330px;
}

.deck {
  grid-template-columns: minmax(0, 1fr) clamp(320px, 33vw, 420px);
  grid-template-rows: 50px 1fr;
}
header {
  grid-column: 1/-1;
}
main {
  position: relative;
  display: grid;
  grid-template-rows: 1fr auto;
  min-height: 0;
}
footer {
  padding: 8px 14px;
  background: #0c171a;
  border-top: 1px solid #495e60;
}
.race {
  position: absolute;
  bottom: 86px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
  background: #211811f5;
  border: 1px solid #b97846;
  border-radius: 6px;
  padding: 6px;
  z-index: 125;
}
.race b {
  color: #ffa57e;
  font-variant-numeric: tabular-nums;
}
.race button {
  font-variant-numeric: tabular-nums;
  padding: 6px;
}
.race button:not(:disabled) {
  border-color: #a9ddbd;
  color: #acf5d8;
}
.feed {
  margin-top: 5px;
  color: #bfdfda;
  height: 1.5em;
}
.log {
  position: absolute;
  inset: 10% 8% 18%;
  background: #071215f5;
  z-index: 130;
  padding: 15px;
  overflow: auto;
}
.console {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  border-left: 1px solid #485356;
  padding: 10px 0;
}
.console > div {
  padding: 0 14px;
  border: none;
  overflow: visible;
  min-height: auto;
}
.console .case {
  width: 100%;
  margin: auto;
  flex-shrink: 0;
}
.case :deep(canvas) {
  max-width: min(100%, 58vh);
  max-height: none;
  height: auto !important;
}
.orders {
  display: grid;
  gap: 6px;
  align-content: start;
  min-height: 92px !important;
}
.stats {
  padding-top: 5px !important;
}
@media (max-height: 700px), (max-width: 1060px) {
  .command {
    font-size: 12px;
  }
  .deck {
    grid-template-rows: 42px 1fr;
  }
  button {
    padding: 5px 6px;
  }
  p {
    margin: 4px 0;
  }
  .console {
    padding: 5px 0;
  }
  .console > div {
    padding: 0 8px;
  }
  .orders {
    min-height: 80px !important;
    gap: 4px;
  }
  .case :deep(canvas) {
    max-width: min(100%, 52vh);
  }
  header {
    letter-spacing: 0;
  }
  footer {
    padding: 6px;
  }
}
</style>
