<script setup lang="ts">
import { ref, shallowRef, onMounted, onUnmounted } from 'vue';
import type { DepthEncounterDef, GridCaseCatalog } from '../../../schema/index';
import { AttacheCaseBoard, type SerializedCaseState } from '../../../shared/case/engine/case-board';
import CaseCanvas from '../../../shared/case/components/CaseCanvas.vue';
import { ActionFight } from '../engine/action';
import { trialLoad, type Loadout, type BeltWeapon } from '../engine/belt';
import { describe, labels, type Part } from '../engine/track';
import { snapshot, type HudIntent } from '../hud';
import TrackField from './TrackField.vue';
const props = defineProps<{
  enc: DepthEncounterDef;
  catalog: GridCaseCatalog;
  initial?: SerializedCaseState;
  supplied?: { pistol: number; repair: number };
  load?: Loadout;
  debug?: boolean;
  labPreset?: 1 | 2 | 3;
  session?: ActionFight;
  breakdown?: boolean;
}>();
const emit = defineEmits<{ finish: [fight: ActionFight] }>();
const labelFor = (part: Part) => labels[part];
const lab = !props.session && !props.load;
function create(kind = 1) {
  if (props.session) return props.session;
  const board = AttacheCaseBoard.deserialize(props.initial, props.catalog);
  const enc = JSON.parse(JSON.stringify(props.enc)) as DepthEncounterDef;
  if (lab) {
    const spare = board.tray.find((i) => board.getDef(i)?.grip);
    if (spare) board.placeFromTray(spare.uid, 2, 2, 1);
    if (kind !== 3) enc.wave = enc.wave.slice(0, 1);
    if (kind === 2) {
      const spec = enc.track!.enemies[enc.wave[0].archetypeId];
      spec.hidden = true;
      spec.elite = true;
      spec.anatomy = [...(spec.anatomy ?? []), { part: 'weak', x: 0.3, y: 0.5 }];
    }
    if (kind === 3) {
      const pistol = board.placed.find((i) => board.getDef(i)?.weaponId === 'pistol')!;
      const long = board.placed.find((i) => board.getDef(i)?.weaponId === 'shotgun')!;
      board.moveToTray(long.uid);
      const core = board.placed.find((i) => board.getDef(i)?.shieldMs)!;
      board.moveOnBoard(core.uid, 2, 0, 0);
      board.autoPlaceInBoard(pistol.id);
    }
  }
  const b = new ActionFight(enc, board, props.load ?? trialLoad(props.catalog, 0));
  b.readyWeapon();
  b.toggle();
  return b;
}
const b = shallowRef(create(props.labPreset));
const selected = ref(b.value.guns.find((g) => g.active)?.uid ?? '');
const pointed = ref('');
const observed = ref(''),
  rev = ref(0),
  binding = ref(0),
  hint = ref('');
const gun = (id: string) => b.value.guns.find((g) => g.uid === id);
const active = () => b.value.guns.filter((g) => g.active);
const def = (id: string) =>
  b.value.board.getDef(b.value.board.placed.find((i) => i.uid === id)?.id ?? '');
