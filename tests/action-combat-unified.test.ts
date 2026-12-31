import test from 'node:test';
import assert from 'node:assert/strict';
import { CORRIDOR_ROOMS } from '../packages/combat-core/corridor-rooms.ts';
import { createFpsRunCatalog } from '../packages/modules/depth-combat/engine/fps-run-catalog.ts';
import { startArena } from '../packages/modules/depth-combat/engine/corridor-adapter.ts';
import {
  EXTRACTION_MELEE_FLAGS,
} from '../packages/modules/depth-combat/engine/drill-corridor.ts';
import {
  ACTION_MELEE_LOADOUT,
  ACTION_MELEE_SINGLE_WAVE,
  ACTION_MIXED_LOADOUT,
  ACTION_MIXED_TRIO_WAVE,
  ACTION_RANGED_LOADOUT,
  ACTION_RANGED_SINGLE_WAVE,
} from '../packages/modules/depth-combat/engine/demo-presets.ts';
import { AttacheCaseBoard } from '../packages/shared/case/engine/case-board.ts';
import {
  applyRecoilImpulse,
  computeEffectiveSpread,
  createFpsAimState,
  spectrumShotPoints,
} from '../packages/modules/depth-combat/engine/fps-ballistics.ts';
import {
  FPS_JUICE_PRESETS,
  SPECTRUM_RUN_WEAPONS,
} from '../packages/modules/depth-combat/engine/fps-weapons.ts';
import { MeleeFeedback } from '../packages/modules/depth-combat/components/fps/melee-feedback.ts';
import { meleeGripPose } from '../packages/modules/depth-combat/components/fps/close-combat.ts';
import type { ArenaActionModel, ArenaWaveDef, FpsArenaEngine } from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';

function buildScenario(
  scenario: 'melee' | 'ranged' | 'mixed',
  actionModel: ArenaActionModel = 'unified',
  seed = 17,
): FpsArenaEngine {
  const catalog = createFpsRunCatalog();
  const board = new AttacheCaseBoard(catalog);
  board.placed = [];
  board.tray = [];
  board.rebuildOccupancy();
  const loadout =
    scenario === 'melee'
      ? ACTION_MELEE_LOADOUT
      : scenario === 'ranged'
        ? ACTION_RANGED_LOADOUT
        : ACTION_MIXED_LOADOUT;
  const wave: ArenaWaveDef =
    scenario === 'melee'
      ? ACTION_MELEE_SINGLE_WAVE
      : scenario === 'ranged'
        ? ACTION_RANGED_SINGLE_WAVE
        : ACTION_MIXED_TRIO_WAVE;
  const room =
    scenario === 'melee'
      ? CORRIDOR_ROOMS.wide_hall
      : scenario === 'ranged'
        ? CORRIDOR_ROOMS.narrow_corridor
        : CORRIDOR_ROOMS.junction;

  for (const [id, x, y, count = 1] of loadout) {
    const added = board.addItemToTray(id, count);
    const inst = added[0] ?? board.tray.find((t) => t.id === id);
    if (inst) board.placeFromTray(inst.uid, x, y, 0);
  }
  board.rebuildOccupancy();

  return startArena({
    grid: catalog,
    board,
    wave,
    room: { ...room, canEvacuate: false },
    seed,
    corridorSeed: seed,
    practice: true,
    meleeFeatures: EXTRACTION_MELEE_FLAGS,
    actionModel,
    recordTimeline: true,
    hp: 100,
    maxHp: 100,
    knife: 100,
  });
}

function advanceAtFps(
  engine: FpsArenaEngine,
  durationMs: number,
  framePatternMs: readonly number[],
): void {
  let remaining = durationMs;
  let idx = 0;
  while (remaining > 1e-6) {
    const chunk = Math.min(remaining, framePatternMs[idx % framePatternMs.length]);
    idx++;
    engine.advanceFrame(chunk);
    remaining -= chunk;
  }
}

