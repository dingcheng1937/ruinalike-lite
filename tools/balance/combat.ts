import type {
  ArenaEnemy,
  FpsArenaEngine,
} from '../../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import {
  cancelReload,
  createFpsAimState,
  stepFpsAim,
  WEAPON_RAISED,
} from '../../packages/modules/depth-combat/engine/fps-ballistics.ts';
import { FPS_JUICE_PRESETS } from '../../packages/modules/depth-combat/engine/fps-weapons.ts';
import { LOOK_SENSITIVITY } from '../../packages/combat-core/corridor-movement.ts';

export type Strategy = 'crossbow' | 'melee' | 'pistol_hybrid';
const VIEW = { width: 1280, height: 720, worldW: 1280, worldH: 720, baseScale: 1 };
const DT = 1 / 60;
const INPUT = { mouseX: 640, mouseY: 360, mouseDown: false, rmbActive: true, shiftDown: false };
const ms = (a: FpsArenaEngine) => Math.round(a.elapsedMs);

function face(a: FpsArenaEngine, foe: ArenaEnemy) {
  const p = a.corridor!;
  const angle = (Math.atan2((foe.lanePosition ?? 0) - p.x, foe.distance) * 180) / Math.PI;
  p.lookRelative(Math.max(-18, Math.min(18, angle - p.yaw)) / LOOK_SENSITIVITY, 0);
  return Math.abs(angle - p.yaw) < 1;
}

export interface Shot {
  ms: number;
  weapon: string;
  ammo: string;
  enemy: string;
  damage: number;
  healthLost: number;
  shieldLost: number;
}

interface AttackStart {
  ms: number;
  enemy: string;
  uid: string;
  move: string;
  windupMs?: number;
  distance: number;
  target: 'player' | 'box';
}

export interface ActionLog {
  reloaded: number[];
  canceled: number[];
  healed: number;
  switchReason?: string;
}

/**
 * Fixed inputs at 20 Hz, engine at 60 Hz. Like the arena mechanics tests we supply an
 * ideal body contact, conditional on facing and unobstructed corridor cover. No synthetic
 * damage, hit chance, refill or victory. This is not the browser's sprite / mouse test.
 */