const sec = (n: number) => Math.max(0, n / 1000).toFixed(1) + 's';
const grade = (g?: BeltWeapon) => Math.max(g?.grade ?? 1, g?.ammoGrade ?? 1);
function footprint(uid: string) {
  const f = b.value,
    board = f.board;
  const origin = board.placed.find((i) => i.uid === uid)!;
  const cells = [origin, ...f.neighbors(uid)].flatMap((i) =>
    board.cells(i).map((cell) => ({ ...cell, id: i.uid })),
  );
  const x = Math.min(...cells.map((i) => i.x)),
    y = Math.min(...cells.map((i) => i.y));
  return cells.map((i) => ({ col: i.x - x + 1, row: i.y - y + 1, id: i.id }));
}
function weaponName(g: BeltWeapon) {
  const same = b.value.guns.filter((other) => other.name === g.name);
  return same.length === 1 ? g.name : g.name + ' ' + (same.indexOf(g) + 1);
}
function warning() {
  const f = b.value,
    left = warnings()[0];
  if (f.living.some((e) => f.defended.has(e.uid) && f.windup(e) - e.charge === left))
    return '已防御';
  if (f.bladeUntil > f.time) return '拔刀中';
  if (f.guardUntil > f.time) return '格挡中';
  if (f.nextGuard > f.time) return '收势';
  if (left > f.tuning.guard) return '来袭';
  if (f.knife < f.tuning.guardCost || !f.blade) return '勉强招架';
  return f.living.some(
    (e) => e.charge && f.windup(e) - e.charge === left && left <= f.perfectWindow(e),
  ) && f.time >= f.resumeUntil
    ? '弹反！'
    : '格挡';
}
const warnings = () =>
  b.value.living
    .filter((e) => e.charge && !b.value.whiffs.has(e.uid))
    .map((e) => b.value.windup(e) - e.charge)
    .sort((a, z) => a - z);
const preview = (g?: BeltWeapon) =>
  g ? b.value.overridesFor(g, selected.value).map(weaponName).join(' + ') : '';
const name = (id: string) => (gun(id) ? weaponName(gun(id)!) : (def(id)?.name ?? '空'));
function itemIcon(id: string) {
  const src = def(id)?.icon;
  if (!src) return '';
  return /^(https?:|data:|blob:|\/)/.test(src) ? src : import.meta.env.BASE_URL + src;
}
const icon = (id: string) =>
  def(id)?.glyph ?? (def(id)?.shieldMs ? '⬡' : def(id)?.use === 'flash' ? '✷' : '◇');
function activate(id: string) {
  const f = b.value;
  if (f.paused || f.outcome || !id || f.consumed.includes(id)) return;
  if (gun(id)) {
    if (!f.switchTo(id, selected.value)) return f.log('无法握持 · 检查武器状态');
  }
  if (id !== selected.value) f.preselected = undefined;
  selected.value = id;
  rev.value++;
}
function aim(enemy: string, part: Part, once: boolean) {
  const f = b.value,
    id = selected.value;
  observed.value = enemy;
  if (gun(id)) f.target(id, enemy, part, once);
  else if (def(id)?.use === 'flash') {
    f.flash(id);
    selected.value = active()[0]?.uid ?? '';
  } else if (id && !f.fleeing) {
    f.orderAction(id);
    selected.value = active()[0]?.uid ?? '';
  } else f.log('请先选择快捷栏武器');
  rev.value++;
}
function dispatch(intent: HudIntent) {
  const f = b.value;
  if (f.outcome) return;
  if (intent.type === 'pause') return pause();
  if (intent.type === 'release') return f.release();
  if (f.paused) {
    if (intent.type === 'bind') f.bind(intent.uid, intent.index);
    if (intent.type === 'blade') f.swapBlade(intent.uid);
    if (intent.type === 'intel') {
      const foe = f.living.find((e) => e.uid === intent.enemy);
      if (foe) f.unlock(foe);
    }
  } else {
    if (intent.type === 'aim') aim(intent.enemy, intent.part, false);
    if (intent.type === 'cancel') f.preselected = undefined;
    if (intent.type === 'slot') activate(f.slots[intent.index]);
    if (intent.type === 'guard') f.defend();
    if (intent.type === 'withdraw') f.withdraw();
    if (intent.type === 'execute') {
      const foe = f.living.find((e) => e.uid === intent.enemy);
      if (foe) f.execute(foe);
    }
  }
  rev.value++;
}
function pause() {
  b.value.toggle();
  rev.value++;
  last = performance.now();
}
const showResult = ref(false);
const ending = ref(false);
function victoryComplete() {
  if (ending.value || b.value.outcome !== 'victory') return;
  ending.value = true;
  finish = window.setTimeout(() => {
    if (lab) showResult.value = true;
    else emit('finish', b.value);
  }, 260);
}
function reset(kind: number) {
  ending.value = false;
  showResult.value = false;
  pointed.value = '';
  clearTimeout(finish);
  finish = 0;
  b.value = create(kind);
  selected.value = active()[0]?.uid ?? '';
  observed.value = '';
  rev.value++;
}
function key(e: KeyboardEvent) {
  if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
  const n = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
  if (!n && !['KeyF', 'KeyS', 'Tab', 'Space', 'Escape'].includes(e.code)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.repeat || b.value.outcome) return;
  const f = b.value;
  if (e.code === 'Tab' || e.code === 'Escape') pause();
  else if (!f.paused) {
    if (e.code === 'KeyF') {
      const target = f.executionTarget(pointed.value);
      if (target) f.execute(target);
    }
    if (e.code === 'Space') f.defend();
    if (e.code === 'KeyS') f.withdraw();
    if (n) activate(f.slots[Number(n[1]) - 1]);
  }
  rev.value++;
}
function up(e: KeyboardEvent) {
  if (e.code === 'KeyS') {
    b.value.release();
    rev.value++;
  }
}
function blur() {
  b.value.release();
  if (!b.value.paused && !b.value.outcome) pause();
}
function hide() {
  if (document.hidden) blur();
}
let last = 0,
  raf = 0,
  finish = 0;