test('Fix Your Timestep: unified melee, ranged, and mixed scenarios match identically across 30/60/120/144 FPS and jitter', () => {
  const schedules: Record<string, readonly number[]> = {
    fps30: [1000 / 30],
    fps60: [1000 / 60],
    fps120: [1000 / 120],
    fps144: [1000 / 144],
    jitter: [7, 33, 11, 41, 9, 19, 27, 13],
  };

  for (const scenario of ['melee', 'ranged', 'mixed'] as const) {
    const baselines: Record<string, string> = {};
    for (const [label, pattern] of Object.entries(schedules)) {
      const c = buildScenario(scenario, 'unified', 42);
      // Put front enemy into realistic range on melee/mixed scenarios
      if (scenario !== 'ranged') {
        c.enemies[0].distance = 1.4;
        c.enemies[0].visualDistance = 1.4;
        c.enemies[0].lanePosition = 0;
      }

      if (scenario === 'melee') {
        c.requestMeleeAttack('light');
        advanceAtFps(c, 220, pattern);
        // Queue buffered second light strike inside recovery window
        c.requestMeleeAttack('light');
        advanceAtFps(c, 380, pattern);
        // Raise guard and hold 240 ms
        c.requestGuard();
        advanceAtFps(c, 240, pattern);
        c.releaseGuard();
        advanceAtFps(c, 160, pattern);
      } else if (scenario === 'ranged') {
        // Fire two shots, reload, then interrupt reload with V quick-knife
        const target = c.enemies[0];
        c.commitUnifiedRangedFire(c.activeWeapon, [{ enemyUid: target.uid, part: 'body' }], { focused: true });
        advanceAtFps(c, 250, pattern);
        c.commitUnifiedRangedFire(c.activeWeapon, [{ enemyUid: target.uid, part: 'head' }], { focused: true });
        advanceAtFps(c, 250, pattern);
        c.requestReload();
        advanceAtFps(c, 300, pattern);
        c.requestMeleeAttack('quick_knife');
        advanceAtFps(c, 400, pattern);
      } else {
        // Mixed trio: pistol shot -> formal V quick-knife on close enemy -> switch to hand_axe -> swing
        const ranged = c.enemies[2];
        c.commitUnifiedRangedFire(c.activeWeapon, [{ enemyUid: ranged.uid, part: 'body' }], { focused: true });
        advanceAtFps(c, 180, pattern);
        c.requestMeleeAttack('quick_knife');
        advanceAtFps(c, 360, pattern);
        const axeIdx = c.slots.findIndex((s) => s.weaponId === 'hand_axe');
        c.requestSlotSwitch(axeIdx);
        advanceAtFps(c, 260, pattern);
        c.requestMeleeAttack('light');
        advanceAtFps(c, 400, pattern);
      }

      const summary = c.timelineSummary();
      assert.equal(summary.maxSettlementPerAction, 1, `${scenario} (${label}) must never double-settle`);
      assert.deepEqual(summary.duplicateActionIds, []);
      baselines[label] = JSON.stringify({
        tick: c.clock.tickIndex,
        simMs: c.clock.simTimeMs,
        hp: c.hp,
        stamina: Number(c.stamina.toFixed(4)),
        knife: c.knife,
        activeSlot: c.activeSlotIndex,
        ammo: c.activeAmmo ? { ...c.activeAmmo } : null,
        stats: {
          shotsFired: c.stats.shotsFired,
          shotsHit: c.stats.shotsHit,
          damageDealt: c.stats.damageDealt,
          damageTaken: c.stats.damageTaken,
          interrupts: c.stats.interrupts,
        },
        enemies: c.enemies.map((e) => ({
          uid: e.uid,
          hp: e.hp,
          aiState: e.aiState,
          distance: Number(e.distance.toFixed(4)),
          chargeMs: e.chargeMs,
        })),
        strikes: c.timeline.entries
          .filter((e) => e.channel === 'strike' && e.settled)
          .map((e) => ({ tick: e.tick, actor: e.actor, actionId: e.actionId, phase: e.phase })),
      });
    }

    const ref = baselines.fps60;
    for (const [label, snap] of Object.entries(baselines)) {
      assert.equal(snap, ref, `scenario=${scenario} diverged at ${label}`);
    }
  }
});