export function playBattle(
  a: FpsArenaEngine,
  strategy: Strategy,
  room: number,
  seconds = 150,
  probe?: { log: ActionLog; stopAfterTwo?: boolean },
) {
  const log = probe?.log;
  const p = a.corridor;
  if (!p?.room) throw new Error('试算需要正式搜打撤走廊');
  const aim = createFpsAimState();
  const shots: Shot[] = [];
  const attacks: AttackStart[] = [];
  const seen = new Set<NonNullable<ArenaEnemy['tacticalAttack']>>();
  const reloads: { weapon: string; ms: number; seconds: number }[] = [];
  const guard = a.enemies.find((e) => e.spec.id === 'shield_guard');
  let breakMs: number | null = null,
    breakHits: number | null = null;
  let guardUntil = 0;
  const near = a.slots.findIndex((s) => s.key === 'simple_knife');
  function pickHybridRangedSlot(): number {
    const hasActiveShield = a.livingEnemies.some((e) => e.shieldHp > 0 && e.downMs <= 0);
    const hasAmmo = (idx: number) => {
      if (idx < 0) return false;
      const slot = a.slots[idx];
      const item = a.board.placed.find((i) => i.uid === slot.caseUid);
      if (item?.durability === 0) return false;
      const spec = a.activeSpecs[slot.key];
      if (!spec || spec.resType !== 'ammo' || !spec.caseAmmoId) return false;
      return a.board.placed.some((i) => i.id === spec.caseAmmoId && (i.count ?? 1) > 0);
    };
    const xbowIdx = a.slots.findIndex((s) => s.key === 'crossbow');
    const pistolIdx = a.slots.findIndex((s) => s.key === 'sls_pistol');
    const bowIdx = a.slots.findIndex((s) => s.key === 'bow');
    if (
      hasActiveShield &&
      hasAmmo(xbowIdx) &&
      a.activeSpecs.crossbow?.caseAmmoId === 'piercer'
    ) {
      return xbowIdx;
    }
    for (const idx of [pistolIdx, xbowIdx, bowIdx]) {
      if (hasAmmo(idx)) return idx;
    }
    return -1;
  }
  // Save the special bolts until the courtyard. Both classic policies see the same supplies.
  const long =
    strategy === 'melee'
      ? -1
      : strategy === 'pistol_hybrid'
        ? pickHybridRangedSlot()
        : a.slots.findIndex((s) => s.key === (room < 3 ? 'bow' : 'crossbow'));
  let ranged = long >= 0;
  if (near < 0) throw new Error('简易小刀未装入装备盘');
  a.selectSlot(ranged ? long : near);
  // The trial switches to melee when its opening ammo type runs out. Players
  // can choose to reload ordinary bolts instead, a different input policy.
  let openingAmmo = a.activeWeapon.caseAmmoId;

  function interruptReload() {
    if (aim.reloading) log?.canceled.push(ms(a));
    cancelReload(aim);
  }

  function closeIn(foe: ArenaEnemy) {
    if (ranged) {
      ranged = false;
      interruptReload();
      a.selectSlot(near);
    }
    face(a, foe);
    const { targets, box } = a.meleePreview();
    const dx = (foe.lanePosition ?? 0) - p!.x;
    // Walk straight or align a nearby target with the center. All motion goes through key().
    const side = !targets.length && !box && Math.abs(dx) > 0.45 && foe.distance < 3.5;
    p!.key('KeyW', !side && !targets.length);
    p!.key('KeyD', side && dx > 0);
    p!.key('KeyA', side && dx < 0);
    if (a.getExecutionTarget() || (a.canFinish && a.getProneFinishTarget())) {
      a.cancelMeleeCharge();
      a.triggerExecute();
    } else if (!a.recoveringMelee) {
      if (a.meleeCharge) {
        if (a.meleeCharge.power >= 0.9 && (targets.length || box)) a.releaseMeleeCharge();
      } else if (
        targets.length &&
        a.stamina >= a.attackCost.full &&
        a.knife >= a.meleeSpec.heavy.hitCost
      ) {
        a.beginMeleeCharge();
      } else if (targets.length || box) a.triggerQuickKnife();
    }
  }

  function decide() {
    const living = a.livingEnemies.sort((l, r) => l.distance - r.distance);
    const first = living[0];
    if (!first) return;
    if (a.grabbedByUid) {
      interruptReload();
      a.struggle();
      return;
    }
    if (a.interaction) return;
    if (guardUntil) {
      if (ms(a) < guardUntil) return;
      a.releaseGuard();
      guardUntil = 0;
    }
    if (a.hp <= 55 && a.healCount > 0) {
      const before = a.hp;
      a.useHeal();
      if (log) log.healed += a.hp - before;
      return;
    }
    if (
      !a.defenseLocked &&
      !a.guardRecoveryMs &&
      (living.some((e) => a.isEnemyInYellowWindow(e)) ||
        a.incomingAxes.some((axe) => a.isAxeInYellowWindow(axe)))
    ) {
      interruptReload();
      a.triggerGuard();
      guardUntil = ms(a) + 300;
      return;
    }
    if (strategy === 'pistol_hybrid' && ranged) {
      const preferred = pickHybridRangedSlot();
      if (preferred >= 0 && a.slots[preferred]?.key !== a.activeWeapon.id) {
        interruptReload();
        a.drawTime = 0;
        a.selectSlot(preferred);
        openingAmmo = a.activeWeapon.caseAmmoId;
      }
    }
    const ammo = a.activeAmmo;
    const depleted =
      !ammo ||
      (!ammo.mag && !ammo.reserve) ||
      (strategy !== 'pistol_hybrid' && a.activeWeapon.caseAmmoId !== openingAmmo);
    // Same input rule in both arms. Leave the remaining ammo in the real kit.
    if (probe?.stopAfterTwo && room === 3 && ranged && shots.length >= 2) {
      probe.log.switchReason = '中庭射两箭后主动切刀';
      closeIn(first);
      return;
    }
    if (
      !ranged ||
      first.distance <= 2.2 ||
      depleted ||
      a.activeItem?.durability === 0
    ) {
      if (log && ranged) {
        log.switchReason =
          depleted
            ? '当前弹种耗尽'
            : a.activeItem?.durability === 0
              ? '武器耐久耗尽'
              : '敌人贴近，切刀';
      }
      closeIn(first);
      return;
    }
    const w = a.activeWeapon;
    const target =
      strategy === 'pistol_hybrid'
        ? (() => {
            if (w.id === 'crossbow' && w.caseAmmoId === 'piercer') {
              const shielded = living.find((e) => e.shieldHp > 0 && p!.reachable(e));
              if (shielded) return shielded;
            }
            if (w.id === 'sls_pistol') {
              const backline = living.find(
                (e) =>
                  (e.spec.id === 'arcanist' || e.spec.id === 'thrower') &&
                  e.shieldHp <= 0 &&
                  p!.reachable(e),
              );
              if (backline) return backline;
              const unshielded = living.find((e) => (e.shieldHp <= 0 || e.downMs > 0) && p!.reachable(e));
              if (unshielded) return unshielded;
            }
            return guard?.hp && guard.shieldHp > 0 ? guard : first;
          })()
        : guard?.hp && guard.shieldHp > 0
          ? guard
          : first;
    if (!p!.reachable(target)) {
      p!.key('KeyW', true);
      return;
    }
    p!.key('KeyW', false);
    if (!face(a, target) || aim.reloading) return;
    if (!ammo.mag && a.canReload()) {
      reloads.push({ weapon: w.id, ms: ms(a), seconds: w.reloadTime });
      aim.reloading = true;
      aim.reloadTimer = aim.reloadDuration = w.reloadTime;
      return;
    }
    if (
      aim.adsProgress < WEAPON_RAISED ||
      aim.fireCooldown > 0 ||
      (w.drawSeconds && a.drawFraction < 1)
    )
      return;
    const before = { hp: target.hp, shield: target.shieldHp, fired: a.stats.shotsFired };
    const part =
      strategy === 'pistol_hybrid' &&
      w.id === 'sls_pistol' &&
      target.spec.id === 'brute' &&
      target.spec.parts.includes('head')
        ? 'head'
        : target.spec.parts.includes('body')
          ? 'body'
          : target.spec.parts[0];
    a.fireWeapon(w, [{ enemyUid: target.uid, part }], { focused: aim.focusProgress >= 0.85 });
    if (a.stats.shotsFired === before.fired) return;
    aim.fireCooldown = 60 / w.rpm;
    a.drawTime = 0;
    shots.push({
      ms: ms(a),
      weapon: w.id,
      ammo: w.caseAmmoId!,
      enemy: target.spec.id,
      damage: w.damage,
      healthLost: before.hp - target.hp,
      shieldLost: before.shield - target.shieldHp,
    });
  }

  for (let tick = 0; tick < seconds * 60 && !a.outcome && !p.cleared; tick++) {
    if (tick % 3 === 0) decide();
    if (ranged && !a.interaction && !a.grabbedByUid) {
      const w = a.activeWeapon;
      const step = stepFpsAim(aim, w, FPS_JUICE_PRESETS.raw, INPUT, DT, VIEW, { allowAds: true });
      if (step.reloadCompleted && a.completeReload() > 0) log?.reloaded.push(ms(a));
      if (
        w.drawSeconds &&
        aim.adsProgress >= WEAPON_RAISED &&
        !aim.fireCooldown &&
        a.activeAmmo?.mag
      )
        a.drawTime += DT;
    }
    if (guard && breakMs === null && guard.shieldHp <= 0 && (guard.spec.maxShield ?? 0) > 0) {
      breakMs = ms(a);
      breakHits = shots.filter((s) => s.enemy === guard.spec.id && s.shieldLost > 0).length;
    }
    if (!a.outcome && !p.cleared) a.step(DT);
    // An action lives across frames. Count the engine's commitment once, even if interrupted.
    for (const foe of a.enemies) {
      const attack = foe.tacticalAttack;
      if (!attack || seen.has(attack)) continue;
      seen.add(attack);
      attacks.push({
        ms: ms(a),
        enemy: foe.spec.id,
        uid: foe.uid,
        move: attack.name,
        windupMs: attack.windupMs,
        distance: foe.distance,
        target: foe.smashBay === undefined ? 'player' : 'box',
      });
    }
  }
  return {
    shots,
    reloads,
    attacks,
    breakMs,
    breakHits,
    durationMs: ms(a),
    timeout: !p.cleared && !a.outcome,
  };
}
