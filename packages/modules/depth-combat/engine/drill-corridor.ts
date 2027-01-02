import type { MeleeYard } from './melee-yard.ts';
import {
  BAY,
  CorridorMovement,
  type Crate,
} from '../../../combat-core/corridor-movement.ts';
import { approachPosition, type TacticalPlayer } from '../../../combat-core/tactical.ts';
import type { ArenaIncomingAxe, ArenaEnemy } from './fps-arena-types.ts';
import {
  LEAVE_MS, PURSUIT_LINGER_MS, PURSUIT_MS, RETREAT_MS, type CorridorRoomConfig,
} from '../../../combat-core/corridor-rooms.ts';

export interface MeleeFeatureFlags {
  /** Lock enemy rank centre briefly after melee hit or parry-kick to open a sidestep firing lane */
  staggerFiringLane?: boolean;
  /** Pixel-part knife stab aim & dual-blade eye distance/cover reticle when holding melee weapon */
  preciseKnifeAim?: boolean;
  /** Lower wrist pose & heavy-charge stamina warning when stamina falls below threshold */
  fatigueGripPose?: boolean;
  /** Directional strike sway, limb stagger decal & wood/wall obstacle fragments */
  directionalImpact?: boolean;
  /** V holsters weapon to fists instead of formal V quick-melee (only true in legacy duel/combo trials) */
  manualHolsterOnly?: boolean;
  /** Use experimental TRIAL_MELEE push/recovery table (only true in legacy duel/combo trials) */
  useTrialSpecs?: boolean;
  /** Ranged enemies lean out beside cover with shallow crouch instead of disappearing behind crates. */
  rangedCoverPeek?: boolean;
}

export const NO_MELEE_FLAGS: Readonly<MeleeFeatureFlags> = Object.freeze({});
export const FULL_MELEE_TRIAL_FLAGS: Readonly<MeleeFeatureFlags> = Object.freeze({
  staggerFiringLane: true,
  preciseKnifeAim: true,
  fatigueGripPose: true,
  directionalImpact: true,
  manualHolsterOnly: true,
  useTrialSpecs: true,
});
export const EXTRACTION_MELEE_FLAGS: Readonly<MeleeFeatureFlags> = Object.freeze({
  staggerFiringLane: true,
  preciseKnifeAim: true,
  fatigueGripPose: true,
  directionalImpact: true,
  manualHolsterOnly: true,
  useTrialSpecs: false,
  rangedCoverPeek: true,
});

/** The player and boxes use world metres. Arena distances stay relative to the player. */
export class DrillCorridor extends CorridorMovement {
  yard?: MeleeYard;
  bays: Crate[] = [];
  boxes: Crate[] = [];
  revision = 0;
  frontBlocked = false;
  frontFlash = 0;
  shelter?: Crate;
  private damage = new Map<number, number>();
  debris?: { box: Crate; age: number };
  integrity(bay: number) {
    return 100 - (this.damage.get(bay) ?? 0);
  }
  override solid(box: Crate) {
    return this.integrity(box.bay) > 0;
  }
  damageBox(bay: number, amount: number) {
    const box = this.boxAt(bay);
    if (!this.solid(box) || this.yard?.barrels.has(bay)) return false;
    this.damage.set(bay, Math.min(100, 100 - this.integrity(bay) + amount));
    this.revision++;
    this.debris = { box, age: 0 };
    if (!this.solid(box)) {
      this.boxes = this.boxes.filter((b) => b.bay !== bay);
      if (this.shelter?.bay === bay) this.shelter = undefined;
      return true;
    }
    return false;
  }

  // Segment against solid crate volumes. The nearest entry wins from either side.
  trace(x: number, z: number, tx: number, tz: number, y = 0.5, ty = y) {
    return this.firstCover(x, z, tx, tz, y, ty)?.box;
  }

