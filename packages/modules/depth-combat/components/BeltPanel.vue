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
import { BeltFight, trialBoard, trialLoad, type BeltWeapon, type Loadout } from '../engine/belt';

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
  return (
    !b.focus.enemy &&
    !b.guns.some((g) => g.order) &&
    !b.fleeing &&
    !b.strikes.length &&
    !b.pending &&
    !b.consumed.length
  );
}
const rev = ref(0);
const observed = ref('');
const records = ref(false);
const replacing = ref('');
const receipt = ref('');
let receiptUntil = 0;
function acknowledge(message: string) {
  hint.value = '';
  receipt.value = message;
  receiptUntil = fight.value.time + 1700;
}
function pause() {
  if (!fight.value.paused && !fight.value.outcome) toggle();
}
function lostFocus() {
  pause();
  hint.value = '窗口失焦 · 按空格继续';
}
function visibility() {
  if (document.hidden) lostFocus();
}
function openLog() {
  pause();
  records.value = true;
}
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
  replacing.value = receipt.value = '';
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
      b.log('武器离开背包 · 该指派已解除');
    if (b.guns.some((g) => !old.guns.some((p) => p.uid === g.uid)))
      b.log('武器已放入背包 · 请点选握持');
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
  pause();
  if (window.confirm('放弃本次战斗并返回整备？')) reset(preset.value);
}
function join() {
  const g = gun();
  if (g) {
    g.order = undefined;
    g.intercept = undefined;
    g.waiting = !fight.value.focus.enemy;
    acknowledge(g.name + ' 已归队');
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
function select(uid: string | null, old = selected.value, all = false) {
  const b = fight.value;
  if (edit.value || b.outcome || b.fleeing) return;
  hint.value = '';
  if (uid && b.supplies.some((i) => i.uid === uid)) {
    if (!b.started) hint.value = '交战后可用';
    else {
      const cancel = b.pending?.id === uid;
      b.orderAction(uid);
      acknowledge(
        b.pending?.id === uid ? '已收到 · 使用背包物品' : cancel ? '已取消使用' : b.history[0],
      );
    }
  } else {
    const g = b.guns.find((w) => w.uid === uid);
    if (!g) return;
    const missing = b.used + g.cost - b.cap;
    const active = b.guns.filter((w) => w.active);
    if (
      !g.active &&
      !all &&
      missing > 0 &&
      g.cost <= b.cap &&
      active.length > 1 &&
      !active.some((w) => w.uid === old && w.cost >= missing)
    ) {
      pause();
      replacing.value = g.uid;
      hint.value = active.some((w) => w.cost >= missing)
        ? '选择要挂起的武器 · 其他指派保留'
        : '单把武器腾不出 ' +
          missing +
          ' 点 · 需要同时挂起 ' +
          active.map((w) => w.name).join('、');
      return;
    }
    if (b.switchTo(g.uid, old, all)) {
      selected.value = g.uid;
      acknowledge(
        '已选 #' + (b.guns.indexOf(g) + 1) + g.name + ' · 点部位独立指派，Esc 返回集火模式',
      );
    } else hint.value = b.history[0];
    replacing.value = '';
  }
  rev.value++;
}
function replacement() {
  return fight.value.guns.find((g) => g.uid === replacing.value);
}
function observe(id: string) {
  if (!id || edit.value) return;
  observed.value = id;
  acknowledge('仅观察 ' + id + ' · 原有指派保留');
}
function kick() {
  const b = fight.value;
  if (edit.value) return;
  hint.value = b.kickReason(observed.value);
  if (!hint.value) {
    b.orderAction('kick', observed.value);
    acknowledge(b.pending?.id === 'kick' ? '已收到 · 踢击 ' + observed.value : '已取消踢击');
  }
  rev.value++;
}
function aim(id: string, part: Part) {
  const b = fight.value;
  if (edit.value || !b.used || b.fleeing) {
    hint.value = b.fleeing ? '撤离中' : '请先握持武器';
    return;
  }
  b.aim(id, part, selected.value);
  acknowledge('已收到 · ' + b.history[0]);
  selected.value = '';
  rev.value++;
}
function toggle() {
  if (edit.value || records.value || replacing.value) return;
  hint.value = '';
  fight.value.toggle();
  last = performance.now();
  rev.value++;
}
function threats() {
  const b = fight.value;
  return b.living
    .filter((e) => e.spec.ranged && b.known(e).some((a) => a.part === 'hand'))
    .sort(
      (a, b) =>
        (a.charge ? a.spec.windup - a.charge : Infinity) -
        (b.charge ? b.spec.windup - b.charge : Infinity),
    );
}
function seconds(ms: number) {
  return (ms / 1000).toFixed(2) + 's';
}
function reason(g: BeltWeapon) {
  const e = threats()[0];
  if (!e?.charge) return '等待蓄力';
  if (g.ammo && !fight.value.ammo[g.ammo]) return '缺弹';
  const why = fight.value.blockReason(g, e);
  return why === '敌先结算' ? '来不及 · 敌先出手' : why;
}
function interrupt(g?: BeltWeapon) {
  const b = fight.value,
    e = threats()[0];
  if (!e) {
    hint.value = '没有可打断的敌人';
    return;
  }
  if (!g) {
    hint.value = '请选择握持中的武器';
    return;
  }
  if (g.intercept === e.uid) {
    g.intercept = undefined;
    acknowledge('已撤销单发');
  } else if (reason(g)) hint.value = reason(g);
  else {
    b.intercept(e, g);
    acknowledge('已收到 · ' + g.name + ' 单发打断 ' + e.uid + '，命中后归队');
  }
  rev.value++;
}
function shortcut() {
  const active = fight.value.guns.filter((g) => g.active);
  return (
    gun() ??
    active.find((g) => g.intercept) ??
    active.filter((g) => !reason(g)).sort((a, b) => fight.value.eta(a) - fight.value.eta(b))[0] ??
    active[0]
  );
}
function key(e: KeyboardEvent) {
  if (e.repeat && e.code === 'Enter') {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || fight.value.outcome) return;
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
  if (!digit && !['KeyF', 'KeyQ', 'Escape', 'Space'].includes(e.code)) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.repeat) return;
  if (e.code === 'Escape') {
    if (records.value) records.value = false;
    else if (replacing.value) replacing.value = '';
    else if (pick.value) pick.value = null;
    else if (edit.value) changeMode();
    else selected.value = '';
    acknowledge('已退出当前模式 · 既有指令保留');
    return;
  }
  if (records.value || replacing.value || edit.value) return;
  if (digit) select(fight.value.guns[Number(digit[1]) - 1]?.uid ?? null);
  else if (e.code === 'KeyF') kick();
  else if (e.code === 'KeyQ') interrupt(shortcut());
  else toggle();
}
function order(g: BeltWeapon) {
  const o = fight.value.current(g);
  return g.waiting
    ? '待命'
    : (g.intercept ? '单发 ' : g.order ? '独立 ' : '集火 ') + o.enemy + labels[o.part];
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
        flash: !b.paused && !reduced && b.time - g.fired < 160,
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
      !b.paused &&
      !reduced &&
      !!star &&
      b.guns.some((g) => g.uid === star.targetUid && b.time - g.fired < 160);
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
  if (b.time >= receiptUntil) receipt.value = '';
  if (b.strikes[0]?.seq !== seq) hint.value = '';
  rev.value++;
  if (!species()) observed.value = b.living[0]?.uid ?? '';
  if (!gun()?.active) selected.value = '';
  if (b.outcome)
    finishTimer = window.setTimeout(() => {
      report.value = true;
      if (!lab) emit('finish', b);
    }, 620);
}
const host = window as unknown as Record<string, unknown>;
onMounted(() => {
  window.addEventListener('keydown', key, true);
  window.addEventListener('blur', lostFocus);
  document.addEventListener('visibilitychange', visibility);
  last = performance.now();
  timer = window.setInterval(() => {
    const now = performance.now();
    if (document.hidden || !document.hasFocus()) {
      if (!fight.value.paused && !fight.value.outcome) lostFocus();
    } else if (!records.value && !replacing.value) step(Math.min(250, now - last) * speed.value);
    last = now;
  }, 25);
  if (props.debug) {
    host.advanceTime = step;
    host.render_game_to_text = () =>
      JSON.stringify({
        ...fight.value,
        speed: speed.value,
        board: undefined,
        observed: observed.value,
        selected: selected.value,
      });
  }
});
onUnmounted(() => {
  window.removeEventListener('keydown', key, true);
  window.removeEventListener('blur', lostFocus);
  document.removeEventListener('visibilitychange', visibility);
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
      <header :inert="records || !!replacing">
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
      <main :inert="records || !!replacing">
        <TrackField
          :fight="fight"
          :revision="rev"
          :selected="selected"
          :hover="hover"
          :observed="observed"
          @observe="observe"
          @kick="kick"
        />
        <footer>
          <div class="row sight">
            <b
              >观察　{{
                species()
                  ? observed +
                    ' ' +
                    species()?.spec.name +
                    ' · ' +
                    species()?.distance.toFixed(1) +
                    'm'
                  : '点敌人查看'
              }}</b
            >
            <div class="parts">
              <button
                v-for="a in species() ? fight.known(species()!) : []"
                :key="a.part"
                :data-testid="'target-' + observed + '-' + a.part"
                :disabled="edit || !!fight.fleeing"
                @click="aim(observed, a.part)"
              >
                {{ labels[a.part] }}
                <small>{{
                  { head: '近距增伤', body: '稳定', hand: '打断', legs: '削架势' }[a.part]
                }}</small>
              </button>
            </div>
            <button @click="openLog">战斗记录</button>
          </div>
          <div class="row">
            <b
              >{{
                gun() ? '单武器 #' + (fight.guns.indexOf(gun()!) + 1) + ' ' + gun()?.name : '集火组'
              }}
              → 点部位下令</b
            >
            <span
              >集火
              {{ fight.focus.enemy ? fight.focus.enemy + labels[fight.focus.part] : '未指定' }} ·
              独立指派保留</span
            >
            <button v-if="gun()" @click="selected = ''">取消选择 Esc</button>
            <button
              @click="
                fight.rally();
                selected = '';
                acknowledge('全员已归队');
                rev++;
              "
            >
              全员集火
            </button>
          </div>
          <div class="row" v-if="lab">
            <button v-if="lab" @click="training(!fight.teaching)">
              {{ fight.teaching ? '全部已知' : '教学演示' }}
            </button>
            <button v-if="lab && fight.teaching" :disabled="!species()" @click="teach">
              教官指导
            </button>
            <button v-if="lab && fight.teaching" @click="training(true)">重置知识</button>
          </div>
          <div class="feed" role="status">
            {{ hint || receipt || '点敌人只观察　·　点击武器或按数字键选用 / 换握　·　Esc 取消' }}
          </div>
          <div class="result">{{ fight.strikes[0] ? describe(fight.strikes[0]) : '等待交锋' }}</div>
        </footer>
      </main>
      <div v-if="records || replacing" class="end">
        <div role="dialog" aria-modal="true" v-if="records">
          <button @click="records = false">关闭记录 · Esc</button>
          <div class="history">
            <p v-for="(line, i) in fight.history" :key="i">{{ line }}</p>
          </div>
        </div>
        <div v-else-if="replacement()" role="dialog" aria-modal="true">
          <h2>换握 {{ replacement()?.name }} · 需要 {{ replacement()?.cost }} 点</h2>
          <p class="feed">{{ hint }}</p>
          <template v-for="(g, i) in fight.guns" :key="g.uid">
            <button
              v-if="g.active && fight.used - g.cost + replacement()!.cost <= fight.cap"
              @click="select(replacing, g.uid)"
            >
              替换 #{{ i + 1 }} {{ g.name }}
            </button>
          </template>
          <button
            v-if="
              !fight.guns.some(
                (g) => g.active && fight.used - g.cost + replacement()!.cost <= fight.cap,
              )
            "
            @click="select(replacing, '', true)"
          >
            替换全部握持武器
          </button>
          <button
            @click="
              replacing = '';
              hint = '';
            "
          >
            取消 · Esc
          </button>
        </div>
      </div>
      <div class="console" :inert="records || !!replacing">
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
            <b>战术背包　{{ fight.used }} / {{ fight.cap }} 控制点</b>
            <button v-if="preparing()" @click="changeMode">
              {{ edit ? '完成整理' : '整理背包' }}
            </button>
            <small v-else>托盘无效 · 数字键换握</small>
          </div>
        </div>
        <div class="case" :class="{ compact: fight.board.rows <= 3 }">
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
            <p>点击物品再点空格放置，右键旋转。</p>
            <div class="row">
              <button :disabled="!pick" @click="rotate">旋转</button>
              <button :disabled="pick?.mode !== 'board'" @click="place(0, 0, true)">
                移入托盘
              </button>
              <button @click="pick = null">取消</button>
            </div>
            <p>托盘 · {{ hint || '托盘内物品停用' }}</p>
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
            <b data-testid="next-shot">下一发　{{ fight.nextShot }}</b>
            <div class="race" v-if="threats()[0]">
              <strong
                >{{ threats()[0].uid }} 飞斧 ·
                {{
                  threats()[0].charge
                    ? '蓄力 ' + seconds(threats()[0].spec.windup - threats()[0].charge)
                    : '未蓄力'
                }}</strong
              >
              <span
                >Q 单发打断
                {{ shortcut() ? '#' + (fight.guns.indexOf(shortcut()!) + 1) : '' }}</span
              >
            </div>
            <div
              v-for="(g, i) in fight.guns"
              :key="g.uid"
              class="weapon"
              :class="{ held: g.active }"
            >
              <button
                :class="{ gold: selected === g.uid }"
                :data-testid="'weapon-' + i"
                @click="select(g.uid)"
                :disabled="!!fight.fleeing"
              >
                <b>{{ i + 1 }}　{{ g.name }}</b
                >　{{ g.active ? order(g) : '换握 · ' + g.cost + '点' }}
                <span>{{
                  g.active ? fight.waitReason(g) || seconds(fight.eta(g)) : g.range + 'm'
                }}</span>
              </button>
              <button
                v-if="g.active && threats().length"
                :data-testid="'interrupt-' + i"
                :disabled="!g.intercept && !!reason(g)"
                @click="interrupt(g)"
                class="single"
                :class="{ available: !reason(g) }"
              >
                {{ g.intercept ? '取消单发' : reason(g) || '单发打断' }}
              </button>
            </div>
            <div class="row options" v-if="!fight.pending">
              <template v-if="gun()">
                <span
                  >#{{ fight.guns.indexOf(gun()!) + 1 }} {{ gun()?.name }} · {{ gun()?.range }}m ·
                  {{ gun()?.cost }}点</span
                >
                <button
                  @click="
                    fight.hold(selected);
                    selected = '';
                    acknowledge(fight.history[0]);
                    rev++;
                  "
                >
                  挂起
                </button>
                <button @click="join">归队</button>
              </template>
              <small v-else>点武器独立指派 · 数字键换握 · Esc 取消</small>
            </div>
            <div class="row pending" v-if="fight.pending">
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
                  acknowledge('已取消预选');
                  rev++;
                "
              >
                取消
              </button>
            </div>
          </template>
        </div>
        <div v-if="!edit" class="stats">
          <button class="primary" :disabled="edit" data-testid="track-toggle" @click="toggle">
            {{ !fight.started ? '开始交战' : fight.paused ? '继续' : '暂停' }}　空格
          </button>
          <div class="row">
            <button data-testid="kick" :disabled="!!fight.kickReason(observed)" @click="kick">
              F · <span v-if="species()?.down">追踢</span
              ><span v-else>{{
                fight.kickWait
                  ? '踢击 ' + (fight.kickWait / 1000).toFixed(1) + 's'
                  : '踢击 −' + fight.rules.kick.cost
              }}</span>
            </button>
            <button
              v-if="enc.canEvacuate"
              :disabled="edit"
              @click="
                fight.withdraw();
                if (fight.paused) toggle();
                rev++;
              "
            >
              {{
                fight.fleeing ? '撤离 ' + (fight.fleeing / 1000).toFixed(1) + 's' : '退回外廊 · 3s'
              }}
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
  width: min(100%, 1740px);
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
  grid-template-columns: minmax(0, 1fr) clamp(385px, 33vw, 466px);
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
.race,
.weapon,
.parts {
  display: flex;
  align-items: center;
  gap: 6px;
}
.race {
  justify-content: space-between;
  background: #33231c;
  border-left: 3px solid #fc946a;
  padding: 6px 9px;
  color: #ffbf94;
}
.weapon button {
  padding: 7px;
  white-space: nowrap;
}
.weapon button:first-child {
  flex: 1;
  text-align: left;
}
.weapon span {
  float: right;
  color: #acf1d9;
}
.weapon .single {
  font-size: 13px;
  color: #ffdc9a;
  border-color: #bba173;
}
.single:disabled {
  opacity: 1;
  color: #c4cfd0;
  border-color: #38474b;
  background: #101b1f;
}
.options {
  min-height: 34px;
}
.options button,
footer button {
  padding: 5px 11px;
}
.parts small {
  display: inline;
  color: #bbcecd;
}
.sight {
  padding-bottom: 8px;
  margin-bottom: 6px;
  border-bottom: 1px solid #364e50;
}
.sight b {
  min-width: 165px;
}
.result {
  color: #f0d4a3;
  min-height: 1.5em;
}
footer,
.orders {
  font-variant-numeric: tabular-nums;
}
.pending {
  min-height: 34px;
  color: #ffda99;
}
.feed {
  margin-top: 5px;
  color: #bfdfda;
  height: 1.5em;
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
  max-width: min(100%, 48vh);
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
    max-width: min(100%, 40vh);
  }
  header {
    letter-spacing: 0;
  }
  footer {
    padding: 6px;
  }
}
@media (max-height: 800px) {
  .console {
    font-size: 13px;
  }
  .console button {
    padding: 5px 7px;
  }
  .console .case :deep(canvas) {
    max-width: min(100%, 39vh);
  }
  .console .case.compact :deep(canvas) {
    max-width: min(100%, 53vh);
  }
  .orders {
    gap: 4px;
  }
}
@media (min-height: 900px) {
  .command {
    font-size: 16px;
  }
  footer {
    padding: 16px 24px;
  }
  .sight {
    margin-bottom: 12px;
    padding-bottom: 12px;
  }
  .weapon button {
    padding: 10px;
  }
}
.held button:first-child {
  border-left: 3px solid #8edabc;
  background-color: #193433;
}
.held button.gold {
  border-color: #e5bc77;
  background: #393224;
}
.weapon .available {
  background: #ffdb93;
  color: #1b2521;
  font-weight: 700;
}
.weapon .available:hover:enabled {
  background: #fff0c4;
  color: #1b2521;
}
.weapon button:first-child:hover:enabled {
  border-color: #f5cf93;
}
.weapon button span {
  font-weight: 600;
}
[data-testid='next-shot'] {
  font-size: 1.08em;
  line-height: 1.7;
}
.console {
  background: linear-gradient(165deg, #162629 0%, #0b1316 60%);
}
.feed {
  color: #b9d7d5;
}
.primary:hover:enabled {
  background: #fff1c6;
  color: #121a1b;
}
</style>
