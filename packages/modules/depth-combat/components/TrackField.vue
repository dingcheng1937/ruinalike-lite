<script setup lang="ts">
import { onMounted, onUnmounted, ref, computed } from 'vue';
import type { ActionFight } from '../engine/action';
import art, { collisionRaw, headAnchors } from '@combat-art';
import { parseSpriteCollisionCatalog, silhouette } from '../renderer/sprite-collision';
import { CorridorScene } from '../renderer/corridor-scene';
import { labels, type Foe, type Part, type Strike } from '../engine/track';
const props = defineProps<{
  fight: ActionFight;
  selected: string;
  hover: string;
  revision: number;
  pointed: string;
  observed: string;
}>();
const emit = defineEmits<{
  complete: [];
  point: [id: string];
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
// A killing execution ends the simulation immediately. Only its presentation
// continues until the result panel takes over.
const finalElapsed = ref(0);
function rushProgress() {
  const f = props.fight;
  return f.rush && !reduced ? Math.min(1, (f.time - f.rush.start + finalElapsed.value) / 360) : 1;
}
function recoil(e: Foe) {
  const hit = props.fight.knockback.get(e.uid);
  if (!hit || reduced) return { offset: 0, lift: 0, tilt: 0 };
  const t = Math.min(
    1,
    (props.fight.time - hit.start + finalElapsed.value) / (hit.launch ? 480 : 230),
  );
  const arc = Math.sin(t * Math.PI);
  return {
    offset: hit.meters * (1 - t) ** 2,
    lift: hit.launch ? arc * 0.14 : 0,
    tilt: arc * (hit.launch ? 36 : 8),
  };
}
function pos(e: Foe) {
  const leap =
    props.fight.pursuit.has(e.uid) && !reduced ? Math.pow(e.charge / props.fight.windup(e), 4) : 0;
  const f = props.fight,
    rush = f.rush,
    t = rushProgress();
  const approach = Math.min(1, t * 2.5);
  const kick = recoil(e);
  const depth = e.distance - kick.offset + (rush?.shift ?? 0) * (1 - approach) ** 2;
  const thrust = rush?.target === e.uid ? Math.min(approach, (1 - t) * 2.5) : 0;
  const zoom = Math.max(leap, thrust);
  const d = depth * (1 - zoom) + f.tuning.contact * zoom;
  const close =
    !reduced && e.charge && !f.projectile(e) && !f.whiffs.has(e.uid)
      ? Math.pow(e.charge / f.windup(e), 3)
      : 0;
  const h = Math.min(0.79, 3.95 / (d + 3.5)) + close * 0.28;
  const lane = laneOffset(e);
  const walk = !reduced && !e.down && !e.rest && !e.charge && e.hp > 0 && d > e.spec.range;
  const stride = walk ? Math.sin(d * 6) : 0;
  return {
    x: 0.5 + (1 - thrust) * lane * Math.min(1, 0.68 + 2 / (d + 3)) + stride * h * 0.022,
    y: 0.57 - kick.lift - h * (0.46 + Math.abs(stride) * 0.024),
    h,
  };
}
const frames = parseSpriteCollisionCatalog(collisionRaw)?.frames ?? [];
const images = new Map<string, HTMLImageElement>();
const masks = new Map<string, Record<string, string>>();
const loaded = ref(0);
const hoverPart = ref('');
function over(e?: Foe, part?: Part) {
  hoverPart.value = e && part ? e.uid + part : '';
  emit('point', e?.uid ?? '');
}
function picked(e: Foe, part: Part) {
  const f = props.fight,
    q = f.preselected;
  return (
    hoverPart.value === e.uid + part ||
    (q?.enemy === e.uid && q.part === part) ||
    f.guns.some((g) => g.active && f.current(g).enemy === e.uid && f.current(g).part === part) ||
    strikes(e).some((s) => s.part === part && age(s) < 180)
  );
}
function sprite(e: Foe) {
  return art[e.unit.archetypeId] ? e.unit.archetypeId : 'default';
}
function region(e: Foe, part: Part, pose: number) {
  const frame =
    frames.find((f) => f.archetypeId === e.unit.archetypeId && f.pose === pose) ??
    frames.find((f) => f.pose === pose);
  const box = frame?.parts;
  const head = headAnchors[sprite(e)]?.[pose];
  const kneel = pose === 3;
  const special = sprite(e) !== 'default';
  const a = props.fight.known(e).find((a) => a.part === part);
  switch (part) {
    case 'shell':
      return { part, x: 80, y: 150, w: 160, h: 300 };
    case 'head':
      return {
        part,
        x: head?.[0] ?? (a?.x ?? 0.5) * 160,
        y: head?.[1] ?? (a?.y ?? 0.3) * 300,
        w: (box?.HEAD?.w ?? 0.3) * 160,
        h: (box?.HEAD?.h ?? 0.18) * 300,
      };
    case 'legs': {
      const top = kneel ? 230 : special ? 207 : Math.min(184, (box?.LEGS?.y ?? 0.7) * 300);
      return { part, x: 80, y: (300 + top) / 2, w: 160, h: 300 - top };
    }
    case 'hand': {
      const [x, y] = (special
        ? [
            [70, 170],
            [38, 96],
            [45, 183],
            [56, 244],
          ]
        : [
            [42, 190],
            [87, 53],
            [57, 166],
            [74, 258],
          ])[pose] ?? [80, 150];
      return { part, x, y, w: pose === 1 ? 78 : 56, h: pose === 1 ? 68 : 52 };
    }
    case 'weak':
      return {
        part,
        x: (a?.x ?? 0.3) * 160 + (kneel ? 10 : 0),
        y: kneel ? 202 : (a?.y ?? 0.45) * 300,
        w: 34,
        h: 38,
      };
    case 'body':
      return { part, x: 80, y: kneel ? 206 : 145, w: 160, h: 300 };
  }
}
function mask(e: Foe, part: Part) {
  if (!loaded.value || !e.hp) return '';
  const image = images.get(sprite(e));
  if (!image) return '';
  const pose = motion(e).pose;
  const parts = props.fight.known(e).map((a) => a.part);
  const key = [e.unit.archetypeId, pose, ...parts].join('/');
  if (!masks.has(key)) {
    const order: Part[] = ['shell', 'head', 'weak', 'hand', 'legs', 'body'];
    masks.set(
      key,
      silhouette(
        image,
        pose,
        order
          .filter((p) => parts.includes(p) || p === 'hand')
          .map((p) => {
            const box = region(e, p, pose);
            return p === 'hand' && !parts.includes(p) ? { ...box, part: 'body' } : box;
          }),
      ),
    );
  }
  return masks.get(key)?.[part] ?? '';
}
function aspect() {
  return host.value ? host.value.clientHeight / Math.max(1, host.value.clientWidth) : 0.72;
}
function point(e: Foe, part: Part = 'body') {
  const p = pos(e),
    { pose, scale, tilt } = motion(e);
  const a = region(e, part, pose);
  const angle = (tilt * Math.PI) / 180,
    dx = a.x - 80,
    dy = a.y - 285;
  return {
    x: p.x + (aspect() * p.h * scale * (dx * Math.cos(angle) - dy * Math.sin(angle))) / 300,
    y: p.y + (p.h * (285 + scale * (dy * Math.cos(angle) + dx * Math.sin(angle)))) / 300,
  };
}
function strikes(e: Foe) {
  return props.fight.strikes.filter(
    (s) => s.enemy === e.uid && age(s) < (s.effects.length ? 1150 : 760),
  );
}
function age(s: Strike) {
  return props.fight.time - s.time + finalElapsed.value;
}
function anchor(uid?: string) {
  const active = props.fight.guns.filter((g) => g.active);
  return (active.findIndex((g) => g.uid === uid) + 0.5) / active.length;
}
function zone(e: Foe, part: Part) {
  const p = pos(e),
    a = point(e, part);
  // Keep the inward flight path clear of the thrower's targets.
  const side = props.fight.projectile(e)
    ? p.x >= 0.5
      ? 1
      : -1
    : part === 'hand' || part === 'weak'
      ? 1
      : -1;
  const w = host.value?.clientWidth || 960,
    h = host.value?.clientHeight || 480;
  const gap = (part === 'shell' ? 54 : part === 'hand' ? 42 : 33) / w;
  const x = p.x + side * (p.h * aspect() * 0.18 + gap);
  const y =
    part === 'hand' && props.fight.projectile(e)
      ? Math.min(a.y, point(e, 'body').y - 68 / h)
      : part === 'weak' && props.fight.known(e).some((a) => a.part === 'hand')
        ? Math.min(a.y, point(e, 'hand').y - 34 / h)
        : part === 'head'
          ? Math.min(a.y, point(e, 'body').y - 34 / h)
          : part === 'legs'
            ? Math.max(a.y, point(e, 'body').y + 34 / h)
            : a.y;
  return {
    x: Math.max(gap, Math.min(1 - gap, x)),
    y: Math.max(part === 'hand' ? 0.23 : 0.29, Math.min(0.89, y)),
  };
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
type Weapon = ActionFight['guns'][number];
function stock(g: Weapon) {
  return g.ammo ? props.fight.ammo[g.ammo] : props.fight.durability[g.uid];
}
function cooldown(g: Weapon) {
  const f = props.fight;
  if (!stock(g)) return g.ammo ? '空弹' : '损毁';
  if (g.delay) return '举枪';
  if (g.progress < g.cooldown) return ((g.cooldown - g.progress) / 1000).toFixed(1) + 's';
  return f.available(g) ? '就绪' : '缺体力';
}
function held(g: ActionFight['guns'][number]) {
  const f = props.fight;
  const { x, width } = handPose(g.side, g.kind === 'spread');
  const t = Math.min(1, (f.time - g.fired) / (g.kind === 'spread' ? 480 : 320));
  const pulse = reduced ? 0 : Math.sin(Math.PI * Math.sqrt(t)) * (1 - t);
  const blade = g.kind === 'knife';
  const empty = g.ammo ? !f.ammo[g.ammo] : !f.durability[g.uid];
  const lower =
    (g.kind === 'spread' ? 0.23 : 0) +
    (empty ? 0.42 * t : 0) +
    g.delay / Math.max(1, f.tuning.draw) +
    (f.fleeing || guarding() ? 0.6 : g.uid === props.selected ? 0 : 0.08);
  const roll = blade ? pulse * 48 : pulse * (g.kind === 'spread' ? 19 : 12);
  return {
    left: pct(x),
    width: pct(width),
    filter: !f.available(g)
      ? 'brightness(.4)'
      : f.time - (f.readyAt.get(g.uid) ?? -1000) < 300
        ? 'brightness(1.65) drop-shadow(0 0 7px #ffd35a)'
        : 'none',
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
  if (hit)
    return age(hit) < 120
      ? '攻击'
      : hit.effects.includes('完美弹反') && hit.source !== '飞斧'
        ? '硬直'
        : '后摇';
  if (f.whiffs.has(e.uid)) return '精准击退';
  if (f.defended.has(e.uid)) return f.defended.get(e.uid) === 'perfect' ? '弹反锁定' : '已格挡';
  const attack = f.pursuit.has(e.uid) ? '狂暴' : '前摇';
  return attack + (f.time < Math.max(f.bladeUntil, f.nextGuard) ? ' · 防御冷却' : ' · 空格');
}
function guarding() {
  const f = props.fight;
  return (
    f.blade &&
    (rushProgress() < 1 ||
      f.guardUntil > f.time ||
      f.defended.size ||
      f.strikes.some(
        (s) =>
          age(s) < 260 && (s.kind === 'kick' || s.effects.some((x) => /格挡|弹反|招架/.test(x))),
      ))
  );
}
function axe(e: Foe) {
  const p = point(e, 'hand'),
    hit = recentHit(e);
  const t = hit ? 1 - age(hit) / 380 : Math.pow(e.charge / props.fight.windup(e), 2);
  const swing = reduced ? 0 : hit ? 1 : t;
  const blocked = hit?.effects.includes('完美弹反');
  return {
    left: pct(p.x + (0.5 - p.x) * swing * 0.36),
    top: pct(p.y + (0.68 - p.y) * swing),
    width: pct(0.04 + 0.14 * swing),
    opacity: hit ? t : 1,
    transform:
      'translate(-35%,-30%) rotate(' + (-42 + 100 * swing + (blocked ? 180 * (1 - t) : 0)) + 'deg)',
  };
}
function bar(e: Foe) {
  const p = pos(e),
    f = props.fight;
  const hit = recovery(e);
  const flight = e.charge && f.projectile(e) ? axe(e) : undefined;
  const ready =
    !f.defended.has(e.uid) &&
    f.time >= Math.max(f.resumeUntil, f.nextGuard, f.bladeUntil) &&
    f.knife >= f.tuning.guardCost;
  return {
    left: pct(Math.min(0.91, Math.max(0.09, p.x + (e.spec.ranged ? -0.06 : 0)))),
    top: pct(Math.max(0.265, Math.min(f.fleeing ? 0.32 : 0.39, point(e, 'head').y - p.h * 0.15))),
    ...(flight
      ? {
          left: 'calc(' + flight.left + (p.x >= 0.5 ? ' - ' : ' + ') + '42px)',
          top: 'max(24%, calc(' + flight.top + ' - 24px))',
        }
      : {}),
    '--end': pct(hit ? 0 : 1 - f.perfectWindow(e) / f.windup(e)),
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
function motion(e: Foe) {
  const recent = strikes(e)[0];
  const t = !recent || reduced ? 1 : Math.min(1, age(recent) / 330);
  const pulse = Math.sin(Math.PI * t) * (1 - t);
  const attack = recent?.kind === 'hurt';
  const parry = attack && recent.effects.includes('完美弹反');
  const deflected = parry && recent.source === '飞斧';
  const hit = !attack && t < 0.44;
  const wind = !reduced && e.charge ? Math.pow(e.charge / props.fight.windup(e), 3) : 0;
  const tilt = deflected ? 0 : (attack ? -10 : 14) * pulse - wind * 5;
  const scale = deflected ? 1 : 1 + (parry ? -0.35 : attack ? 0.42 : -0.14) * pulse - wind * 0.04;
  const closing = props.fight.rush?.target === e.uid && rushProgress() < 0.42;
  const pose = closing
    ? 3
    : !e.hp && !recoil(e).lift
      ? 4
      : e.down
        ? 3
        : hit
          ? 2
          : e.charge || e.spec.ranged
            ? 1
            : 0;
  return { pose, scale, tilt: tilt + recoil(e).tilt, hit };
}
function style(e: Foe) {
  const p = pos(e),
    { pose, scale, tilt, hit } = motion(e);
  const intensity = Math.max(
    0,
    1 - 3 * Math.hypot(light.value.x - p.x, light.value.y - p.y - p.h * 0.4),
  );
  return {
    left: pct(p.x),
    top: pct(p.y),
    height: pct(p.h),
    zIndex:
      props.fight.rush?.target === e.uid && rushProgress() < 0.75
        ? 100
        : 100 - Math.round(e.distance * 2),
    transform: 'translateX(-50%) scale(' + scale + ') rotate(' + tilt + 'deg)',
    filter: 'brightness(' + (hit ? 2.2 : 0.65 + intensity * 0.65) + ')',
    backgroundImage: 'url(' + (art[e.unit.archetypeId] ?? art.default) + ')',
    backgroundPosition: pose * 25 + '% bottom',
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
    (e) => e.hp || strikes(e).some((s) => s.effects.includes('击杀') && age(s) < 1150),
  );
});
function defenseResult(s: Strike) {
  if (s.effects.includes('挥空')) return '挥空';
  if (s.effects.includes('完美弹反')) return '精准弹反';
  if (s.effects.some((x) => x.includes('护盾'))) return '护盾全挡';
  const defense = s.effects.find((x) => /格挡|招架/.test(x));
  return (defense ? defense + ' ' : '') + (s.hp ? '−' + s.hp + ' HP' : '全挡');
}
function throwing(e: Foe) {
  return e.spec.ranged && !props.fight.pursuit.has(e.uid) && recentHit(e)?.source !== '追击';
}
function popup(e: Foe, s: Strike, index: number) {
  return {
    marginTop: (reduced ? 0 : -Math.min(16, age(strikes(e)[0] ?? s) * 0.045)) + 'px',
    left: pct(Math.min(0.88, pos(e).x + (s.kind === 'hurt' ? 0 : 0.115))),
    top:
      'calc(' +
      pct(s.kind === 'hurt' ? (props.fight.fleeing ? 0.7 : 0.4) : 0.54) +
      ' + ' +
      index * 55 +
      'px)',
  };
}
function observe(id: string) {
  emit('observe', id);
}
onMounted(() => {
  for (const [key, url] of Object.entries(art)) {
    if (key === 'hands') continue;
    const image = new Image();
    image.onload = () => {
      images.set(key, image);
      loaded.value++;
    };
    image.src = url;
  }
  try {
    scene = new CorridorScene(host.value!, true);
  } catch {
    host.value!.replaceChildren();
  }

  let previous = '';
  let last = performance.now();
  function draw(now: number) {
    if (props.fight.outcome === 'victory') {
      // Finish the longest hit feedback first, then hold for one real second.
      if (finalElapsed.value < 2150) {
        finalElapsed.value += Math.min(100, now - last);
        if (finalElapsed.value >= 2150) emit('complete');
      }
    } else if (finalElapsed.value) finalElapsed.value = 0;
    last = now;
    const e = props.fight.living.find((e) => e.uid === props.observed);
    const goal = e ? point(e) : pointer;
    const l = light.value;
    for (const k of ['x', 'y'] as const)
      if (Math.abs(l[k] - goal[k]) > 0.001) l[k] += (goal[k] - l[k]) * 0.2;
    const flash =
      !reduced &&
      !props.fight.paused &&
      props.fight.strikes.some((s) => ['shot', 'spread'].includes(s.kind) && age(s) < 90)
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
  <div
    class="field"
    :class="{ escaping: fight.fleeing }"
    :data-frame="revision"
    @contextmenu.prevent="fight.preselected = undefined"
    @pointermove="move"
    @click.self="observe('')"
  >
    <div ref="host" class="hall"></div>
    <div v-if="fight.fleeing && !fight.outcome" class="exitProgress">
      <strong>撤离中</strong
      ><span>{{ (fight.retreat / 1000).toFixed(1) }} / {{ fight.tuning.exit / 1000 }} s</span>
      <progress :value="fight.retreat" :max="fight.tuning.exit" />
    </div>
    <div
      v-if="rushProgress() < 1"
      class="rush"
      :style="{ opacity: Math.sin(rushProgress() * Math.PI) }"
    ></div>
    <button
      v-for="e in visible"
      :key="e.uid"
      tabindex="-1"
      class="actor"
      :style="style(e)"
      :disabled="!e.hp"
      :class="{ seen: e.uid === observed }"
      :aria-label="'观察 ' + e.uid + e.spec.name"
      :data-testid="'sprite-' + e.uid"
    >
      <svg v-if="e.hp" viewBox="0 0 160 300" class="silhouette">
        <path
          v-for="a in fight.known(e)"
          :key="a.part"
          :d="mask(e, a.part)"
          :data-testid="'region-' + e.uid + '-' + a.part"
          :class="{ lit: picked(e, a.part) }"
          @pointerenter="over(e, a.part)"
          @pointerleave="over()"
          @click.stop="emit('aim', e.uid, a.part, false)"
          @contextmenu.prevent.stop="emit('aim', e.uid, a.part, true)"
        />
      </svg>
    </button>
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
    <div
      v-for="g in fight.guns.filter((x) => x.active)"
      :key="g.uid"
      class="handHud"
      :class="{ ready: fight.available(g), empty: !stock(g) }"
      :style="{ left: pct(g.kind === 'spread' ? 0.69 : g.side === -1 ? 0.12 : 0.88) }"
    >
      <b
        :key="g.shots"
        :class="{ low: stock(g) <= 3, popAmmo: g.ammo && g.shots && fight.time - g.fired < 280 }"
        >{{ stock(g) }}<small>{{ g.ammo ? ' 发' : ' 耐久' }}</small></b
      >
      <span>{{ cooldown(g) }}</span>
      <i
        :style="{
          width: pct(
            g.delay ? 1 - g.delay / Math.max(1, fight.tuning.draw) : g.progress / g.cooldown,
          ),
        }"
      />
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
        <div v-if="e.charge || (!fight.fleeing && recovery(e))" class="tell" :style="bar(e)">
          <b>{{ tell(e) }}</b>
          <div><i /></div>
        </div>
        <div
          v-else-if="fight.fleeing && !e.down"
          class="chase"
          :class="{ hot: fight.backing >= 1500, warm: fight.backing >= 1000 }"
          :style="{
            left: pct(pos(e).x),
            top: pct(Math.max(0.265, Math.min(0.32, point(e, 'head').y - pos(e).h * 0.2))),
          }"
        >
          {{
            fight.enraged
              ? '狂暴！'
              : '想逃？ ' +
                (Math.ceil((fight.chaseDelay - fight.backing) / 100) / 10).toFixed(1) +
                's'
          }}
          <i :style="{ width: pct(fight.backing / fight.chaseDelay) }" />
        </div>
        <div
          v-if="atlas && throwing(e) && (e.charge || recentHit(e))"
          class="axe"
          :style="[sheet, axe(e)]"
        ></div>
        <svg
          v-if="!throwing(e) && recentHit(e) && !reduced"
          class="slash"
          viewBox="0 0 180 160"
          :key="recentHit(e)?.seq"
          :class="{ miss: recentHit(e)?.effects.includes('挥空'), blocked: !recentHit(e)?.hp }"
          :style="{
            left: pct(pos(e).x),
            top: pct(point(e).y),
            opacity: Math.min(1, (380 - age(recentHit(e)!)) / 180),
          }"
        >
          <path
            d="M124 4 Q57 49 4 116 Q39 82 66 67 L62 66 Z M157 6 Q81 51 21 148 Q64 96 99 72 L92 74 Z M177 31 Q111 68 59 157 Q87 119 128 90 L119 94 Z"
          />
        </svg>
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
            picked: picked(e, a.part),
          }"
          :style="{ left: pct(zone(e, a.part).x), top: pct(zone(e, a.part).y) }"
          :data-testid="'target-' + e.uid + '-' + a.part"
          @pointerenter="over(e, a.part)"
          @pointerleave="over()"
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
        @pointerenter="over(e)"
        @pointerleave="over()"
        @click="observe(e.uid)"
      >
        <strong>{{ e.uid }} {{ fight.unknown(e) ? '未知' : e.spec.name }}</strong
        >　{{ fight.band(e.distance) }} · {{ state(e) }}
        <span v-if="e.charge || e.rest || e.down"> · {{ e.distance.toFixed(1) }}m</span>
        <div>架势 {{ e.stance }}　·　生命 {{ e.hp }}</div>
        <span
          v-if="!fight.fleeing && fight.backing && !fight.outcome"
          class="cooling"
          :class="{ rage: fight.enraged }"
        >
          {{
            fight.enraged
              ? '狂暴恢复中 ' + (Math.ceil(fight.rageRecovery / 100) / 10).toFixed(1) + 's'
              : '警戒消退 ' + Math.ceil((100 * fight.backing) / fight.chaseDelay) + '%'
          }}
          <i
            :style="{
              width: pct(
                fight.enraged
                  ? fight.rageRecovery / fight.recoveryDuration
                  : fight.backing / fight.chaseDelay,
              ),
            }"
          />
        </span>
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
        @pointerenter="over(e)"
        @pointerleave="over()"
        @click="emit('execute', e)"
      >
        {{ fight.executionTarget(pointed) === e ? '[F] ' : '' }}冲锋处决
        {{ (e.down / 1000).toFixed(1) }}s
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
          v-if="s.effects.includes('完美弹反') && age(s) < 330"
          class="spark"
          :style="{ left: pct(pos(e).x), top: pct(point(e).y) }"
        />
        <div
          class="pop"
          :class="{ danger: s.kind === 'hurt' && s.hp, guard: s.kind === 'hurt' && !s.hp }"
          :style="popup(e, s, i)"
        >
          <b v-if="s.feedback" :class="'mark m' + s.feedback">{{ s.feedback }}</b
          >{{ s.kind === 'hurt' ? s.source : '' }}
          <strong>{{ s.kind === 'hurt' ? defenseResult(s) : '−' + s.hp }}</strong>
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
            {{
              s.effects
                .filter((x) => s.kind !== 'hurt' || !/格挡|招架|护盾|弹反|挥空/.test(x))
                .join(' · ')
                .replace('打断', '打断 · 蓄力取消')
            }}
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
.escaping .orders,
.escaping .leader {
  display: none;
}
.escaping .part {
  opacity: 0.18 !important;
}
.escaping .part:hover {
  opacity: 1 !important;
}
.actor {
  outline: none;
  pointer-events: none;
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
.cooling {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  text-align: center;
  font: bold 12px/18px monospace;
  color: #ffc878;
  background: #091415f5;
  padding-bottom: 3px;
  pointer-events: none;
}
.cooling.rage {
  color: #ff8065;
}
.cooling i {
  position: absolute;
  bottom: 0;
  left: 0;
  height: 3px;
  background: currentColor;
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
.badge > i {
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
.silhouette path {
  pointer-events: fill;
  fill: transparent;
  stroke: none;
  cursor: crosshair;
}
.silhouette path.lit {
  fill: #ffd46888;
  filter: drop-shadow(0 0 3px #ffc154);
}
.exitProgress,
.chase,
.slash,
.spark,
.rush {
  position: absolute;
  pointer-events: none;
  z-index: 126;
}
.exitProgress,
.chase {
  transform: translate(-50%, -50%);
  background: #071210ee;
  color: #ffdea2;
  box-shadow: 0 3px 16px #0009;
}
.exitProgress {
  top: 55%;
  left: 50%;
  width: clamp(200px, 23%, 350px);
  padding: 10px 16px;
  border: 1px solid #af9768;
  font-size: 16px;
  font-variant-numeric: tabular-nums;
}
.exitProgress span {
  float: right;
}
.exitProgress progress {
  display: block;
  margin-top: 6px;
  width: 100%;
  height: 12px;
  accent-color: #ffca70;
}
.chase {
  font: bold 13px monospace;
  padding: 4px 9px 6px;
  white-space: nowrap;
}
.chase i {
  position: absolute;
  bottom: 0;
  left: 0;
  height: 3px;
  background: currentColor;
}
.chase.warm {
  color: #ffa046;
}
.chase.hot {
  color: #ff6253;
}
.rush {
  inset: 0;
  box-shadow: inset 0 0 100px 24px #fbd69755;
}
.slash,
.spark {
  width: 16%;
  aspect-ratio: 1;
  transform: translate(-50%, -50%);
  animation: cut 0.3s ease-out forwards;
  z-index: 118;
}
svg.slash {
  width: clamp(180px, 29%, 410px);
  height: auto;
  inset: auto;
  fill: #fff2d8;
  stroke: #ff5336;
  stroke-width: 1.4;
  filter: drop-shadow(0 0 6px #ff5025);
  animation: rake 0.16s ease-out both;
}
@keyframes rake {
  from {
    transform: translate(-37%, -63%) scale(0.72);
  }
  to {
    transform: translate(-50%, -50%) scale(1);
  }
}
.spark {
  background:
    radial-gradient(circle, #fff 3%, #ffcb5f66 14%, transparent 50%),
    repeating-conic-gradient(#fff7b7 0deg 2deg, transparent 3deg 23deg);
  filter: drop-shadow(0 0 6px #ffb529);
  border-radius: 50%;
}
@keyframes cut {
  from {
    transform: translate(-50%, -50%) rotate(-65deg) scale(0.35);
  }
  to {
    transform: translate(-50%, -50%) rotate(35deg) scale(1.4);
    opacity: 0;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .chase.hot {
    animation: pulseWarning 0.36s infinite alternate;
  }
  @keyframes pulseWarning {
    to {
      box-shadow: 0 0 12px #ff4f3d;
    }
  }
}
@media (prefers-reduced-motion: reduce) {
  .spark {
    animation: none;
  }
}
.slash.blocked {
  stroke: #edb544;
  filter: drop-shadow(0 0 6px gold);
  clip-path: inset(0 0 48% 0);
}
.slash.miss {
  margin-left: 11%;
  filter: grayscale(1);
  clip-path: none;
}
.handHud {
  position: absolute;
  bottom: 4%;
  transform: translateX(-50%);
  display: flex;
  align-items: baseline;
  gap: 10px;
  z-index: 111;
  padding: 4px 10px 6px;
  background: #061012db;
  border-bottom: 2px solid #576266;
  color: #c3cdcb;
  pointer-events: none;
  font: 14px monospace;
}
.handHud.ready {
  color: #95ffda;
}
.handHud b {
  font-size: 21px;
  color: white;
}
.handHud small {
  font-size: 12px;
}
.handHud i {
  position: absolute;
  bottom: -2px;
  left: 0;
  height: 3px;
  background: currentColor;
}
.handHud .low {
  color: #ffaf52;
}
.handHud.empty b,
.handHud.empty {
  color: #ff6353;
}
@media (prefers-reduced-motion: no-preference) {
  .popAmmo {
    animation: ammoJump 0.27s ease-out;
  }
  @keyframes ammoJump {
    35% {
      transform: translateY(-8px) scale(1.35);
      color: #ffe39d;
    }
  }
}
</style>