  firstCover(x: number, z: number, tx: number, tz: number, y = .5, ty = y, ignore?: Crate, padding = 0) {
    let first = Infinity;
    let hit: Crate | undefined;
    for (const b of this.boxes) {
      if (b === ignore) continue;
      let lo = 0,
        hi = 1;
      for (const [origin, delta, min, max] of [
        [x, tx - x, b.x - b.half - padding, b.x + b.half + padding],
        [z, tz - z, b.z - b.half - padding, b.z + b.half + padding],
        [y, ty - y, 0, b.height],
      ]) {
        if (Math.abs(delta) < 1e-8) {
          if (origin < min || origin > max) {
            hi = -1;
            break;
          }
        } else {
          const a = (min - origin) / delta,
            c = (max - origin) / delta;
          lo = Math.max(lo, Math.min(a, c));
          hi = Math.min(hi, Math.max(a, c));
        }
      }
      if (lo <= hi && lo < first) {
        first = lo;
        hit = b;
      }
    }
    return hit && { box: hit, fraction: first };
  }

  withinFinishReach(e: ArenaEnemy) {
    return Math.hypot((e.lanePosition ?? 0) - this.x, e.distance) <= 1.9;
  }

  frontTarget(e: ArenaEnemy, others: ArenaEnemy[]) {
    const dx = (e.lanePosition ?? 0) - this.x;
    return (
      this.withinFinishReach(e) &&
      Math.abs(dx) <= 0.6 &&
      Math.abs((Math.atan2(dx, e.distance) * 180) / Math.PI - this.yaw) <= 28 &&
      this.reachable(e) &&
      !others.some(
        (o) =>
          o !== e &&
          o.distance < e.distance &&
          Math.abs((o.lanePosition ?? 0) - this.x - (dx * o.distance) / e.distance) < 0.34,
      )
    );
  }

  private pushObstacle(e: ArenaEnemy, distance: number) {
    const x = e.lanePosition ?? 0;
    return [...this.boxes]
      .reverse()
      .find(
        (b) =>
          Math.abs(b.x - x) < b.half + 0.26 &&
          b.z > this.z + e.distance &&
          b.z - b.half - 0.26 < this.z + distance,
      );
  }

  push(e: ArenaEnemy, distance: number) {
    if (e.grabMissMs || e.training?.kind === 'bag' || e.training?.kind === 'post') return;
    const box = this.pushObstacle(e, distance);
    e.distance = box ? Math.max(e.distance, box.z - box.half - 0.26 - this.z) : distance;
  }

  // Snapshot the existing longitudinal knockback path before moving the front row.
  // Two 26 cm body radii touch at this depth. The first solid box ends the sweep.
  kickPath(foe: ArenaEnemy, enemies: ArenaEnemy[]) {
    const end = foe.distance + 2.5;
    const box = this.pushObstacle(foe, end);
    const stop = box ? Math.max(foe.distance, box.z - this.z - box.half - .26) : end;
    const contacts: { other: ArenaEnemy; at: number; collision: boolean }[] = [];
    for (const other of enemies) {
      if (other === foe || other.grabMissMs) continue;
      const dx = (other.lanePosition ?? 0) - (foe.lanePosition ?? 0);
      const dz = other.distance - foe.distance;
      const entry = dz - Math.sqrt(Math.max(0, .52 ** 2 - dx ** 2));
      const collision = dz > 0 && Math.abs(dx) <= .52 && entry <= stop - foe.distance &&
        (!box || this.z + other.distance < box.z - box.half);
      const swept = this.inKickArc(other);
      if (!collision && !swept) continue;
      const at = swept ? 0 : Math.max(0, entry) / Math.max(.001, stop - foe.distance);
      contacts.push({ other, at, collision });
    }
    return { box, stop, contacts: contacts.sort((a, b) => a.at - b.at) };
  }
  moved = false;

  override key(code: string, down: boolean) {
    // Record held keys even when a new dash is denied. Never replay a held chord.
    return super.key(code, down, this.allowDodge());
  }

  readonly meleeTrial: boolean;
  readonly meleeFeatures: Readonly<MeleeFeatureFlags>;