test('Wolf3D & Daggerfall Unity: melee windup delays contact until the strike tick and settles strictly once', () => {
  const c = buildScenario('melee', 'unified', 17);
  const foe = c.enemies[0];
  foe.distance = 1.3;
  foe.visualDistance = 1.3;
  foe.lanePosition = 0;
  const startHp = foe.hp;
  const startKnife = c.knife;

  const req = c.requestMeleeAttack('light');
  assert.equal(req.started, true);
  assert.equal(c.actionSnapshot().phase, 'windup');
  // Stamina paid once at commitment; damage and blade durability NOT settled at t=0.
  assert.equal(c.stamina, 86);
  assert.equal(foe.hp, startHp);
  assert.equal(c.knife, startKnife);

  // Advance 50 ms (still inside 60 ms knife windup) -> still no damage.
  c.advanceFrame(50);
  assert.equal(c.actionSnapshot().phase, 'windup');
  assert.equal(foe.hp, startHp);
  assert.equal(c.knife, startKnife);

  // Advance 10 ms to cross 60 ms contact frame -> settles strictly once.
  const hitRes = c.advanceFrame(10);
  assert.ok(hitRes.events.some((e) => e.kind === 'hit' && e.enemyUid === foe.uid));
  assert.ok(foe.hp < startHp, 'damage must settle on contact frame');
  assert.equal(c.knife, startKnife - 2, 'durability must debit once on contact');
  assert.equal(c.actionSnapshot().phase, 'recovery_locked');
  assert.equal(c.defenseLocked, true);

  // Advancing a huge 200 ms frame must never re-settle the same swing.
  const hpAfterStrike = foe.hp;
  const knifeAfterStrike = c.knife;
  c.advanceFrame(200);
  assert.equal(foe.hp, hpAfterStrike);
  assert.equal(c.knife, knifeAfterStrike);
  assert.equal(c.timelineSummary().maxSettlementPerAction, 1);

  // Verify 3-beat visual pose reads windup vs contact cleanly
  const windupPose = meleeGripPose('knife', 640, {
    guarding: false,
    charge: 0,
    remaining: 0,
    heavy: false,
    returnProgress: 0,
    reduced: false,
    actionPhase: 'windup',
    phaseProgress: 0.9,
  });
  const idlePose = meleeGripPose('knife', 640, {
    guarding: false,
    charge: 0,
    remaining: 0,
    heavy: false,
    returnProgress: 1,
    reduced: false,
    actionPhase: 'idle',
    phaseProgress: 0,
  });
  assert.ok(windupPose.x > idlePose.x, 'knife windup should pull back distinctly from idle');
});

