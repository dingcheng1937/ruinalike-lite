import type { DepthCombatRequest } from '../hooks.ts';
import type { DepthCombatResult } from './combat-types.ts';
import {
  AttacheCaseBoard,
  type SerializedCaseState,
} from '../../../shared/case/engine/case-board.ts';
import type { GridCaseCatalog } from '../../../schema/grid-case.ts';
import { ActionFight } from './action.ts';
import { BeltFight, type Loadout, type CombatMemory } from './belt.ts';

export type TrackResult = DepthCombatResult & {
  combat?: CombatMemory;
  layout: SerializedCaseState;
  summary: {
    activations?: ActionFight['activations'];
    elapsed: number;
    kicks: number;
    wait: number;
    interrupts: number;
    log: string[];
  };
};
export function trackLoad(req: DepthCombatRequest): Loadout {
  const { pistol, shotgun } = req.ammo;
  return {
    archive: req.archive,
    combat: req.combat,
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
  const stats = b instanceof ActionFight ? b.stats : undefined;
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
    combat: b instanceof ActionFight ? b.memory() : undefined,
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
      weakpointHits: stats?.weak ?? 0,
      staggers: b.knees,
      parries: stats?.parries ?? 0,
      blocks: stats?.blocks ?? 0,
      meleeExecutions: stats?.executions ?? b.kicks,
      axesShotDown: 0,
      kills: b.foes.length - b.living.length,
      damageTaken: b.damageTaken,
      healsUsed: b.board.placed.filter(
        (i) => b.consumed.includes(i.uid) && b.board.getDef(i)?.healAmount,
      ).length,
      railTargetsHit: 0,
      coversDestroyed: 0,
      bossCancels: 0,
      latchersCleared: 0,
      pistolShots,
      shotgunShots,
      knifeSpent: stats?.knifeSpent ?? start.knife - b.knife,
      evacuated: b.outcome === 'evacuated',
    },
    summary: {
      activations:
        b instanceof ActionFight &&
        b.guns.some((g) => g.precisionBonus || g.interruptDamage || g.guardSaving)
          ? { ...b.activations }
          : undefined,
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
  const b = new ActionFight(req.encounter, board, trackLoad(req));

  if (goal === 'victory') for (const foe of b.living) if (b.unknown(foe)) b.unlock(foe);
  b.toggle();
  if (goal === 'evacuated') {
    b.readyWeapon();
    const gun = b.guns.find((g) => g.active);
    if (gun && b.living.length) {
      b.target(gun.uid, b.living[0].uid, 'body');
      b.advance(b.tuning.draw);
    }
    b.withdraw();
  }
  while (!b.outcome) {
    if (
      goal !== 'defeated' &&
      b.living.some((e) => e.charge && b.windup(e) - e.charge <= b.perfectWindow(e))
    ) {
      const flash = b.bindable.find((i) => board.getDef(i)?.use === 'flash');
      if (goal === 'victory' && flash && b.knife <= b.tuning.executeCost) b.flash(flash.uid);
      else if (b.knife > b.tuning.guardCost * 2 || goal === 'evacuated') b.defend();
    }
    if (goal === 'victory') {
      const ranged = b.living.find((e) => e.spec.ranged);
      const down = b.living.find((e) => e.down);
      if (down) b.execute(down);
      const gun =
        b.guns.find((g) => g.ammo && b.ammo[g.ammo]) ?? b.blades.find((g) => b.durability[g.uid]);
      if (gun && b.switchTo(gun.uid)) {
        const foe = ranged?.hp && ranged.distance <= gun.range ? ranged : b.living[0];
        if (foe) {
          const part = b.unknown(foe)
            ? 'shell'
            : !foe.spec.elite && foe.hp > gun.damage && b.known(foe).some((a) => a.part === 'legs')
              ? 'legs'
              : foe.spec.hidden
                ? 'weak'
                : foe.distance <= b.rules.parts.headRange
                  ? 'head'
                  : 'body';
          if (foe.distance <= gun.range && (gun.auto || gun.progress >= gun.cooldown))
            b.target(gun.uid, foe.uid, part);
        }
      }
    }
    if (b.time >= 60000) b.withdraw();
    b.advance(50);
  }
  return settleTrack(b, req);
}