  constructor(
    seed: number,
    room?: CorridorRoomConfig,
    allowDodge = () => true,
    meleeTrial: boolean | Readonly<MeleeFeatureFlags> = false,
    practiceTrial = false,
  ) {
    super(seed, room);
    this.meleeFeatures =
      typeof meleeTrial === 'boolean'
        ? meleeTrial
          ? FULL_MELEE_TRIAL_FLAGS
          : NO_MELEE_FLAGS
        : meleeTrial;
    this.meleeTrial =
      typeof meleeTrial === 'boolean'
        ? meleeTrial
        : practiceTrial &&
          !!(this.meleeFeatures.staggerFiringLane || this.meleeFeatures.manualHolsterOnly);
    this.allowDodge = allowDodge;
    this.refresh();
  }
  private readonly allowDodge: () => boolean;

  override boxAt(bay: number) {
    const box = super.boxAt(bay);
    if (this.room) return box;
    // Keep the firing line and the right hand barrel clear in the opening formation.
    if (bay === 0) return { ...box, x: -1.62, z: 2.9 };
    if (bay === 1) return { ...box, x: -1.64, half: 0.5, z: 9.2 };
    return box;
  }

  private refresh() {
    const bay = Math.floor(this.z / BAY);
    this.bays = this.room ? [...this.room.covers].sort((a, b) => b.z - a.z) : Array.from({ length: 9 }, (_, i) => this.boxAt(bay + 6 - i));
    this.boxes = this.bays.filter((b) => this.solid(b));
  }

  advance(player: TacticalPlayer, dt: number, nearest = Infinity, clearance = 1.55, speedScale = 1) {
    const { x, z } = this;
    this.forwardLimit = z + Math.max(0, nearest - clearance);
    // Holding forward against a fixed practice target should not strafe around it.
    this.allowSlide = !player.crouching && !this.yard?.fixedBarrel;
    const forward = (this.dodging || this.direction) === 'KeyW';
    this.step(dt, speedScale);
    const stopped = forward && this.blocked && this.z >= this.forwardLimit - 1e-6;
    this.frontFlash = stopped && !this.frontBlocked ? 1 : Math.max(0, this.frontFlash - dt * 3);
    this.frontBlocked = stopped;
    if (this.debris && (this.debris.age += dt) > 0.38) this.debris = undefined;
    if (Math.floor(z / BAY) !== Math.floor(this.z / BAY)) this.refresh();
    this.moved = x !== this.x || z !== this.z;
    player.position = this.x;
    player.direction = Math.sign(this.x - x);
    player.dashRemaining = this.dashRemaining;
    player.cooldown = this.cooldown;
    this.shelter = player.crouching
      ? this.boxes.find(
          (b) => Math.abs(b.x - this.x) <= b.half && b.z > this.z && b.z - b.half - this.z <= 0.85,
        )
      : undefined;
    const eye = this.shelter
      ? player.aiming
        ? this.shelter.height + 0.22
        : this.shelter.height - 0.14
      : player.crouching
        ? 1.09
        : 1.56;
    player.crouchProgress = approachPosition(player.crouchProgress, (1.56 - eye) / 0.47, dt * 8);
    return this.z - z;
  }

  exitProgressMs = 0;
  leaveMs = 0;
  alertMs = 0;
  pursuitMs = 0;
  private leavingVia: 'front' | 'rear' | null = null;

  get pursuing() {
    return this.pursuitMs > 0;
  }

  clearRoom() {
    if (this.cleared) return;
    this.cleared = true;
    this.revision++;
    this.alertMs = this.pursuitMs = this.exitProgressMs = 0;
    this.frontBlocked = this.rearBlocked = false;
  }

