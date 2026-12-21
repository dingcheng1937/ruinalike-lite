<script setup lang="ts">
import { ref, shallowRef, onMounted, onUnmounted } from 'vue';
import type { DepthEncounterDef, GridCaseCatalog } from '../../../schema/index';
import { AttacheCaseBoard, type SerializedCaseState } from '../../../shared/case/engine/case-board';
import { ActionFight } from '../engine/action';
import { trialLoad, type Loadout, type BeltWeapon } from '../engine/belt';
import { describe, type Part } from '../engine/track';
import { snapshot, type HudIntent } from '../hud';
import HudView from './hud/HudView.vue';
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
const rev = ref(0);
const gun = (id: string) => b.value.guns.find((g) => g.uid === id);
const active = () => b.value.guns.filter((g) => g.active);
const def = (id: string) =>
  b.value.board.getDef(b.value.board.placed.find((i) => i.uid === id)?.id ?? '');
const sec = (n: number) => Math.max(0, n / 1000).toFixed(1) + 's';
function weaponName(g: BeltWeapon) {
  const same = b.value.guns.filter((other) => other.name === g.name);
  return same.length === 1 ? g.name : g.name + ' ' + (same.indexOf(g) + 1);
}
const name = (id: string) => (gun(id) ? weaponName(gun(id)!) : (def(id)?.name ?? '空'));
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
  if (intent.type === 'point') {
    pointed.value = intent.enemy;
    return;
  }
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
const generation = ref(0);
const showResult = ref(false);
const ending = ref(false);
function victoryComplete() {
  if (ending.value || b.value.outcome !== 'victory') return;
  ending.value = true;
  finish = window.setTimeout(() => {
    if (lab) showResult.value = true;
    else emit('finish', b.value);
  }, 2100);
}
function reset(kind: number) {
  ending.value = false;
  showResult.value = false;
  pointed.value = '';
  clearTimeout(finish);
  finish = 0;
  generation.value++;
  b.value = create(kind);
  selected.value = active()[0]?.uid ?? '';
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
    if (f.outcome === 'victory') return victoryComplete();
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
  const manual = (props.debug || lab) && host.manualCombatClock;
  if (b.value.outcome || (!manual && now >= freezeUntil))
    step(Math.max(0, now - last) * b.value.tuning.pace);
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
  <div class="combat-host" data-testid="track" :data-frame="rev">
    <slot
      v-if="$slots.hud"
      name="hud"
      :frame="rev"
      :state="snapshot(b, selected, name)"
      :send="dispatch"
    />
    <HudView v-else :key="generation" :state="snapshot(b, selected, name)" @intent="dispatch"
      ><details v-if="breakdown && b.strikes.length" class="journal" open>
        <summary>逐击记录 · 最新在前</summary>
        <p v-for="s in b.strikes" :key="s.seq">
          {{ sec(s.time) }}　{{ describe(s) }}　<strong>{{ s.calculation }}</strong>
        </p>
      </details></HudView
    >
    <nav v-if="!$slots.hud && (!b.outcome || showResult)" class="controls">
      <template v-if="lab">
        <button
          v-for="(title, i) in ['普通战', '未知精英', '多怪撤退']"
          :key="title"
          @click="reset(i + 1)"
        >
          {{ title }}
        </button>
        <template v-if="b.paused">
          <button
            @click="
              b.living.forEach((e) => b.unlock(e, true));
              rev++;
            "
          >
            全部解锁
          </button>
          <button
            @click="
              b.spend(b.knife);
              rev++;
            "
          >
            耗尽防御刀
          </button>
        </template>
      </template>
      <slot />
    </nav>
    <div v-if="!b.paused && b.backing > 0 && !b.fleeing" class="cooling">
      {{ b.rageRecovery > 0 ? '狂暴恢复中 ' + sec(b.rageRecovery) : '警戒消退' }}
    </div>
    <template v-if="breakdown">
      <div v-if="!b.paused && b.strikes[0]" class="ledger">
        {{ b.strikes[0].calculation }}　{{ b.strikes[0].effects.join(' · ') }}
      </div>
    </template>
  </div>
</template>
<style scoped>
.combat-host {
  position: fixed;
  inset: 0;
  z-index: 10009;
  background: #080b0e;
  color: #eceff1;
  font: 14px/1.4 system-ui;
}
.controls,
.ledger,
.cooling {
  position: absolute;
  z-index: 170;
  left: 16px;
  top: 12px;
}
.controls {
  display: flex;
  gap: 5px;
}
.controls button,
.ledger,
.journal,
.cooling {
  background: #080d12ed;
  color: #dce6e6;
  border: 1px solid #ffffff36;
  padding: 6px 10px;
}
.controls button,
summary {
  cursor: pointer;
}
.controls button:hover {
  color: #e8c376;
}
.journal {
  flex-shrink: 0;
  max-height: 26%;
  margin-bottom: 8px;
  overflow: auto;
}
.journal strong {
  color: #e8c376;
}
.ledger,
.cooling {
  pointer-events: none;
  left: 50%;
  transform: translateX(-50%);
  top: auto;
  bottom: 115px;
  text-align: center;
}
.cooling {
  bottom: 155px;
}
</style>
