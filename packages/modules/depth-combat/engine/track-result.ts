import type { DepthCombatRequest } from '../hooks.ts';
import type { DepthCombatResult } from './combat-types.ts';
import {
  AttacheCaseBoard,
  type SerializedCaseState,
} from '../../../shared/case/engine/case-board.ts';
import type { GridCaseCatalog } from '../../../schema/grid-case.ts';
import { BeltFight, type Loadout } from './belt.ts';

export type TrackResult = DepthCombatResult & {
  layout: SerializedCaseState;
  summary: { elapsed: number; kicks: number; wait: number; interrupts: number; log: string[] };
};
export function trackLoad(req: DepthCombatRequest): Loadout {
  const { pistol, shotgun } = req.ammo;
  return {
    hp: req.playerHp,
    maxHp: req.maxHp,
    knife: req.knifeDurability,
    bonus: req.controlBonus ?? 0,
    saved: req.enemiesSnapshot,
    ammo: { pistol: pistol.mag + pistol.reserve, shotgun: shotgun.mag + shotgun.reserve },
  };
}

export function settleTrack(b: BeltFight, req: DepthCombatRequest): TrackResult {
  if (!b.outcome) throw new Error('尚未结束');
  const start = trackLoad(req);
  const pistolShots = start.ammo.pistol - b.ammo.pistol;
  const shotgunShots = start.ammo.shotgun - b.ammo.shotgun;
  const pool = (id: 'pistol' | 'shotgun') => {
    const mag = Math.max(0, req.ammo[id].mag - (start.ammo[id] - b.ammo[id]));
    return { mag, reserve: b.ammo[id] - mag };
  };
  const inventoryDelta: Record<string, number> = {};
  const layout = b.board.serialize();
  layout.placed = layout.placed.filter((item) => {
    if (!b.consumed.includes(item.uid)) return true;
    const id = b.board.getDef(item)?.exploreItemId;
    if (id) inventoryDelta[id] = (inventoryDelta[id] ?? 0) - 1;
    return false;
  });
  return {
    layout,
    inventoryDelta,
    outcome: b.outcome,
    nextHp: b.hp,
    nextKnifeDurability: b.knife,
    nextAmmo: { pistol: pool('pistol'), shotgun: pool('shotgun') },
    remainingEnemies: b.living.map((e) => ({ ...e.unit, uid: e.uid, hp: e.hp, maxHp: e.spec.hp })),
    stats: {
      shotsFired: pistolShots + shotgunShots,
      shotsHit: pistolShots + shotgunShots,
      weakpointHits: 0,
      staggers: b.knees,
      parries: 0,
      blocks: 0,
      meleeExecutions: b.kicks,
      axesShotDown: 0,
      kills: b.foes.length - b.living.length,
      damageTaken: b.damageTaken,
      healsUsed: b.consumed.length,
      railTargetsHit: 0,
      coversDestroyed: 0,
      bossCancels: 0,
      latchersCleared: 0,
      pistolShots,
      shotgunShots,
      knifeSpent: start.knife - b.knife,
      evacuated: b.outcome === 'evacuated',
    },
    summary: {
      elapsed: b.time,
      kicks: b.kicks,
      wait: b.energyWait,
      interrupts: b.interrupts,
      log: b.history,
    },
  };
}

// Scripted inputs for walkthroughs. No synthetic damage, ammo or enemy health.
export function playTrack(
  req: DepthCombatRequest,
  catalog: GridCaseCatalog,
  goal: DepthCombatResult['outcome'],
) {
  const board = AttacheCaseBoard.deserialize(req.layout, catalog);
  const b = new BeltFight(req.encounter, board, trackLoad(req));
  b.readyWeapon();
  b.equipDefault();
  if (goal === 'defeated') for (const g of b.guns) g.active = false;
  b.toggle();
  if (goal === 'evacuated') {
    b.advance(1500);
    b.withdraw();
  }
  while (!b.outcome) {
    if (goal === 'victory') {
      for (const g of b.guns) {
        if (g.ammo && !b.ammo[g.ammo] && g.active) b.hold(g.uid);
      }
      for (const g of b.guns) {
        if (!g.active && b.used + g.cost <= b.cap && (g.ammo ? b.ammo[g.ammo] : b.knife))
          b.hold(g.uid);
        if (!g.active) continue;
        const ranged = b.living.find((e) => e.spec.ranged);
        const foe = g.ammo && ranged ? ranged : b.living[0];
        if (!foe) break;
        const part =
          foe.spec.ranged && foe.charge && foe.hp > g.damage
            ? 'hand'
            : foe.distance <= b.rules.parts.headRange
              ? 'head'
              : 'body';
        if (g.order?.enemy !== foe.uid || g.order?.part !== part) b.aim(foe.uid, part, g.uid);
      }
    }
    if (b.time >= 60000) b.withdraw();
    b.advance(50);
  }
  return settleTrack(b, req);
}