  // Alert is driven by actual backwards travel, including a dash. A blocked key adds nothing.
  updatePursuit(dz: number, ms: number) {
    if (!this.room || this.cleared) return;
    if (this.exitSide === 'rear' || dz < 0) {
      this.alertMs = this.exitSide === 'rear' ? PURSUIT_MS : Math.min(PURSUIT_MS, this.alertMs + ms);
      if (this.alertMs >= PURSUIT_MS - 1e-6) this.pursuitMs = PURSUIT_LINGER_MS;
    } else if (this.pursuing) {
      this.pursuitMs = Math.max(0, this.pursuitMs - ms);
      if (this.pursuitMs < 1e-6) this.alertMs = this.pursuitMs = 0;
    } else {
      this.alertMs = Math.max(0, this.alertMs - ms * .5);
    }
  }

  // Split a crossing frame so only time beyond the line earns progress.
  updateExit(from: number, ms: number) {
    if (!this.room) return;
    const side = this.exitSide;
    const line = side === 'front' ? this.room.forwardWall : this.room.backwardLimit;
    const crossed = side === 'front' ? from <= line : side === 'rear' ? from >= line : from < line;
    const after = crossed && from !== this.z ? ms * Math.abs((this.z - line) / (this.z - from)) : ms;
    if (this.cleared) {
      if (!side || side !== this.leavingVia || crossed) this.leaveMs = 0;
      this.leavingVia = side;
      if (side) this.leaveMs = Math.min(LEAVE_MS, this.leaveMs + after);
      if (this.leaveMs >= LEAVE_MS - 1e-6) return 'victory';
    } else if (this.room.canEvacuate) {
      const before = ms - after;
      const reachedLine = this.exitProgressMs + before >= RETREAT_MS - 1e-6;
      const progress = side
        ? Math.max(0, this.exitProgressMs - before * .5) + after
        : reachedLine ? RETREAT_MS : Math.max(0, this.exitProgressMs + before - after * .5);
      this.exitProgressMs = Math.min(RETREAT_MS, progress);
      if (this.exitProgressMs >= RETREAT_MS - 1e-6) return 'evacuated';
    }
  }

  // A successful strike buys a sidestep. Keep the formation centred on the
  // old lane without pausing attacks, ranged movement, or collision resolution.
  private rankCentre = 0;
  private regroupMs = 0;
  private followThroughMs = 0;

  openFiringLane(kind: 'light' | 'thrust' | 'kick', recoveryMs = 0) {
    if (!this.meleeFeatures.staggerFiringLane) return;
    if (kind !== 'kick' && this.followThroughMs > 0) return;
    this.rankCentre = this.x;
    this.regroupMs = kind === 'kick' ? 2250 : recoveryMs + (kind === 'thrust' ? 1100 : 820);
    // Even continuous light hits leave a beat for enemies to catch up.
    this.followThroughMs = this.regroupMs + 900;
  }

  private sinceContactMs = Infinity;
  private beat = 0;
  private counterDelayMs = 0;
  private front = new Set<ArenaEnemy>();
  private rows = new Map<ArenaEnemy, number>();
  private rowDepth = new Map<ArenaEnemy, number>();

  canStartAfterContact(gapMs: number) {
    return this.sinceContactMs >= gapMs;
  }

  // The next attack may wind up during recovery. Space the contacts, not the animations.
  canStartMelee(windup: number, defenseInterval: number) {
    const count = [...this.front].filter(e => e.hp > 0 && !e.downMs && !e.proneMs &&
      !e.getupMs && !e.stunMs && !e.grabMissMs && e.distance <= 1.95 && this.reachable(e)).length;
    const interval = this.pursuing ? 850 : count >= 3 ? 1020 + 320 * this.beat
      : count === 2 ? 1420 + 320 * this.beat : 2050 + 680 * this.beat;
    return !this.counterDelayMs && this.sinceContactMs + windup - 10 >= Math.max(interval, defenseInterval);
  }

  contact(parried: boolean) {
    this.sinceContactMs = 0;
    // Vary the cadence without consuming the weapon/critical-hit random stream.
    this.beat = (this.beat + .61803399) % 1;
    if (parried) this.counterDelayMs = 600;
  }

  inKickArc(e: ArenaEnemy) {
    const dx = (e.lanePosition ?? 0) - this.x;
    const angle = Math.atan2(dx, e.distance) * 180 / Math.PI - this.yaw;
    return Math.hypot(dx, e.distance) <= 2 && Math.abs(angle) <= 35 && this.reachable(e);
  }

