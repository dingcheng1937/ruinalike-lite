<script setup lang="ts">
import { onMounted, onUnmounted, ref, computed } from 'vue';
import art from '@combat-art';
import { CorridorScene } from '../renderer/corridor-scene';
import { labels, type Track, type Foe, type Part, type Strike } from '../engine/track';
const props = defineProps<{
  fight: Track;
  selected: string;
  hover: string;
  revision: number;
  observed: string;
}>();
const emit = defineEmits<{ aim: [id: string, part: Part]; observe: [id: string]; kick: [] }>();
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
  const d = e.distance;
  const h = 3.95 / (d + 3.5);
  const lane = laneOffset(e);
  const walk = !reduced && !e.down && !e.rest && !e.charge && e.hp > 0 && d > e.spec.range;
  const stride = walk ? Math.sin(d * 6) : 0;
  return {
    x: 0.5 + lane * Math.min(1, 7.5 / (d + 3)) + stride * h * 0.022,
    y: 0.49 - h * (0.49 + Math.abs(stride) * 0.024),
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
  return props.fight.strikes.filter((s) => s.enemy === e.uid && props.fight.time - s.time < 850);
}
function age(s: Strike) {
  return props.fight.time - s.time;
}
function origin(s: Strike) {
  const i = props.fight.guns.findIndex((g) => g.uid === s.weapon);
  return i < 0 ? 0.5 : i % 2 ? 0.64 : 0.36;
}
function style(e: Foe) {
  const p = pos(e);
  const recent = strikes(e)[0];
  const t = !recent || reduced ? 1 : Math.min(1, age(recent) / 330);
  const pulse = Math.sin(Math.PI * t) * (1 - t);
  const attack = recent?.kind === 'hurt';
  const hit = !attack && t < 0.44;
  const wind = !reduced && e.charge ? Math.pow(e.charge / e.spec.windup, 3) : 0;
  const tilt = (attack ? -10 : 14) * pulse - wind * 5;
  const scale = 1 + (attack ? 0.42 : -0.14) * pulse - wind * 0.04;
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
  const t = e.down || e.rest || (e.charge ? e.spec.windup - e.charge : 0);
  return (
    (e.down
      ? '跪倒'
      : e.rest
        ? '喘息'
        : e.charge
          ? e.spec.ranged
            ? '飞斧'
            : '扑击'
          : e.slow
            ? '减速'
            : '逼近') +
    ' ' +
    (t ? (t / 1000).toFixed(1) + 's' : e.distance.toFixed(1) + 'm')
  );
}
function tag(e: Foe, part: Part) {
  const p = pos(e);
  return {
    x: Math.max(
      0.09,
      Math.min(0.91, p.x + (e.index === 2 && p.x > 0.79 ? -1 : 1) * (0.085 + p.h * 0.155)),
    ),
    y:
      Math.max(0.32, Math.min(0.62, p.y + p.h * 0.36)) +
      { head: -0.096, body: 0, hand: 0.096, legs: 0.192 }[part],
  };
}
const visible = computed(() => {
  void props.revision;
  return props.fight.foes.filter(
    (e) =>
      e.hp || strikes(e).some((s) => s.effects.includes('击杀') && props.fight.time - s.time < 610),
  );
});
function popup(e: Foe, s: Strike, index: number) {
  const p = point(e, s.part);
  return {
    marginTop: (reduced ? 0 : -Math.min(22, age(s) * 0.045)) + 'px',
    left: pct(Math.min(0.84, Math.max(0.16, p.x))),
    top: pct(Math.max(0.15, Math.min(0.69, p.y + 0.12)) + index * 0.095),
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
    <template v-for="e in visible" :key="e.uid">
      <svg v-if="e.hp" class="leader">
        <line
          :x1="pct(0.5 + laneOffset(e) * 0.96)"
          :y1="pct(Math.max(0.016, pos(e).y - 0.17) + 0.1)"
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
          top: pct(Math.max(0.016, pos(e).y - 0.17)),
        }"
        :class="{
          seen: observed === e.uid,
          preview: target(e, hover),
          assigned: target(e, selected),
          danger: e.charge,
        }"
        @click="observe(e.uid)"
      >
        <strong>{{ e.uid }} {{ e.spec.name }}</strong
        >　{{ state(e) }}
        <div>生命 {{ e.hp }}　架势 {{ e.stance }}</div>
        <i :style="{ width: pct(e.hp / e.spec.hp) }"></i
        ><i :style="{ width: pct(e.stance / e.spec.stance) }"></i>
        <b>{{ orders(e) }}</b>
        <span v-if="target(e, selected)" class="pin"
          >#{{ fight.guns.findIndex((g) => g.uid === selected) + 1 }}</span
        >
      </button>
      <button
        v-if="e.hp && e.down"
        class="finisher"
        :class="{ ready: e.uid === observed }"
        :data-testid="'finisher-' + e.uid"
        :style="{ left: pct(pos(e).x), top: pct(pos(e).y + pos(e).h * 0.39) }"
        @click="observed === e.uid ? emit('kick') : observe(e.uid)"
      >
        F · {{ observed === e.uid ? '追踢' : '选中' }} {{ (e.down / 1000).toFixed(1) }}s
      </button>
      <template v-if="e.hp && observed === e.uid">
        <template v-for="a in fight.known(e)" :key="a.part">
          <svg>
            <line
              :x1="pct(point(e, a.part).x)"
              :y1="pct(point(e, a.part).y)"
              :x2="pct(tag(e, a.part).x)"
              :y2="pct(tag(e, a.part).y)"
            />
            <circle :cx="pct(point(e, a.part).x)" :cy="pct(point(e, a.part).y)" r="4" />
          </svg>
          <button
            class="part"
            :class="{ danger: a.part === 'hand' && e.charge }"
            :data-testid="'target-' + e.uid + '-' + a.part"
            :title="
              {
                head: '近距离伤害高',
                legs: '减速并削减架势',
                hand: '蓄力时打断',
                body: '稳定伤害',
              }[a.part]
            "
            :style="{ left: pct(tag(e, a.part).x), top: pct(tag(e, a.part).y) }"
            @click="emit('aim', e.uid, a.part)"
          >
            {{ labels[a.part] }}
          </button>
        </template>
      </template>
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
            v-for="n in 9"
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
          v-if="!reduced && age(s) < 150 && (s.kind === 'shot' || s.kind === 'spread')"
          class="muzzle"
          :style="{ left: pct(origin(s)), opacity: 1 - age(s) / 150 }"
        ></div>
        <svg class="impact" v-if="!reduced && age(s) < 240" :style="{ opacity: 1 - age(s) / 240 }">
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
            :class="{ red: s.kind === 'hurt' }"
            :x1="pct(origin(s))"
            y1="100%"
            :x2="pct(point(e, s.part).x + (s.kind === 'spread' ? (n - 3) * 0.024 : 0))"
            :y2="pct(point(e, s.part).y)"
          />
        </svg>
        <div class="pop" :class="{ danger: s.kind === 'hurt' }" :style="popup(e, s, i)">
          {{ s.source }} {{ e.uid }}{{ s.part ? labels[s.part] : '' }} <strong>−{{ s.hp }}</strong>
          <div>
            {{ s.kind === 'hurt' ? '你剩余 ' + s.left : s.stance ? '架势 −' + s.stance : '' }}
            {{ s.effects.join(' ') }}
          </div>
        </div>
      </template>
    </template>
    <div
      v-if="fight.strikes.some((s) => s.kind === 'hurt' && fight.time - s.time < 400)"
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
  z-index: 118;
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
  outline: 1px solid #9af7de99;
  background-color: #87fde40c;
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
  padding: 5px 8px;
  text-align: left;
  background: #091415d9;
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
</style>
