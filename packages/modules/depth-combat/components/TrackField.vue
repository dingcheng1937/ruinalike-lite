<script setup lang="ts">
import { onMounted, onUnmounted, ref, computed } from 'vue';
import type { ActionFight } from '../engine/action';
import art from '@combat-art';
import { CorridorScene } from '../renderer/corridor-scene';
import { labels, type Foe, type Part, type Strike } from '../engine/track';
const props = defineProps<{
  fight: ActionFight;
  selected: string;
  hover: string;
  revision: number;
  observed: string;
}>();
const emit = defineEmits<{
  observe: [id: string];
  execute: [foe: Foe];
  aim: [id: string, part: Part, once: boolean];
}>();
const host = ref<HTMLElement>();
const light = ref({ x: 0.5, y: 0.48 });
const pointer = { x: 0.5, y: 0.48 };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

let scene: CorridorScene | undefined,
  frame = 0;
const pct = (n: number) => 100 * n + '%';
function move(event: PointerEvent) {
  const box = host.value!.getBoundingClientRect();
  pointer.x = (event.clientX - box.left) / box.width;
  pointer.y = (event.clientY - box.top) / box.height;
}
function laneOffset(e: Foe) {
  const count = Math.max(...props.fight.foes.map((foe) => foe.index + 1));
  return (e.index - (count - 1) / 2) / Math.max(3, count);
}
function pos(e: Foe) {
  const leap =
    props.fight.pursuit.has(e.uid) && !reduced ? Math.pow(e.charge / props.fight.windup(e), 4) : 0;
  const d = e.distance * (1 - leap) + props.fight.tuning.contact * leap;
  const h = Math.min(0.79, 3.95 / (d + 3.5));
  const lane = laneOffset(e);
  const walk = !reduced && !e.down && !e.rest && !e.charge && e.hp > 0 && d > e.spec.range;
  const stride = walk ? Math.sin(d * 6) : 0;
  return {
    x: 0.5 + lane * Math.min(1, 0.68 + 2 / (d + 3)) + stride * h * 0.022,
    y: 0.57 - h * (0.46 + Math.abs(stride) * 0.024),
    h,
  };
}
function point(e: Foe, part?: Part) {
  const a = props.fight.known(e).find((a) => a.part === part);
  const p = pos(e);
  const x = e.down && part === 'head' ? 0.66 : (a?.x ?? 0.5);
  const y = e.down ? 0.42 + (a?.y ?? 0.4) * 0.55 : (a?.y ?? 0.4);
  const aspect = host.value ? host.value.clientHeight / Math.max(1, host.value.clientWidth) : 0.72;
  return { x: p.x + ((x - 0.5) * p.h * aspect * 160) / 300, y: p.y + p.h * y };
}
function strikes(e: Foe) {
  return props.fight.strikes.filter(
    (s) => s.enemy === e.uid && props.fight.time - s.time < (s.effects.length ? 1150 : 760),
  );
}
function age(s: Strike) {
  return props.fight.time - s.time;
}
function anchor(uid?: string) {
  const active = props.fight.guns.filter((g) => g.active);
  return (active.findIndex((g) => g.uid === uid) + 0.5) / active.length;
}
function zone(e: Foe, part: Part) {
  const lane = 0.5 + laneOffset(e) * 0.94;
  const offset = part === 'hand' || part === 'weak' ? 0.09 : -0.085;
  return { x: lane + offset, y: part === 'head' ? 0.35 : part === 'legs' ? 0.76 : 0.56 };
}
const atlas = (art as Record<string, string>).hands;
const sheet = { backgroundImage: 'url(' + atlas + ')' };
function handPose(side = 1, spread = false) {
  const width = spread ? 0.46 : 0.265;
  const x = spread ? 0.45 : side < 0 ? 0.22 : side > 0 ? 0.78 : 0.5;
  return { x, width };
}
function origin(s: Strike) {
  const spread = s.kind === 'spread';
  const { x, width } = handPose(s.side, spread);
  return x - (s.side ?? 1) * width * 0.31 - (spread ? width * 0.43 : 0);
}
function held(g: ActionFight['guns'][number]) {
  const f = props.fight;
  const { x, width } = handPose(g.side, g.kind === 'spread');
  const t = Math.min(1, (f.time - g.fired) / (g.kind === 'spread' ? 480 : 320));
  const pulse = reduced ? 0 : Math.sin(Math.PI * Math.sqrt(t)) * (1 - t);
  const blade = g.kind === 'knife';
  const empty = g.ammo ? !f.ammo[g.ammo] : !f.durability[g.uid];
  const lower =
    (empty ? 0.42 * t : 0) +
    g.delay / Math.max(1, f.tuning.draw) +
    (f.fleeing || guarding() ? 0.6 : g.uid === props.selected ? 0 : 0.08);
  const roll = blade ? pulse * 48 : pulse * (g.kind === 'spread' ? 19 : 12);
  return {
    left: pct(x),
    width: pct(width),
    transform:
      'translate(-50%,' +
      (lower * 70 + (blade ? -36 : 10) * pulse) +
      '%) scaleX(' +
      (g.side === -1 ? -1 : 1) +
      ') rotate(' +
      roll +
      'deg)',
  };
}
function recentHit(e: Foe) {
  return props.fight.strikes.find((s) => s.enemy === e.uid && s.kind === 'hurt' && age(s) < 380);
}
function recovery(e: Foe) {
  if (!e.rest || e.charge) return;
  return props.fight.strikes.find(
    (s) =>
      s.enemy === e.uid &&
      s.kind === 'hurt' &&
      props.fight.time + e.rest === props.fight.recoveryEnd.get(e.uid),
  );
}
function tell(e: Foe) {
  const hit = recovery(e),
    f = props.fight;
  if (hit) return age(hit) < 120 ? '攻击' : hit.effects.includes('完美弹反') ? '硬直' : '后摇';
  if (f.defended.has(e.uid)) return f.defended.get(e.uid) === 'perfect' ? '弹反锁定' : '已格挡';
  return f.time < Math.max(f.bladeUntil, f.nextGuard) ? '前摇 · 防御冷却' : '前摇 · F';
}
function guarding() {
  const f = props.fight;
  return (
    f.blade &&
    (f.guardUntil > f.time ||
      f.defended.size ||
      f.strikes.some(
        (s) =>
          age(s) < 260 && (s.kind === 'kick' || s.effects.some((x) => /格挡|弹反|招架/.test(x))),
      ))
  );
}
function axe(e: Foe) {
  const p = pos(e),
    hit = recentHit(e);
  const t = hit ? 1 - age(hit) / 380 : Math.pow(e.charge / props.fight.windup(e), 5);
  const swing = reduced ? 0 : t;
  const blocked = hit?.effects.includes('完美弹反');
  return {
    left: pct(p.x + (0.5 - p.x) * swing),
    top: pct(p.y + p.h * 0.25 + (0.58 - p.y - p.h * 0.25) * swing),
    width: pct(0.045 + 0.33 * swing),
    opacity: hit ? t : 1,
    transform:
      'translate(-35%,-30%) rotate(' + (-42 + 100 * swing + (blocked ? 180 * (1 - t) : 0)) + 'deg)',
  };
}
function bar(e: Foe) {
  const p = pos(e),
    f = props.fight;
  const hit = recovery(e);
  const ready =
    !f.defended.has(e.uid) &&
    f.time >= Math.max(f.resumeUntil, f.nextGuard, f.bladeUntil) &&
    f.knife >= f.tuning.guardCost;
  return {
    left: pct(Math.min(0.91, Math.max(0.09, p.x + (e.spec.ranged ? 0.035 : 0)))),
    top: pct(Math.max(0.27, p.y + p.h * 0.19)),
    '--end': pct(hit ? 0 : 1 - f.tuning.perfect / f.windup(e)),
    '--cursor': pct(hit ? e.rest / (age(hit) + e.rest) : e.charge / f.windup(e)),
    '--tone': hit
      ? '#75989a'
      : ready
        ? '#ffda54'
        : f.time < f.bladeUntil || f.time < f.nextGuard
          ? '#943e35'
          : '#9e9169',
  };
}
function style(e: Foe) {
  const p = pos(e);
  const recent = strikes(e)[0];
  const t = !recent || reduced ? 1 : Math.min(1, age(recent) / 330);
  const pulse = Math.sin(Math.PI * t) * (1 - t);
  const attack = recent?.kind === 'hurt';
  const parry = attack && recent.effects.includes('完美弹反');
  const hit = !attack && t < 0.44;
  const wind = !reduced && e.charge ? Math.pow(e.charge / props.fight.windup(e), 3) : 0;
  const tilt = (attack ? -10 : 14) * pulse - wind * 5;
  const scale = 1 + (parry ? -0.35 : attack ? 0.42 : -0.14) * pulse - wind * 0.04;
  const intensity = Math.max(
    0,
    1 - 3 * Math.hypot(light.value.x - p.x, light.value.y - p.y - p.h * 0.4),
  );
  return {
    left: pct(p.x),
    top: pct(p.y),
    height: pct(p.h),
    zIndex: 100 - Math.round(e.distance * 2),
    transform: 'translateX(-50%) scale(' + scale + ') rotate(' + tilt + 'deg)',
    filter: 'brightness(' + (hit ? 2.2 : 0.65 + intensity * 0.65) + ')',
    backgroundImage: 'url(' + (art[e.unit.archetypeId] ?? art.default) + ')',
    backgroundPosition:
      (!e.hp ? 100 : e.down ? 75 : hit ? 50 : e.charge || e.spec.ranged ? 25 : 0) + '% bottom',
  };
}
function orders(e: Foe) {
  const b = props.fight;
  return b.guns
    .flatMap((g, i) =>
      g.active && !g.waiting && b.current(g).enemy === e.uid
        ? [(g.intercept ? '↗' : g.order ? '◇' : '◆') + (i + 1) + labels[b.current(g).part]]
        : [],
    )
    .join(' ');
}
function target(e: Foe, uid: string) {
  const g = props.fight.guns.find((g) => g.uid === uid);
  return g && props.fight.current(g).enemy === e.uid;
}
function state(e: Foe) {
  if (props.fight.blindUntil > props.fight.time) return '致盲';
  const t = e.down || e.rest || (e.charge ? props.fight.windup(e) - e.charge : 0);
  return (
    (e.down
      ? '跪倒'
      : e.rest
        ? '喘息'
        : e.charge
          ? props.fight.pursuit.has(e.uid)
            ? '跳脸'
            : e.spec.ranged
              ? '飞斧'
              : '扑击'
          : e.slow
            ? '减速'
            : '逼近') +
    ' ' +
    (t ? (t / 1000).toFixed(1) + 's' : e.distance.toFixed(1) + 'm')
  );
}
const visible = computed(() => {
  void props.revision;
  return props.fight.foes.filter(
    (e) =>
      e.hp || strikes(e).some((s) => s.effects.includes('击杀') && props.fight.time - s.time < 610),
  );
});
function popup(e: Foe, s: Strike, index: number) {
  return {
    marginTop: (reduced ? 0 : -Math.min(16, age(strikes(e)[0] ?? s) * 0.045)) + 'px',
    left: pct(0.5 + laneOffset(e) * 0.96),
    top: 'calc(' + pct(0.57) + ' + ' + index * 55 + 'px)',
  };
}
function observe(id: string) {
  emit('observe', id);
}
onMounted(() => {
  try {
    scene = new CorridorScene(host.value!, true);
  } catch {
    host.value!.replaceChildren();
  }

  let previous = '';
  function draw() {
    const e = props.fight.living.find((e) => e.uid === props.observed);
    const goal = e ? point(e) : pointer;
    const l = light.value;
    for (const k of ['x', 'y'] as const)
      if (Math.abs(l[k] - goal[k]) > 0.001) l[k] += (goal[k] - l[k]) * 0.2;
    const flash =
      !reduced &&
      !props.fight.paused &&
      props.fight.strikes.some(
        (s) => ['shot', 'spread'].includes(s.kind) && props.fight.time - s.time < 90,
      )
        ? 1
        : 0;
    const key = [l.x, l.y, flash, host.value!.clientWidth, host.value!.clientHeight].join();
    if (key !== previous) scene?.renderTrack(l.x, l.y, flash);
    previous = key;
    frame = requestAnimationFrame(draw);
  }
  frame = requestAnimationFrame(draw);
});
onUnmounted(() => {
  cancelAnimationFrame(frame);
  scene?.dispose();
});
</script>
<template>
  <div class="field" :data-frame="revision" @pointermove="move" @click.self="observe('')">
    <div ref="host" class="hall"></div>
    <button
      v-for="e in visible"
      :key="e.uid"
      class="actor"
      :style="style(e)"
      :disabled="!e.hp"
      :class="{ seen: e.uid === observed }"
      :aria-label="'观察 ' + e.uid + e.spec.name"
      :data-testid="'sprite-' + e.uid"
      @click="observe(e.uid)"
    ></button>
    <div
      class="beam"
      :style="{
        background:
          'radial-gradient(ellipse 30% 39% at ' +
          pct(light.x) +
          ' ' +
          pct(light.y) +
          ',#ffe4ae24,transparent 54%,#02080c70 100%)',
      }"
    ></div>
    <div v-if="atlas" class="foreground">
      <div
        v-for="g in fight.guns.filter((x) => x.active)"
        :key="g.uid"
        class="grip"
        :class="g.kind"
        :style="[sheet, held(g)]"
      ></div>
      <div v-if="guarding()" class="grip knife guardPose" :style="sheet"></div>
    </div>
    <svg class="orders">
      <template v-for="g in fight.guns.filter((x) => x.active && x.order)" :key="g.uid">
        <template v-for="(o, oi) in [g.order, g.once]" :key="oi">
          <template
            v-for="enemy in fight.living.filter((x) => o?.enemy === x.uid)"
            :key="enemy.uid"
          >
            <line
              v-if="o"
              :x1="pct(anchor(g.uid))"
              y1="100%"
              :x2="pct(zone(enemy, o.part).x)"
              :y2="pct(zone(enemy, o.part).y)"
              :stroke="o === g.once ? '#ff9471' : g.uid === selected ? '#ffd789' : '#85dfce'"
              :stroke-dasharray="o === g.once ? '6 5' : ''"
            />
          </template>
        </template>
      </template>
    </svg>
    <template v-for="e in visible" :key="e.uid">
      <template v-if="e.hp">
        <div v-if="e.charge || recovery(e)" class="tell" :style="bar(e)">
          <b>{{ tell(e) }}</b>
          <div><i /></div>
        </div>
        <div v-if="atlas && (e.charge || recentHit(e))" class="axe" :style="[sheet, axe(e)]"></div>
        <svg class="leader">
          <line
            v-for="a in fight.known(e)"
            :key="a.part"
            :x1="pct(zone(e, a.part).x)"
            :y1="pct(zone(e, a.part).y)"
            :x2="pct(point(e, a.part).x)"
            :y2="pct(point(e, a.part).y)"
          />
        </svg>
        <button
          v-for="a in fight.known(e)"
          :key="a.part"
          class="part"
          :class="{
            weak: a.part === 'weak',
            picked: fight.guns.some(
              (g) => g.active && g.order?.enemy === e.uid && g.order.part === a.part,
            ),
          }"
          :style="{ left: pct(zone(e, a.part).x), top: pct(zone(e, a.part).y) }"
          :data-testid="'target-' + e.uid + '-' + a.part"
          @click="emit('aim', e.uid, a.part, false)"
          @contextmenu.prevent="emit('aim', e.uid, a.part, true)"
        >
          {{ labels[a.part] }}
        </button>
      </template>
      <svg v-if="e.hp" class="leader">
        <line
          :x1="pct(0.5 + laneOffset(e) * 0.96)"
          :y1="pct(0.025 + 0.1)"
          :x2="pct(pos(e).x)"
          :y2="pct(pos(e).y + 0.06)"
        />
      </svg>
      <button
        v-if="e.hp"
        class="badge"
        :data-testid="'enemy-' + e.uid"
        :style="{
          left: pct(0.5 + laneOffset(e) * 0.96),
          top: pct(0.025),
        }"
        :class="{
          seen: observed === e.uid,
          preview: target(e, hover),
          assigned: target(e, selected),
          danger: e.charge,
        }"
        @click="observe(e.uid)"
      >
        <strong>{{ e.uid }} {{ fight.unknown(e) ? '未知' : e.spec.name }}</strong
        >　{{ fight.band(e.distance) }} · {{ state(e) }}
        <span v-if="e.charge || e.rest || e.down"> · {{ e.distance.toFixed(1) }}m</span>
        <div>架势 {{ e.stance }}　·　生命 {{ e.hp }}</div>
        <i :style="{ width: pct(e.hp / e.spec.hp) }"></i
        ><i :style="{ width: pct(e.stance / e.spec.stance) }"></i>
        <b>{{ orders(e) ? '目标 ' + orders(e) : '' }}</b>
        <span v-if="target(e, selected)" class="pin"
          >#{{ fight.guns.findIndex((g) => g.uid === selected) + 1 }}</span
        >
      </button>
      <button
        v-if="e.hp && e.down"
        class="finisher"
        :class="{ ready: e.uid === observed }"
        :data-testid="'finisher-' + e.uid"
        :style="{ left: pct(pos(e).x), top: '95%' }"
        @click="emit('execute', e)"
      >
        冲锋处决 {{ (e.down / 1000).toFixed(1) }}s
      </button>
      <template v-for="(s, i) in strikes(e)" :key="s.seq">
        <div
          v-if="!reduced && age(s) < 340 && s.kind !== 'hurt'"
          class="burst"
          :style="{
            left: pct(point(e, s.part).x),
            top: pct(point(e, s.part).y),
            opacity: 1 - age(s) / 340,
          }"
        >
          <i
            v-for="n in 6 * (s.grade ?? 1)"
            :key="n"
            :style="{
              transform:
                'rotate(' +
                (n * 40 + s.seq * 19) +
                'deg) translateX(' +
                (5 + age(s) * (0.12 + (n % 3) * 0.055)) +
                'px)',
            }"
          ></i>
        </div>
        <div
          v-if="
            !reduced && !fight.paused && age(s) < 150 && (s.kind === 'shot' || s.kind === 'spread')
          "
          class="muzzle"
          :style="{ left: pct(origin(s)), opacity: 1 - age(s) / 150 }"
        ></div>
        <svg
          class="impact"
          v-if="s.kind !== 'hurt' && !reduced && age(s) < 240"
          :style="{ opacity: 1 - age(s) / 240 }"
        >
          <template v-if="s.kind === 'knife' || s.kind === 'kick'">
            <circle
              :cx="pct(point(e, s.part).x)"
              :cy="pct(point(e, s.part).y)"
              :r="12 + age(s) * 0.34"
              style="fill: none; stroke-width: 4"
              v-if="s.kind === 'kick'"
            />
            <line
              v-else
              :x1="pct(point(e, s.part).x - 0.04)"
              :y1="pct(point(e, s.part).y + 0.05)"
              :x2="pct(point(e, s.part).x + 0.04)"
              :y2="pct(point(e, s.part).y - 0.05)"
            />
          </template>
          <line
            v-else
            v-for="n in s.kind === 'spread' ? 5 : 1"
            :key="n"
            :x1="pct(origin(s))"
            y1="67%"
            :x2="pct(point(e, s.part).x + (s.kind === 'spread' ? (n - 3) * 0.024 : 0))"
            :y2="pct(point(e, s.part).y)"
          />
        </svg>
        <div
          class="pop"
          :class="{ danger: s.kind === 'hurt' && s.hp, guard: s.kind === 'hurt' && !s.hp }"
          :style="popup(e, s, i)"
        >
          <b v-if="s.feedback" :class="'mark m' + s.feedback">{{ s.feedback }}</b
          >{{ s.kind === 'hurt' ? s.source : '' }}
          <strong>{{ s.kind === 'hurt' && !s.hp ? '抵挡' : '−' + s.hp }}</strong>
          <div>
            {{
              s.kind === 'hurt'
                ? s.hp
                  ? '你剩余 ' + s.left
                  : ''
                : s.stance
                  ? '架势 −' + s.stance
                  : ''
            }}
            {{ s.effects.join(' · ').replace('打断', '打断 · 蓄力取消') }}
          </div>
        </div>
      </template>
    </template>
    <div
      v-if="
        !fight.paused &&
        fight.strikes.some((s) => s.kind === 'hurt' && s.hp && fight.time - s.time < 400)
      "
      class="injury"
      :class="{ quiet: reduced }"
    ></div>
  </div>