  // Keep the same lateral order while the player strafes. Only three bodies fit abreast.
  private formRanks(living: ArenaEnemy[]) {
    const melee = living.filter(e => !e.spec.ranged && !e.proneMs && !e.getupMs && !e.stunMs &&
      e.distance > 0).sort((a, b) => a.distance - b.distance);
    this.front = new Set(melee.slice(0, 3));
    this.rows.clear();
    this.rowDepth.clear();
    for (let start = 0; start < melee.length; start += 3) {
      const rankIdx = Math.floor(start / 3);
      const row = melee.slice(start, start + 3).sort((a, b) => (a.lanePosition ?? 0) - (b.lanePosition ?? 0));
      const half = (row.length - 1) * .33;
      const limit = this.limit;
      const anchor = this.regroupMs > 0 ? this.rankCentre : this.x;
      const center = Math.max(-limit + half, Math.min(limit - half, anchor));
      row.forEach((e, i) => {
        this.rows.set(e, center - half + .66 * i);
        this.rowDepth.set(e, rankIdx);
      });
    }
  }

  // Keep initiative separate from the move list. Practice drills can pin one attack.
  coordinate(living: ArenaEnemy[], dt: number, previous?: ArenaEnemy, approachScale = 1) {
    this.sinceContactMs += dt * 1000;
    this.counterDelayMs = Math.max(0, this.counterDelayMs - dt * 1000);
    this.regroupMs = Math.max(0, this.regroupMs - dt * 1000);
    this.followThroughMs = Math.max(0, this.followThroughMs - dt * 1000);
    this.formRanks(living);
    const ready = living.filter(
      (e) => (e.spec.ranged || this.front.has(e)) && !(e.downMs || e.stunMs || e.frozenTimer || e.proneMs || e.getupMs || e.grabMissMs || e.recoveryMs || e.restMs > 0),
    );
    const locked = living.find((e) => e.chargeMs > 0);
    // A distant thrower must not reserve the only attack while a runner is in contact.
    const chaser = this.pursuing ? ready.find(e => !e.spec.ranged && !e.winceMs) : undefined;
    let lead: ArenaEnemy | undefined =
      locked ?? chaser ??
      (previous && ready.includes(previous)
        ? previous
        : ready.sort((a, b) => (a.turns ?? 0) - (b.turns ?? 0) || a.distance - b.distance)[0]);
    const reserved = new Set<number>();
    let slot = 0;
    for (const e of living) {
      e.waiting = lead !== e || this.counterDelayMs > 0;
      if (e.chargeMs > 0) {
        if (e.coverBay !== undefined) reserved.add(e.coverBay);
        continue;
      }
      e.smashBay = undefined;
      if (e.downMs || e.proneMs || e.getupMs || e.stunMs || e.frozenTimer || e.grabMissMs) {
        e.duck = 0;
        e.coverBay = undefined;
        continue;
      }
      const x = e.lanePosition ?? 0;
      const z = this.z + e.distance;
      const ranged = !!e.spec.ranged;
      const blocker = this.trace(x, z, this.x, this.z);
      const smash =
        !ranged &&
        !e.waiting &&
        blocker &&
        blocker.z < z &&
        blocker.z + blocker.half > this.z &&
        Math.abs(this.x - blocker.x) <= blocker.half + 0.28;
      if (smash) e.smashBay = blocker.bay;
      const canHide = this.pursuing ? false : ranged
        ? e.hasThrown || living.length > 1 || blocker
        : !this.front.has(e) && e.waiting && living.length > 1;
      const cover = canHide
        ? this.boxes.find(
            (b) =>
              !reserved.has(b.bay) &&
              b.z > this.z + 1.4 &&
              b.z + b.half + 0.32 - this.z <= (ranged ? e.spec.range : 6) &&
              z >= b.z + b.half + 0.25 &&
              z - b.z < 6 &&
              b !== this.shelter,
          )
        : undefined;
      if (cover) reserved.add(cover.bay);
      e.coverBay = cover?.bay;
      const usePeek = ranged && !!this.meleeFeatures.rangedCoverPeek;
      const peekSide = cover ? (cover.x >= 0 ? -1 : 1) : 0;
      const clampX = (vx: number) => Math.max(-this.limit, Math.min(this.limit, vx));
      const coverPeekX = cover ? clampX(cover.x + peekSide * (cover.half + 0.42)) : 0;
      const coverRestX = cover ? clampX(cover.x + peekSide * (cover.half + 0.16)) : 0;
      const atCover =
        cover &&
        (usePeek
          ? Math.abs(x - coverPeekX) < 0.45 || Math.abs(x - coverRestX) < 0.45
          : Math.abs(x - cover.x) < 0.25) &&
        z - cover.z - cover.half < 0.55;
      const hide = atCover && (e.waiting || e.restMs > 0 || e.recoveryMs);
      // Ranged enemies with rangedCoverPeek only crouch shallowly and lean out beside cover.
      const duckTarget = hide ? (usePeek ? 0.22 : 1) : 0;
      e.duck = approachPosition(e.duck ?? 0, duckTarget, dt * 5);
      if (e.recoveryMs || (!lead && !e.turns && e.restMs > 0)) continue;
      const lane = ++slot % 2 ? -1 : 1;
      const flank =
        Math.abs(this.x) > 1 ? -Math.sign(this.x) * (slot % 2 ? 1.55 : 0.52) : lane * 1.18;
      const target = cover
        ? usePeek
          ? hide
            ? coverRestX
            : coverPeekX
          : cover.x
        : smash
          ? blocker.x
          : this.rows.get(e) ?? (e.waiting && living.length > 1
            ? flank
            : ranged
              ? -this.x * 0.4
              : this.x);
      const path = cover || smash ? target : this.steer(e, target);
      const limit = this.limit;
      const next = approachPosition(x, path, dt * (ranged ? 1.9 : 1.72) * approachScale);
      const overlap = living.find(
        (o) =>
          o !== e &&
          o.distance <= e.distance &&
          Math.abs(o.distance - e.distance) < 0.65 &&
          Math.abs((o.lanePosition ?? 0) - next) < 0.58,
      );
      e.lanePosition = overlap
        ? approachPosition(x, (overlap.lanePosition ?? 0) > x ? -limit : limit, dt * 1.8 * approachScale)
        : next;
      const previousDistance = e.distance;
      if (cover) {
        e.distance = approachPosition(
          e.distance,
          cover.z + cover.half + 0.31 - this.z,
          dt * Math.max(1.38, e.spec.speed) * approachScale,
        );
      } else if (ranged && e.distance < 2 && !e.retreated && !e.waiting) {
        this.push(e, e.distance + 0.65);
        e.retreated = true;
      } else if (e.waiting && !ranged && e.restMs <= 0) {
        const sidestepped = this.regroupMs > 0 && Math.abs(this.x - this.rankCentre) >= 0.35;
        const baseRank = this.front.has(e) && !sidestepped ? 1.65 : 2.95;
        const extraRows = this.meleeFeatures.staggerFiringLane
          ? Math.max(0, (this.rowDepth.get(e) ?? 0) - (sidestepped ? 0 : 1))
          : 0;
        const rank = baseRank + extraRows * 1.15;
        if (e.distance > rank || !this.front.has(e)) {
          const limping = e.limbHits && e.limbHits.legs === e.spec.limbBreakHits;
          const pace = this.pursuing && !limping && !e.slowMs && !e.frozenTimer ? 3.6 : e.spec.speed;
          e.distance = approachPosition(e.distance, rank, dt * pace * approachScale);
        }
      }
      if (approachScale !== 1 && (cover || e.waiting) && !e.restMs && !e.recoveryMs) {
        // Queued and cover-bound actors also walk. Keep the stride tied to travel.
        const step = Math.hypot(previousDistance - e.distance, x - e.lanePosition);
        if (step > 0) {
          e.walkPhase = ((e.walkPhase ?? 0) + step * 6.4) % (Math.PI * 2);
          e.walkWeight = Math.min(1, (e.walkWeight ?? 0) + dt * 10);
        }
      }
      const occluded = living.some(
        (o) =>
          o !== e &&
          o.distance < e.distance &&
          !o.proneMs &&
          Math.abs((o.lanePosition ?? 0) - (this.x + ((next - this.x) * o.distance) / e.distance)) <
            0.36,
      );
      const available = !occluded && (usePeek ? (e.duck ?? 0) < 0.3 : !e.duck) && (!cover || atCover);
      e.visibleMs = available ? (e.visibleMs ?? 0) + dt * 1000 : 0;
      if (e.waiting) continue;
      const stuck = !available || (!ranged && !smash && (blocker || Math.abs(next - this.x) > 0.7));
      e.blockedMs = stuck ? (e.blockedMs ?? 0) + dt * 1000 : 0;
      if (e.blockedMs > 1300 && ready.length > 1) {
        // Yield the turn as well as the slot. Two blocked actors must not
        // permanently starve a third actor who already attacked once.
        e.turns = (e.turns ?? 0) + 1;
        e.restMs = 500;
        e.blockedMs = 0;
        e.waiting = true;
        lead = undefined;
      }
    }
    return lead;
  }