test('Logic-visual isolation: reduced motion and visual juice never alter input buffer or logical spread', () => {
  // 1. Input buffer works identically whether visual hitstop (MeleeFeedback) runs or is skipped by reducedMotion
  const runBufferedTest = (reducedMotion: boolean) => {
    const c = buildScenario('melee', 'unified', 19);
    const feedback = new MeleeFeedback();
    const foe = c.enemies[0];
    foe.distance = 1.3;
    foe.visualDistance = 1.3;
    foe.lanePosition = 0;

    c.requestMeleeAttack('light');
    const r1 = c.advanceFrame(60);
    feedback.contact(r1.events, reducedMotion, c.enemies);
    // In reducedMotion, feedback.weaponMs === 0; in normal mode, feedback.weaponMs > 0.
    assert.equal(feedback.weaponMs > 0, !reducedMotion);

    // Queue follow-up light attack at t=200ms (inside recovery_open, 100ms before idle)
    c.advanceFrame(140);
    const queued = c.requestMeleeAttack('light');
    assert.equal(queued.buffered, true, 'engine buffer must accept input regardless of reducedMotion');
    assert.equal(c.actionSnapshot().buffered, 'melee_light');

    c.advanceFrame(200);
    return {
      hp: foe.hp,
      knife: c.knife,
      stamina: Math.round(c.stamina),
      strikes: c.timeline.entries
        .filter((e) => e.channel === 'strike' && e.settled)
        .map((e) => e.timeMs),
      bufferConsumed: c.timelineSummary().bufferConsumedCount,
    };
  };

  const normal = runBufferedTest(false);
  const reduced = runBufferedTest(true);
  assert.deepEqual(normal, reduced);
  assert.equal(normal.strikes.length, 2, 'buffered second swing must settle deterministically');
  assert.equal(normal.bufferConsumed, 1);

  // 2. Logical spread and recoil ignore visual juice presets when logicOnly=true
  const w = SPECTRUM_RUN_WEAPONS.m870_shotgun;
  const aimRaw = createFpsAimState();
  const aimArc = createFpsAimState();
  aimRaw.adsProgress = aimArc.adsProgress = 1;
  aimRaw.focusProgress = aimArc.focusProgress = 0.8;
  applyRecoilImpulse(aimRaw, w, FPS_JUICE_PRESETS.raw, () => 0.5, true);
  applyRecoilImpulse(aimArc, w, FPS_JUICE_PRESETS.arcade, () => 0.5, true);
  assert.equal(aimRaw.recoilPitch, aimArc.recoilPitch);
  assert.equal(
    computeEffectiveSpread(w, aimRaw, FPS_JUICE_PRESETS.raw, true),
    computeEffectiveSpread(w, aimArc, FPS_JUICE_PRESETS.arcade, true),
  );
  const ptsRaw = spectrumShotPoints({ x: 640, y: 360 }, w, aimRaw, FPS_JUICE_PRESETS.raw, () => 0.25, true);
  const ptsArc = spectrumShotPoints({ x: 640, y: 360 }, w, aimArc, FPS_JUICE_PRESETS.arcade, () => 0.25, true);
  assert.deepEqual(ptsRaw, ptsArc);
});