function step(ms: number) {
  const f = b.value;
  if (f.paused || finish || showResult.value || (f.outcome && ending.value)) return;
  if (!f.outcome) f.advance(ms);
  if (gun(selected.value)?.active === false) selected.value = active()[0]?.uid ?? '';
  rev.value++;
  if (f.outcome) {
    if (f.outcome === 'victory') return;
    if (!lab) finish = window.setTimeout(() => emit('finish', f), 550);
    else showResult.value = true;
  }
}
let shown = 0,
  freezeUntil = 0;
function loop(now: number) {
  const strike = b.value.strikes[0];
  if (props.breakdown && strike && strike.seq !== shown) {
    shown = strike.seq;
    if (strike.hp || strike.effects.includes('完美弹反'))
      freezeUntil = now + (strike.kind === 'spread' ? 90 : 60);
  }
  if (now >= freezeUntil) step(Math.max(0, now - last) * b.value.tuning.pace);
  last = now;
  raf = requestAnimationFrame(loop);
}
const host = window as unknown as Record<string, unknown>;
onMounted(() => {
  window.addEventListener('keydown', key, true);
  window.addEventListener('keyup', up, true);
  window.addEventListener('blur', blur);
  document.addEventListener('visibilitychange', hide);
  last = performance.now();
  raf = requestAnimationFrame(loop);
  if (props.debug || lab) {
    host.advanceTime = step;
    host.render_game_to_text = () =>
      JSON.stringify({
        ...b.value,
        pursuit: [...b.value.pursuit.keys()],
        board: undefined,
        cores: [...b.value.cores.values()],
        selected: selected.value,
        known: [...b.value.knownTypes],
      });
  }
});
onUnmounted(() => {
  clearTimeout(finish);
  cancelAnimationFrame(raf);
  window.removeEventListener('keydown', key, true);
  window.removeEventListener('keyup', up, true);
  window.removeEventListener('blur', blur);
  document.removeEventListener('visibilitychange', hide);
  if (host.advanceTime === step) {
    delete host.advanceTime;
    delete host.render_game_to_text;
  }
});
</script>
<template>
  <slot
    v-if="$slots.hud"
    name="hud"
    :frame="rev"
    :state="snapshot(b, selected, name)"
    :send="dispatch"
  />
  <div
    v-else
    class="command"
    data-testid="track"
    :data-frame="rev"
    :class="{
      alarm: !b.paused && warnings().length,
      urgent: !b.paused && warnings()[0] <= b.tuning.guard,
    }"
  >
    <header :inert="b.paused || !!b.outcome">
      <strong>{{ lab ? '战术训练场' : enc.name }}</strong>
      <template v-if="lab"
        ><button
          v-for="(title, i) in ['普通战', '未知精英', '多怪撤退']"
          :key="title"
          @click="reset(i + 1)"
        >
          {{ title }}
        </button></template
      >
      <slot />
      <span class="fill"></span>
      <span>生命 {{ b.hp }} / {{ b.maxHp }}</span
      ><meter :value="b.hp" :max="b.maxHp" />
      <span>体力 {{ Math.floor(b.stamina) }}</span>
      <button @click="pause">Tab · 手提箱</button>
    </header>
    <div v-if="ending" class="fadeOut"></div>
    <TrackField
      @complete="victoryComplete"
      :inert="b.paused || !!b.outcome"
      :fight="b"
      :revision="rev"
      :selected="selected"
      :observed="observed"
      :pointed="pointed"
      @point="pointed = $event"
      hover=""
      @observe="observed = $event"
      @aim="aim"
      @execute="
        (e) => {
          if (!b.execute(e)) b.log('处决不可用 · 检查刀具或撤离状态');
        }
      "
    />
    <section class="slices" :inert="b.paused || !!b.outcome">
      <article
        v-for="g in active()"
        :key="g.uid"
        :class="{
          selected: selected === g.uid,
          charged: b.available(g) && b.time - (b.readyAt.get(g.uid) ?? -1000) < 360,
        }"
        :data-grade="grade(g)"
      >
        <div class="foot" aria-hidden="true">
          <i
            v-for="cell in footprint(g.uid)"
            :key="cell.col + '-' + cell.row"
            :style="{ gridColumn: cell.col, gridRow: cell.row }"
            :class="{ mod: cell.id !== g.uid, off: (b.cores.get(cell.id)?.ready ?? 0) > b.time }"
          />
        </div>
        <button class="weapon" @click="activate(g.uid)">
          <b
            ><small v-if="grade(g) > 1" class="rare"
              >珍贵 {{ g.ammoGrade === 3 ? 'Ⅲ' : 'Ⅱ' }}</small
            >
            <img v-if="itemIcon(g.uid)" :src="itemIcon(g.uid)" alt="" /><template v-else>{{
              icon(g.uid)
            }}</template>
            {{ weaponName(g) }}　{{
              g.ammo ? '余弹 ' + b.ammo[g.ammo] : '耐久 ' + b.durability[g.uid]
            }}</b
          >
          <span
            >{{
              g.delay
                ? '拔枪 ' + sec(g.delay)
                : g.progress >= g.cooldown
                  ? g.status
                  : sec(g.cooldown - g.progress)
            }}
            ·
            {{
              b.preselected?.weapon === g.uid
                ? '已预选 ' + b.preselected.enemy + ' ' + labels[b.preselected.part]
                : g.order
                  ? g.order.enemy + ' ' + labels[g.order.part]
                  : '待指定'
            }}
            {{ g.once ? '↗ ' + labels[g.once.part] : '' }}</span
          >
          <progress
            :value="g.delay ? b.tuning.draw - g.delay : g.progress"
            :max="g.delay ? b.tuning.draw : g.cooldown"
          />
        </button>
        <span
          v-for="i in b.neighbors(g.uid)"
          :key="i.uid"
          class="core"
          :class="{
            off: (b.cores.get(i.uid)?.ready ?? 0) > b.time,
            proc: breakdown && b.time - (b.triggeredAt.get(i.uid) ?? -1000) < 600,
          }"
        >
          {{ icon(i.uid) }} {{ def(i.uid)?.name }}
          <small v-if="b.cores.has(i.uid)">{{
            b.cores.get(i.uid)!.ready > b.time ? sec(b.cores.get(i.uid)!.ready - b.time) : '就绪'
          }}</small></span
        >
      </article>
    </section>
    <div class="line">
      <b v-if="warnings().length" class="warn">空格　{{ warning() }}　{{ sec(warnings()[0]) }}</b>
      <span v-else-if="b.blindUntil > b.time">致盲 {{ sec(b.blindUntil - b.time) }}</span>
      <span v-else>{{
        b.fleeing ? '撤离中 · 停火' : selected ? name(selected) + ' · 点部位使用' : '数字键抬枪'
      }}</span>
      <span class="log">{{
        hint ||
        (b.retreat && !b.fleeing
          ? b.grace
            ? '进度保留 ' + sec(b.grace)
            : '撤离进度衰减中'
          : b.history[0])
      }}</span>
      <span>{{
        b.preselected ? '右键取消预选' : b.fleeing ? '松开停止撤离' : '点选部位 · 单次使用'
      }}</span>
    </div>
    <div v-if="breakdown" class="ledger" :key="b.strikes[0]?.seq">
      <template v-if="b.strikes[0]">
        <b>{{ b.strikes[0].calculation }}</b>
        <span>{{ b.strikes[0].effects.join(' · ') }}</span>
      </template>
      <span v-else>五米内打头增伤　·　打腿减速破势　·　蓄力时打手截击　·　Tab 查看记录</span>
    </div>
    <footer :inert="b.paused || !!b.outcome">
      <button class="defense" @click="b.defend()">
        <b>空格　{{ b.blade ? name(b.blade) : '徒手' }} · {{ b.knife }}</b>
        <span>{{
          b.bladeUntil > b.time
            ? '拔刀 ' + sec(b.bladeUntil - b.time)
            : b.guardUntil > b.time
              ? '格挡中'
              : b.nextGuard > b.time
                ? '收势 ' + sec(b.nextGuard - b.time)
                : !b.knife || !b.blade
                  ? '勉强招架'
                  : b.resumeUntil > b.time
                    ? '仅普通格挡'
                    : '防御就绪'
        }}</span>
        <progress
          v-if="b.bladeUntil > b.time"
          :value="b.tuning.bladeDraw - b.bladeUntil + b.time"
          :max="b.tuning.bladeDraw"
        />
      </button>
      <button
        v-for="(id, i) in b.slots"
        :key="i"
        :data-testid="'slot-' + (i + 1)"
        :data-grade="grade(gun(id))"
        :disabled="!id || b.consumed.includes(id)"
        :class="{ selected: id && id === selected }"
        @click="activate(id)"
        @mouseenter="hint = preview(gun(id)) ? '替换 ' + preview(gun(id)) : ''"
        @mouseleave="hint = ''"
      >
        <b
          >{{ i + 1 }}　<img v-if="itemIcon(id)" :src="itemIcon(id)" alt="" /><template v-else>{{
            id ? icon(id) : '·'
          }}</template>
          {{ name(id) }}</b
        >
        <span>{{
          b.consumed.includes(id)
            ? '耗尽'
            : preview(gun(id))
              ? '换下 ' + preview(gun(id))
              : gun(id)
                ? gun(id)?.active
                  ? '握持'
                  : '待命'
                : id
                  ? '使用'
                  : '—'
        }}</span>
      </button>
      <button
        v-if="b.canLeave"
        @pointerdown="
          ($event.currentTarget as HTMLElement).setPointerCapture($event.pointerId);
          b.withdraw();
        "
        @lostpointercapture="b.release()"
        @pointerup="b.release()"
      >
        <b
          >S　{{
            b.retreat
              ? (b.retreat / 1000).toFixed(1) + ' / ' + b.tuning.exit / 1000 + 's'
              : '按住撤离'
          }}</b
        ><progress :max="b.tuning.exit" :value="b.retreat" />
      </button>
    </footer>

    <div v-if="b.paused" class="pause" role="dialog" aria-modal="true" aria-label="战术暂停">
      <main>
        <header>
          <strong>手提箱　/　{{ b.started ? '战术暂停' : '整备' }}</strong
          ><span class="fill"></span><slot /><button @click="pause">
            Tab · {{ b.started ? '返回战斗' : '开始交战' }}
          </button>
        </header>
        <section v-if="breakdown && b.strikes.length" class="journal">
          <b>逐击记录　/　最新在前</b>
          <p v-for="s in b.strikes" :key="s.seq">
            {{ sec(s.time) }}　{{ describe(s) }}　<strong>{{ s.calculation }}</strong>
          </p>
        </section>
        <div class="columns">
          <section>
            <h3>背包　<span>战中布局锁定</span></h3>
            <div inert>
              <CaseCanvas
                :board="b.board"
                :revision="rev"
                :picking="null"
                :selected-uid="b.blade"
              />
            </div>
            <details>
              <summary>交战记录</summary>
              <p v-for="(msg, i) in b.history" :key="i">{{ msg }}</p>
            </details>
            <h3>敌人情报</h3>
            <div v-for="e in b.living" :key="e.uid" class="row">
              <b>{{ e.uid }} {{ b.unknown(e) ? '未知躯壳' : e.spec.name }}</b>
              <span v-if="!b.unknown(e)">{{
                b
                  .known(e)
                  .map((a) => labelFor(a.part))
                  .join(' / ')
              }}</span>
              <button
                v-else
                @click="
                  b.unlock(e);
                  rev++;
                "
              >
                消耗通用情报 ×1
              </button>
            </div>
            <template v-if="lab"
              ><button
                @click="
                  b.living.forEach((e) => b.unlock(e, true));
                  rev++;
                "
              >
                解锁情报</button
              ><button
                @click="
                  b.spend(b.knife);
                  rev++;
                "
              >
                耗尽防御刀
              </button></template
            >
          </section>
          <section>
            <h3>快捷栏　<span>选槽位，再绑定物品</span></h3>
            <nav>
              <button
                v-for="(id, i) in b.slots"
                :key="i"
                :class="{ selected: binding === i }"
                @click="binding = i"
              >
                {{ i + 1 }} {{ b.consumed.includes(id) ? '空' : name(id) }}
              </button>
            </nav>
            <div v-for="i in b.bindable" :key="i.uid" class="row" :data-grade="grade(gun(i.uid))">
              <b
                ><img v-if="itemIcon(i.uid)" :src="itemIcon(i.uid)" alt="" /><template v-else>{{
                  icon(i.uid)
                }}</template>
                {{ name(i.uid) }} {{ b.durability[i.uid] ?? '' }}</b
              >
              <button
                v-if="b.durability[i.uid] !== undefined"
                :disabled="b.blade === i.uid"
                @click="
                  b.swapBlade(i.uid);
                  rev++;
                "
              >
                {{ b.blade === i.uid ? '防御中' : '换刀' }}
              </button>
              <button
                @click="
                  b.bind(i.uid, binding);
                  rev++;
                "
              >
                绑定 {{ binding + 1 }}
              </button>
            </div>
            <p>{{ b.history[0] }}</p>
            <p>空格单次格挡 · F 冲锋处决 · 换刀后需拔刀 · 恢复瞬间仅普通格挡</p>
            <p>每次仅握持一把武器。举枪时可预选，右键取消。闪光弹可在后退时投掷。</p>
          </section>
        </div>
      </main>
    </div>
    <div v-if="lab && showResult" class="pause" style="z-index: 501">
      <main>
        <h2>
          {{
            b.outcome === 'victory'
              ? '威胁已清除'
              : b.outcome === 'evacuated'
                ? '脱离战斗'
                : '重伤倒地'
          }}
        </h2>
        <button
          v-for="(title, i) in ['普通战', '未知精英', '多怪撤退']"
          :key="title"
          @click="reset(i + 1)"
        >
          {{ title }}
        </button>
      </main>
    </div>
  </div>