  // Move towards a clear edge before crossing a crate's depth, including after knockback.
  steer(e: ArenaEnemy, target: number) {
    const z = this.z + e.distance;
    const limit = this.limit;
    const clamp = (x: number) => Math.max(-limit, Math.min(limit, x));
    const box = this.room
      ? this.boxes.filter(b => z >= b.z - b.half - .28 && z <= b.z + b.half + 1.78)
          .sort((a, b) => Math.abs(a.x - (e.lanePosition ?? 0)) - Math.abs(b.x - (e.lanePosition ?? 0)))[0]
      : this.boxAt(Math.floor(z / BAY));
    if (!box || !this.solid(box)) return clamp(target);
    const extent = box.half + 0.28;
    if (z < box.z - extent || z > box.z + extent + 1.5) return clamp(target);
    const left = box.x - extent,
      right = box.x + extent;
    const x = e.lanePosition ?? 0;
    if (x <= left && left >= -limit) return clamp(Math.min(left, target));
    if (x >= right && right <= limit) return clamp(Math.max(right, target));
    return left < -limit || (right <= limit && x >= box.x) ? right : left;
  }

  resolveEnemy(e: ArenaEnemy, previousZ: number) {
    const z = this.z + e.distance;
    const x = (e.lanePosition = Math.max(-this.limit, Math.min(this.limit, e.lanePosition ?? 0)));
    const box = this.room
      ? this.boxes.find(b => Math.max(Math.abs(x - b.x), Math.abs(z - b.z)) < b.half + .26)
      : this.boxAt(Math.floor(z / BAY));
    if (!box || !this.solid(box)) return;
    const extent = box.half + 0.26;
    if (Math.abs(x - box.x) >= extent || Math.abs(z - box.z) >= extent) return;
    if (Math.abs(previousZ - box.z) >= extent) {
      e.distance = box.z + Math.sign(previousZ - box.z) * extent - this.z;
    } else {
      e.lanePosition = this.steer(e, x);
    }
    e.visualDistance = e.distance;
  }

  /** Melee cannot reach across a solid box or strike a target behind the camera. */
  reachable(e: ArenaEnemy) {
    return e.distance > 0 && !this.trace(this.x, this.z, e.lanePosition ?? 0, this.z + e.distance);
  }
}

export function axePoint(f: NonNullable<ArenaIncomingAxe['flight']>, t: number) {
  return {
    x: f.x + (f.tx - f.x) * t,
    z: f.z + (f.tz - f.z) * t,
    y: f.y + (f.ty - f.y) * t + 0.14 * 4 * t * (1 - t),
  };
}