test('DOOM & Barony guard, reload interrupt, slot switch, and formal V quick-knife constraints', () => {
  const c = buildScenario('mixed', 'unified', 23);
  const front = c.enemies[0];
  front.distance = 1.35;
  front.visualDistance = 1.35;
  front.lanePosition = 0;

  // Start on pistol (slot 0), fire 2 rounds so reload is legal
  assert.equal(c.activeWeapon.id, 'sls_pistol');
  const magBefore = c.activeAmmo!.mag;
  const totalBefore = c.countGridAmmo('pistol_round');
  c.commitUnifiedRangedFire(c.activeWeapon, [{ enemyUid: front.uid, part: 'body' }], { focused: true });
  const cooldownMs = c.actionSnapshot().fireCooldownMs;
  assert.ok(cooldownMs > 180, 'pistol fire cooldown must exceed 180ms');
  c.advanceFrame(180);
  // Premature trigger during fire interval must be blocked (never fires early)
  const early = c.commitUnifiedRangedFire(c.activeWeapon, [{ enemyUid: front.uid, part: 'body' }], { focused: true });
  assert.equal(early.fired, false, 'shot during fireCooldown must be rejected');
  c.advanceFrame(cooldownMs - 180);
  const second = c.commitUnifiedRangedFire(c.activeWeapon, [{ enemyUid: front.uid, part: 'body' }], { focused: true });
  assert.equal(second.fired, true, 'shot after fireCooldown must fire once');
  c.advanceFrame(cooldownMs);
  assert.equal(c.activeAmmo!.mag, magBefore - 2);
  assert.equal(c.countGridAmmo('pistol_round'), totalBefore - 2);

  // Start reload, then interrupt mid-reload with V holster toggle (switches to empty hands, no quick-knife)
  assert.equal(c.requestReload(), true);
  assert.equal(c.actionSnapshot().phase, 'reload');
  c.advanceFrame(300);
  assert.equal(c.toggleHolster(), true, 'V toggles into empty hands and interrupts reload');
  assert.equal(c.holstered, true);
  assert.equal(c.activeWeapon.id, 'unarmed');
  assert.equal(c.toggleHolster(), true, 'pressing V again restores pistol');
  assert.equal(c.holstered, false);
  assert.equal(c.activeWeapon.id, 'sls_pistol');
  // Ammo was never lost or duplicated by interrupted reload
  assert.equal(c.countGridAmmo('pistol_round'), totalBefore - 2);

  // Crossbow automatically cocks/reloads after firing without requiring manual R
  const xbowIdx = c.slots.findIndex((s) => s.weaponId === 'crossbow');
  assert.ok(xbowIdx >= 0);
  assert.equal(c.requestSlotSwitch(xbowIdx, true), true);
  assert.equal(c.activeWeapon.id, 'crossbow');
  const xbowShot = c.commitUnifiedRangedFire(c.activeWeapon, [{ enemyUid: front.uid, part: 'body' }], { focused: true });
  assert.equal(xbowShot.fired, true);
  assert.equal(c.activeAmmo!.mag, 0);
  c.advanceFrame(240);
  assert.equal(c.actionSnapshot().phase, 'reload', 'crossbow auto-starts cocking after brief recoil beat');
  for (let i = 0; i < 20; i++) c.advanceFrame(100);
  assert.equal(c.activeAmmo!.mag, 1, 'crossbow completes automatic cocking with bolt chambered');

  // Switch to hand_axe via DOOM lower (70ms) -> swap -> raise (100ms) -> idle, then test melee windup & buffered guard
  const axeIdx = c.slots.findIndex((s) => s.weaponId === 'hand_axe');
  assert.ok(axeIdx >= 0);
  assert.equal(c.requestSlotSwitch(axeIdx), true);
  assert.equal(c.actionSnapshot().phase, 'lower');
  c.advanceFrame(70);
  assert.equal(c.activeWeapon.id, 'hand_axe');
  assert.equal(c.actionSnapshot().phase, 'raise');
  c.advanceFrame(100);
  assert.equal(c.actionSnapshot().phase, 'idle');

  const sw = c.requestMeleeAttack('light');
  assert.equal(sw.started, true);
  assert.equal(c.actionSnapshot().phase, 'windup');
  assert.equal(c.defenseLocked, true);
  assert.equal(c.requestGuard(), null);
  assert.equal(c.tactical?.guardHeld, false);

  // Cross melee windup -> hits front enemy once, enters recovery_locked
  const windupMs = c.actionSnapshot().phaseDurationMs;
  assert.ok(windupMs >= 50, 'melee must have positive windup');
  const hpBeforeAxe = front.hp;
  c.advanceFrame(windupMs);
  assert.ok(front.hp < hpBeforeAxe, 'melee must deal damage on its contact frame');
  assert.equal(c.actionSnapshot().phase, 'recovery_locked');

  // At 30 ms before defenseLock expires (<= 80 ms guard buffer), press Space -> engages cleanly at unlock!
  const lockMs = c.actionSnapshot().phaseDurationMs;
  assert.ok(lockMs >= 40, 'melee must have positive defenseLock');
  c.advanceFrame(lockMs - 30);
  c.requestGuard();
  assert.equal(c.tactical?.guardHeld, false, 'still locked before defenseLock expires');
  c.advanceFrame(40);
  assert.equal(c.tactical?.guardHeld, true, 'buffered guard engages immediately once defenseLock ends');
  assert.equal(c.actionSnapshot().phase, 'guard');
  c.releaseGuard();

  // Enemy windup interrupt + airborne axe independence
  const thrower = c.enemies[2];
  thrower.restMs = 0;
  thrower.distance = 6.5;
  thrower.visibleMs = 600;
  // Advance until thrower throws an axe or winds up
  for (let i = 0; i < 400 && c.incomingAxes.length === 0; i++) {
    c.advanceFrame(10);
  }
  if (c.incomingAxes.length > 0) {
    const axesCount = c.incomingAxes.length;
    c.triggerFlashbang();
    assert.equal(c.incomingAxes.length, axesCount, 'airborne axe must stay independent after flashbang');
  }
});