</template>
<style scoped>
.field {
  position: relative;
  overflow: hidden;
  background: #081113;
  isolation: isolate;
  color: #e7efed;
}
.hall,
.beam,
svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.hall:empty {
  background: conic-gradient(
    from 0deg at 50% 49%,
    #111a20 0 62deg,
    #334448 62deg 118deg,
    #1c2a30 118deg 242deg,
    #334448 242deg 298deg,
    #111a20 298deg
  );
}
.hall:empty:before {
  content: '';
  position: absolute;
  inset: 33% 39%;
  background: #091013;
  box-shadow:
    0 0 0 8px #172126,
    0 0 0 50px #14202077,
    0 0 0 55px #162324;
}
button {
  position: absolute;
  cursor: pointer;
  color: inherit;
  font: inherit;
  border: 1px solid #688181;
  background: #081215ee;
  border-radius: 4px;
}
.finisher {
  z-index: 122;
  transform: translate(-50%, -100%);
  font-weight: 800;
  padding: 5px 9px;
  color: #ffe29b;
  border-color: #ffd375;
  white-space: nowrap;
}
.finisher.ready {
  color: #10241d;
  background: #ffde94;
  box-shadow: 0 0 18px #f8c87a88;
}
.burst,
.muzzle,
.injury {
  position: absolute;
  pointer-events: none;
  z-index: 117;
}
.burst i {
  position: absolute;
  width: 14px;
  height: 2px;
  background: #fff5be;
  box-shadow: 0 0 6px #ffac5e;
  transform-origin: left;
}
.muzzle {
  width: 32%;
  aspect-ratio: 1;
  bottom: 0;
  transform: translate(-50%, 50%);
  background: radial-gradient(circle, #fff 2%, #ffcf72aa 13%, transparent 65%);
}
.injury {
  inset: 0;
  box-shadow: inset 0 0 80px 10px #b72013b0;
}
.injury.quiet {
  box-shadow: inset 0 0 0 3px #eb6045;
}
.actor {
  transform-origin: 50% 95%;
  aspect-ratio: 160/300;
  transform: translateX(-50%);
  background-size: 500% 100%;
  border: none;
  background-color: transparent;
  padding: 0;
}
.actor:after {
  content: '';
  position: absolute;
  inset: 92% 5% -3%;
  background: radial-gradient(ellipse, #000a, transparent 68%);
}
.actor.seen,
.actor:hover {
  filter: drop-shadow(0 0 10px #9af7de66);
  box-shadow: inset 0 -2px #99efd799;
}
.beam {
  z-index: 101;
}
.badge,
.part,
.pop {
  transform: translateX(-50%);
  white-space: nowrap;
  font-size: clamp(12px, 1vw, 15px);
}
.badge {
  z-index: 109;
  padding: 6px 10px;
  text-align: left;
  background: #091415f5;
}
.pin {
  position: absolute;
  right: -8px;
  top: -9px;
  padding: 1px 4px;
  background: #ffd084;
  color: #081113;
}
.badge b {
  color: #ffd084;
}
.badge i {
  display: block;
  background: #8be3bf;
  height: 3px;
  margin: 3px 0;
}
.badge i + i {
  background: #d6af73;
  height: 2px;
}
.badge.seen,
.part {
  border-color: #86efd3;
  color: #b9ffea;
}
.preview {
  outline: 1px dashed #ffd084;
  outline-offset: 4px;
}
.assigned {
  box-shadow: 0 0 0 2px #ffd084;
}
.part,
.skip {
  padding: 8px 12px;
  z-index: 115;
  transform: translate(-50%, -50%);
}
.skip {
  left: 50%;
  top: 88%;
}
button:not(.actor):hover {
  background: #304845;
}
svg {
  z-index: 110;
  stroke: #bcffe6;
  fill: #beffdb;
}
.leader {
  z-index: 104;
  stroke: #c9e2d680;
  stroke-dasharray: 3 4;
}
.impact {
  z-index: 119;
  stroke: #fff8bb;
  stroke-width: 3;
  filter: drop-shadow(0 0 5px orange);
}
.red {
  stroke: #ff624b;
}
.pop {
  position: absolute;
  pointer-events: none;
  z-index: 120;
  background: #081113ed;
  color: white;
  padding: 2px 6px;
  border-left: 3px solid #ffdf96;
  text-align: center;
}
.pop strong {
  font-size: 1.2em;
}
.pop div {
  color: #ffd492;
  font-size: 12px;
}
.danger {
  color: #ff9679;
  border-color: #ef7256;
}
.guard {
  border: 2px solid #93e4ca;
  color: #aff6db;
  background: #0b302a;
}

.orders {
  z-index: 108;
  stroke-width: 2;
  opacity: 0.8;
}
.part {
  padding: 5px 11px;
  min-width: 42px;
  background: #081213e6;
  border-radius: 2px;
}
.part.picked,
.part.picked:hover {
  background: #ffe1a9;
  color: #101916;
  border-color: #ffd081;
}
.part.weak {
  border-color: #f07855;
  color: #ff9669;
}
.badge.danger {
  border-color: #ff7153;
  color: #ff957a;
}
.mark {
  font-size: 23px;
  font-weight: 900;
  margin-right: 6px;
}
.m免 {
  color: #b1bac4;
}
.m弱 {
  color: #88b6f1;
}
.m好 {
  color: #82edcb;
}
.m强 {
  color: #ffd076;
}
.m爆 {
  color: #ff795a;
}
@media (max-width: 760px) {
  .badge {
    font-size: 10px;
    padding: 3px;
  }
  .part {
    font-size: 11px;
    padding: 4px;
    min-width: 28px;
  }
  .badge b {
    display: none;
  }
}

.foreground {
  position: absolute;
  inset: 0;
  z-index: 105;
  pointer-events: none;
  overflow: hidden;
}
.grip,
.axe {
  position: absolute;
  background-size: 200% 200%;
  background-repeat: no-repeat;
  pointer-events: none;
}
.grip {
  height: 44%;
  bottom: -7%;
  background-position: 0 0;
  transform-origin: 50% 70%;
}
.spread {
  background-position: 100% 0;
}
.knife {
  background-position: 0 100%;
}
.guardPose {
  left: 34%;
  width: 32%;
  height: 55%;
  transform: rotate(-19deg);
  animation: brace 120ms ease-out;
}
@keyframes brace {
  from {
    transform: translateY(55%) rotate(8deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .guardPose {
    animation: none;
  }
}
.axe {
  z-index: 103;
  aspect-ratio: 1;
  background-position: 100% 100%;
}
.tell {
  position: absolute;
  z-index: 125;
  pointer-events: none;
  transform: translate(-50%, -50%);
  width: clamp(78px, 11vw, 150px);
  text-align: center;
  font-size: 12px;
  color: #fff4d7;
  text-shadow: 0 1px 3px black;
}
.tell b {
  background: #121010dd;
  padding: 2px 6px;
}
.tell div {
  height: 8px;
  border: 2px solid #151313;
  background: linear-gradient(to right, #bb513c var(--end), var(--tone) var(--end));
  position: relative;
}
.tell i {
  position: absolute;
  left: var(--cursor);
  width: 3px;
  top: -4px;
  bottom: -4px;
  background: white;
  box-shadow: 0 0 4px black;
}
.muzzle {
  bottom: 33%;
  width: 13%;
}
.part:not(.picked):not(:hover) {
  opacity: 0.85;
}
@media (max-height: 640px) {
  .badge b {
    display: none;
  }
  .badge {
    padding: 2px 5px;
  }
  .tell {
    font-size: 10px;
  }
}
</style>