</template>
<style scoped>
.command .core.proc {
  color: #ffdea0;
  border-color: #ffd793;
  background: #593e21;
  box-shadow: 0 0 10px #f5c77066;
}
.command:has(.ledger) {
  grid-template-rows: auto minmax(0, 1fr) auto auto auto auto;
}
.ledger,
.journal {
  background: #0e2023;
  color: #c5d9d6;
  padding: 6px 16px;
}
.ledger {
  display: flex;
  gap: 20px;
  flex-wrap: wrap;
  justify-content: center;
  animation: pulseLedger 0.35s ease-out;
}
.ledger b,
.journal strong {
  color: #f4ce87;
}
.journal {
  max-height: 17vh;
  overflow: auto;
}
.journal p {
  margin: 4px 0;
}
@keyframes pulseLedger {
  from {
    background: #60492b;
  }
}
.command {
  position: fixed;
  inset: 0;
  z-index: 10009;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto auto auto;
  color: #dcdfd8;
  background: #090f11;
  font: 14px/1.4 system-ui;
  letter-spacing: 0.03em;
}
header,
footer,
.line,
.row,
article,
.slices,
nav {
  display: flex;
  align-items: center;
  gap: 9px;
}
header,
footer,
.line {
  padding: 9px 2vw;
  background: #10191c;
}
header {
  border-bottom: 1px solid #344648;
}
strong {
  color: #efd8ab;
  letter-spacing: 0.09em;
}
.fill,
.row b {
  flex: 1;
}
button {
  border: 1px solid #405555;
  border-radius: 3px;
  padding: 8px 12px;
  background: #182529;
  color: inherit;
  cursor: pointer;
  font: inherit;
}
button:hover,
.selected {
  background: #233935;
  border-color: #a8ebcf;
  box-shadow: inset 0 0 0 1px #77d1ae;
}
button:disabled,
.off {
  opacity: 0.42;
  cursor: default;
}
.slices {
  gap: 0;
  background: #0a1214;
  border-top: 1px solid #405555;
}
article {
  flex: 1;
  min-width: 0;
  justify-content: center;
  padding: 6px;
  box-sizing: border-box;
}
.weapon,
.core {
  display: grid;
  text-align: left;
  gap: 2px;
  padding: 5px 12px;
}
.weapon {
  min-width: 170px;
}
.core {
  border: 1px dashed #476e65;
  font-size: 12px;
  color: #ace5d6;
}
[data-grade='2'] b {
  color: #efc37d;
}
[data-grade='3'] b {
  color: #ee9bd0;
}
span,
small,
p {
  font-size: 12px;
  color: #adbfbd;
}
.selected b {
  color: #9de5c9;
}
progress,
meter {
  height: 7px;
  accent-color: #83d2ba;
  width: 100%;
}
meter {
  width: 10vw;
  height: 14px;
}
.line {
  justify-content: space-between;
  min-height: 22px;
  padding-block: 4px;
  border-block: 1px solid #28373a;
}
.log {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #f4d29e;
}
footer {
  align-items: stretch;
  gap: 6px;
  padding-bottom: 14px;
}
footer button {
  display: grid;
  flex: 1;
  gap: 4px;
  min-width: 0;
  text-align: left;
  padding: 9px;
  font-size: 13px;
}
.defense {
  border-left: 3px solid #ddad77;
}
.alarm:after {
  content: '';
  position: absolute;
  inset: 0;
  box-shadow: inset 0 0 40px #ff63215c;
  pointer-events: none;
  z-index: 10;
}
.urgent:after {
  box-shadow:
    inset 0 0 56px #ff3d1d99,
    inset 0 0 0 3px #ff704d;
}
.warn {
  color: #ffb388;
}
.urgent .warn {
  background: #ff7859;
  color: #170c08;
  padding: 2px 12px;
}
.pause {
  position: absolute;
  inset: 0;
  z-index: 30;
  background: #0a1113;
  overflow: auto;
  display: grid;
  align-items: center;
}
main {
  margin: auto;
  width: min(1100px, 95vw);
}
.columns {
  display: grid;
  grid-template-columns: 1fr 1.15fr;
  gap: 3vw;
  padding: 12px;
}
nav {
  flex-wrap: wrap;
  margin-bottom: 12px;
}
nav button,
.row button {
  font-size: 13px;
  padding: 6px 10px;
}
.row {
  padding: 6px 0;
  border-top: 1px solid #2e4142;
  min-height: 32px;
}
h3 {
  color: #e0c79c;
}
.columns :deep(canvas) {
  max-width: 100%;
  height: auto;
  pointer-events: none;
}
@media (max-width: 850px) {
  header,
  footer,
  .line {
    padding: 4px;
    gap: 4px;
  }
  footer button,
  button,
  .command .core.proc {
    color: #ffdea0;
    border-color: #ffd793;
    background: #593e21;
    box-shadow: 0 0 10px #f5c77066;
  }
  .command:has(.ledger) {
    grid-template-rows: auto minmax(0, 1fr) auto auto auto auto;
  }
  .ledger,
  .journal {
    background: #0e2023;
    color: #c5d9d6;
    padding: 6px 16px;
  }
  .ledger {
    display: flex;
    gap: 20px;
    flex-wrap: wrap;
    justify-content: center;
    animation: pulseLedger 0.35s ease-out;
  }
  .ledger b,
  .journal strong {
    color: #f4ce87;
  }
  .journal {
    max-height: 17vh;
    overflow: auto;
  }
  .journal p {
    margin: 4px 0;
  }
  @keyframes pulseLedger {
    from {
      background: #60492b;
    }
  }
  .command {
    font-size: 11px;
    padding: 4px;
  }
  footer span,
  .line span {
    font-size: 10px;
  }
  .columns {
    grid-template-columns: 1fr;
  }
  .weapon {
    min-width: 0;
  }
  .core {
    padding: 2px;
  }
  .line span:last-child {
    display: none;
  }
}
.foot {
  display: grid;
  gap: 2px;
  grid-auto-columns: 12px;
  grid-auto-rows: 12px;
}
.foot i {
  background: #77b4a3;
  border: 1px solid #b1d3c6;
  border-radius: 2px;
}
.foot i.mod {
  background: #ca9445;
  border-color: #ffdb96;
}
.foot i.off {
  background: #738381;
  border-color: #9ba6a5;
}
.rare {
  color: #f9c378;
}
@media (max-width: 940px) {
  .foot {
    display: none;
  }
  .log {
    max-width: 40vw;
  }
  .slices article {
    gap: 4px;
  }
  .weapon {
    padding: 4px;
    min-width: 0;
  }
}
b img {
  width: 28px;
  height: 20px;
  object-fit: contain;
  vertical-align: middle;
}
[data-grade='2'] img,
[data-grade='3'] img {
  filter: drop-shadow(0 0 3px #efc37d);
}
@media (max-width: 900px) {
  b img {
    width: 19px;
    height: 15px;
  }
}
.fadeOut {
  position: absolute;
  inset: 0;
  background: black;
  z-index: 500;
  animation: fadeVictory 0.25s ease-out;
}
@keyframes fadeVictory {
  from {
    opacity: 0;
  }
}
.charged {
  box-shadow: inset 0 0 15px #ffda72;
}
@media (prefers-reduced-motion: no-preference) {
  .charged {
    background-image: linear-gradient(110deg, transparent 38%, #ffe09988 50%, transparent 62%);
    background-size: 250% 100%;
    animation: sweep 0.42s linear both;
  }
  @keyframes sweep {
    from {
      background-position: 100% 0;
    }
    to {
      background-position: 0 0;
    }
  }
}
</style>