test('统一近战 · 解锁前松开只撤回待执行的防御，解锁后能再次出招', () => {
  for (const dt of [[10], [7, 13, 20]]) {
    const c = buildScenario('melee');
    c.selectSlot(c.slots.findIndex(s => s.key === 'steel_pipe'));
    assert.ok(c.requestMeleeAttack('light').started);
    advanceAtFps(c, 120, dt);
    c.requestGuard();
    advanceAtFps(c, 20, dt);
    assert.equal(c.actionSnapshot().buffered, 'guard');
    c.releaseGuard();
    assert.equal(c.actionSnapshot().buffered, null);
    advanceAtFps(c, 510, dt);
    assert.equal(c.tactical?.guardHeld, false);
    assert.ok(c.requestMeleeAttack('light').started);
    c.playerAction.queueBuffer('melee_light', c.elapsedMs);
    c.releaseGuard();
    assert.equal(c.actionSnapshot().buffered, 'melee_light');
  }
});

test('统一近战 · 被打断的起手在硬直结束后不能复活，下一招必须有新编号', () => {
  const c = buildScenario('melee');
  const foe = c.enemies[0];
  c.selectSlot(c.slots.findIndex(s => s.key === 'steel_pipe'));
  for (let i = 0; i < 800 && !foe.chargeMs; i++) c.advanceFrame(10);
  assert.equal(foe.aiState, 'windup');
  const old = foe.attackActionId;
  assert.ok(old);
  assert.ok(c.requestMeleeAttack('light').started);
  advanceAtFps(c, 120, [10]);
  assert.equal(c.stats.interrupts, 1);
  assert.ok(foe.recoveryMs);
  assert.equal(foe.chargeMs, 0);
  assert.equal(foe.tacticalAttack, undefined);
  assert.equal(foe.attackSettled, true);
  for (let i = 0; i < 600 && !foe.chargeMs; i++) c.advanceFrame(10);
  assert.equal(foe.aiState, 'windup');
  assert.notEqual(foe.attackActionId, old);
  advanceAtFps(c, 1100, [7, 13, 20]);
  const events = c.timeline.entries.filter(e => e.actor === foe.uid);
  assert.equal(events.filter(e => e.actionId === old && e.channel === 'interrupt').length, 1);
  assert.deepEqual(events.filter(e => e.channel === 'strike').map(e => e.actionId), [foe.attackActionId]);
});

test('Same-condition legacy vs unified comparison: unified eliminates frame-rate drift on enemy attack cadence', () => {
  const runCadence = (model: ArenaActionModel, frameMs: number) => {
    const c = buildScenario('melee', model, 17);
    const foe = c.enemies[0];
    foe.distance = 1.5;
    foe.visualDistance = 1.5;
    foe.lanePosition = 0;
    foe.restMs = 0;
    foe.visibleMs = 500;
    let remaining = 2400;
    while (remaining > 1e-6) {
      const chunk = Math.min(remaining, frameMs);
      if (model === 'unified') c.advanceFrame(chunk);
      else c.step(chunk / 1000, chunk / 1000);
      remaining -= chunk;
    }
    return {
      hp: c.hp,
      damageTaken: c.stats.damageTaken,
      chargeMs: Number(foe.chargeMs.toFixed(2)),
      restMs: Number(foe.restMs.toFixed(2)),
      elapsedMs: Number(c.elapsedMs.toFixed(2)),
    };
  };

  const unified30 = runCadence('unified', 1000 / 30);
  const unified144 = runCadence('unified', 1000 / 144);
  assert.deepEqual(unified30, unified144, 'unified model must show zero drift between 30 FPS and 144 FPS');

  const legacy30 = runCadence('legacy', 1000 / 30);
  const legacy144 = runCadence('legacy', 1000 / 144);
  // Confirm legacy exhibits measurable sub-frame drift in timers across frame rates
  const legacyDrift = Math.abs(legacy30.chargeMs - legacy144.chargeMs) + Math.abs(legacy30.restMs - legacy144.restMs);
  assert.ok(legacyDrift > 0, `expected measurable legacy variable-dt drift, got ${legacyDrift}`);
});
