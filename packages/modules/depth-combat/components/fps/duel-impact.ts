import type { ActivePlayerAction, ArenaEvent, FpsArenaEngine } from '../../engine/fps-arena-engine.ts';
import { FIXED_STEP_MS } from '../../engine/combat-clock.ts';
import { deflected } from '../../engine/melee-duel.ts';
import { contactTiming } from './melee-feedback.ts';

export type ImpactPoint = { x: number; y: number; z: number; labelSide: -1 | 1 };

// Consume the settled event, never a preview. In particular a guarded swing
// can deplete stance without doing any HP damage.
export function readDuelImpact(a: FpsArenaEngine, action: ActivePlayerAction, event: ArenaEvent,
  point: ImpactPoint, fistHand: -1 | 1) {
  if (event.duelHit) return readContact(a, action, event, point, fistHand);
}

// One sweep can settle several independent HP changes. Keep each event paired
// with its own sampled body, even if the previous target had a head wound.
export function extractionContacts(a: FpsArenaEngine, action: ActivePlayerAction,
  events: readonly ArenaEvent[], pointFor: (event: ArenaEvent) => ImpactPoint | undefined, hand: -1 | 1) {
  const result: DuelStrike[] = [];
  for (const event of events) {
    if (event.kind !== 'hit' || !event.isQuickKnife || !event.enemyUid || (event.dmg ?? 0) <= 0) continue;
    const point = pointFor(event);
    const contact = point && readContact(a, action, event, point, hand);
    if (contact) result.push(contact);
  }
  // Keep neighbouring labels on opposite sides of a sweep. The points are
  // world anchors, so neither recoil nor turning reorders the labels.
  if (result.length > 1) {
    const ordered = [...result].sort((a, b) => a.point.x - b.point.x);
    ordered[0].point.labelSide = -1;
    ordered[ordered.length - 1].point.labelSide = 1;
  }
  return result;
}

function readContact(a: FpsArenaEngine, action: ActivePlayerAction, event: ArenaEvent,
  point: ImpactPoint, fistHand: -1 | 1) {
  const hit = event.duelHit;
  const tool = action.toolKind;
  if (!event.isQuickKnife || !tool || event.kind !== 'hit' || !event.enemyUid) return;
  const target = a.enemies.find(e => e.uid === event.enemyUid);
  if (!target) return;
  const guarded = deflected(hit);
  const broken = hit?.defense === 'break' || (guarded && target.downMs > 0);
  const damage = guarded ? 0 : event.dmg ?? 0;
  const heavy = action.swingKind === 'thrust';
  const killed = damage > 0 && target.hp === 0;
  const kind = broken ? 'break' : guarded ? 'guard' : killed ? 'finish'
    : hit?.defense === 'braced' ? 'braced' : hit?.counter ? 'counter' : 'hit';
  const strong = broken || killed || (!guarded && hit?.defense !== 'braced' &&
    (hit?.counter || (heavy && hit?.zone !== 'haft')));
  const weight = strong ? 1.24 : guarded ? .85 : kind === 'braced' ? .55
    : tool === 'fist' ? .62 : tool === 'knife' ? .74 : hit?.zone === 'haft' ? .72 : tool === 'axe' ? 1.08 : .94;
  const direction = guarded ? { side: tool === 'fist' ? fistHand : .76, drop: -.55 }
    : kind === 'braced' ? { side: -.48, drop: .12 }
    : hit?.zone === 'haft' ? { side: -.35, drop: .28 }
    : tool === 'pipe' && heavy ? { side: -.64, drop: 1.35 }
    : tool === 'fist' ? { side: -.38 * fistHand, drop: -.8 } : undefined;
  return {
    id: action.actionId, uid: target.uid, tool, fistHand, point, damage, heavy, guarded, strong, weight, kind, direction,
    part: event.part ?? (hit ? target.recentHitPart : 'body'), zone: hit?.zone,
    at: a.elapsedMs + FIXED_STEP_MS, recovery: action.recoveryTotalMs, stop: event.meleeStopMs ?? 0,
    // An attack that powers through the blow must retain its visible tell.
    attacking: target.chargeMs > 0,
  } as const;
}

export type DuelStrike = NonNullable<ReturnType<typeof readContact>>;

export function duelImpactFrame(s: DuelStrike | undefined, a: FpsArenaEngine, reduced: boolean, fallMs = 0) {
  if (!s || a.interaction || a.grabbedByUid) return;
  const age = Math.max(0, a.elapsedMs - s.at, fallMs);
  const current = a.playerAction.active?.actionId === s.id;
  if (age >= 460 && (!current || age >= s.recovery)) return;
  const timing = contactTiming(age, s.recovery, s.stop, current);
  const metal = s.guarded || s.kind === 'break';
  // Fade out before the moving grip has left the original contact patch.
  const trailMs = s.guarded ? 40 : s.heavy ? 74 : 56;
  const trail = !reduced && timing.live && s.tool !== 'fist'
    ? Math.max(0, 1 - Math.max(0, age - timing.hold) / trailMs) : 0;
  const flash = s.damage && age < 50
    ? (reduced ? .2 : s.attacking ? .24 : s.strong ? .89 : .69) * (1 - age / 50) : 0;
  return {
    ...s, ...timing, age, reduced, metal, flash,
    number: s.damage > 0 && age < 455,
    spray: !reduced && s.tool !== 'fist' && s.zone !== 'haft' && s.damage > 0 && !s.guarded && age < 280,
    sparks: !reduced && metal && age < 255,
    wave: age < (s.strong ? 218 : 160),
    trail,
  };
}

export type DuelFrame = NonNullable<ReturnType<typeof duelImpactFrame>>;
