import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { TacticalPlayer, createEnemyAttack } from '../packages/combat-core/tactical.ts';
import { strikeMotion } from '../packages/modules/depth-combat/components/fps/close-combat.ts';
import { actionGeometry, BEND, FOLLOW, LIFT, REACH } from '../packages/modules/depth-combat/components/hud/action-frames.ts';
import { CUT_HANDOFF_MS, enemyMotion, liftedWeaponPoint } from '../packages/modules/depth-combat/components/fps/enemy-motion.ts';
import { loadingBayWave } from '../packages/modules/depth-combat/engine/corridor-adapter.ts';
import { projectTacticalEnemy, projectTacticalGround, roomSurface } from '../packages/combat-space/tactical-projection.ts';
import { FpsVfxPool } from '../packages/modules/depth-combat/components/hud/fps-vfx.ts';
import {
  ENEMY_SPECS,
  PART_DRILL_THROWER,
  FpsArenaEngine,
  Re4ArenaEngine,
  attackWindupMs,
} from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import { createFpsRunCatalog } from '../packages/modules/depth-combat/engine/fps-run-catalog.ts';
import {
  applyRecoilImpulse,
  cancelReload,
  computeEffectiveSpread,
  createFpsAimState,
  getAimScreenPos,
  stepFpsAim,
} from '../packages/modules/depth-combat/engine/fps-ballistics.ts';
import {
  FPS_JUICE_PRESETS,
  resolveRe4WeaponSpec,
} from '../packages/modules/depth-combat/engine/fps-weapons.ts';

test('drill movement changes depth without moving the barrel or an idle foe in world space', () => {
  const c = new FpsArenaEngine(createFpsRunCatalog(), {
    tacticalMovement: true, customWave: loadingBayWave(),
  });
  assert.equal(c.corridor, undefined);
  c.enableCorridor(42);
  const p = c.corridor!;
  const foe = c.enemies[0];
  const barrel = c.props[0];
  const z = foe.distance, propZ = barrel.distance;
  foe.restMs = 5000;
  c.enemies[1].restMs = 5000;
  p.key('KeyW', true);
  c.step(.2);
  assert.equal(p.z, .45);
  assert.equal(foe.distance + p.z, z);
  assert.equal(foe.visualDistance, foe.distance);
  assert.equal(barrel.distance + p.z, propZ);
  p.key('KeyW', false);
  p.key('ShiftLeft', true);
  p.key('KeyS', true);
  c.step(.2);
  assert.ok(Math.abs(p.z + .6) < 1e-8);
  assert.equal(c.tactical!.backstepCooldown, 0);
  assert.ok(Math.abs(foe.distance + p.z - z) < 1e-8);
  assert.ok(Math.abs(barrel.distance + p.z - propZ) < 1e-8);
  p.release();
  c.resetWave();
  assert.equal(c.corridor, undefined);
});

test('a crate blocks a drill melee hit and prevents pursuit through its footprint', () => {
  const c = new FpsArenaEngine(createFpsRunCatalog(), {
    tacticalMovement: true, customWave: loadingBayWave(),
  });
  c.enableCorridor(42);
  const p = c.corridor!;
  const box = p.boxAt(0);
  const foe = c.enemies[0];
  p.x = c.tactical!.position = foe.lanePosition = box.x;
  p.z = box.z - 1;
  foe.distance = foe.visualDistance = 2;
  assert.equal(p.reachable(foe), false);
  const hp = foe.hp;
  c.triggerQuickKnife('light');
  assert.equal(foe.hp, hp);
  for (let i = 0; i < 160; i++) {
    c.step(1/60);
    const gap = Math.max(Math.abs(foe.lanePosition! - box.x), Math.abs(foe.distance + p.z - box.z));
    assert.ok(gap >= box.half + .26 - 1e-7);
  }
  foe.distance = -.5;
  assert.equal(p.reachable(foe), false);
});

function partsEncounter(spec = PART_DRILL_THROWER) {
  const c = new FpsArenaEngine(createFpsRunCatalog(), {
    tacticalMovement: true,
    rng: () => 0.99,
    customWave: { key: 'drill', label: 'parts', desc: '', enemies: [{ spec, distance: spec.range }] },
  });
  const hit = (part: 'hand' | 'legs', pellets = 1) => c.fireWeapon(
    { ...c.activeSpecs.sls_pistol, pellets },
    Array.from({ length: pellets }, () => ({ enemyUid: c.enemies[0].uid, part })),
    { consumeResource: false },
  );
  return { c, foe: c.enemies[0], hit };
}

test('A4: one shot interrupts once, a second disarms only this thrower until reset', () => {
  const { c, foe, hit } = partsEncounter();
  for (let i = 0; i < 150 && !foe.chargeMs; i++) c.step(0.01);
  assert.equal(foe.tacticalAttack?.windupKind, 'axe');
  assert.equal(enemyMotion(foe).pose, 1);
  hit('hand', 3);
  assert.equal(c.stats.interrupts, 1);
  assert.equal(foe.chargeMs, 0);
  assert.equal(foe.tacticalAttack, undefined);
  assert.equal(foe.spec.ranged, true);
  assert.equal(foe.limbHits?.hand, 1);
  assert.equal(enemyMotion(foe).pose, 2);
  hit('hand');
  assert.equal(foe.spec.ranged, false);
  assert.ok(!foe.spec.parts.includes('hand'));
  for (let i = 0; i < 900 && !foe.chargeMs; i++) c.step(0.01);
  assert.equal(c.enemies[0].tacticalAttack?.windupKind, 'fast');
  assert.equal(c.incomingAxes.length, 0);
  c.resetWave();
  assert.deepEqual(c.enemies[0].limbHits, { hand: 0, legs: 0 });
  assert.ok(c.enemies[0].spec.ranged && c.enemies[0].spec.parts.includes('hand'));
  const normal = partsEncounter(ENEMY_SPECS.thrower);
  normal.hit('hand');
  normal.hit('hand');
  assert.equal(normal.foe.limbHits, undefined);
  assert.equal(normal.foe.spec.ranged, true);
});

test('A4: disarming does not cancel an axe in flight', () => {
  const { c, hit } = partsEncounter();
  for (let i = 0; i < 350 && !c.incomingAxes.length; i++) c.step(0.01);
  assert.equal(c.incomingAxes.length, 1);
  const hp = c.hp;
  hit('hand');
  hit('hand');
  assert.equal(c.stats.interrupts, 0);
  assert.equal(c.incomingAxes.length, 1);
  for (let i = 0; i < 100; i++) c.step(0.01);
  assert.ok(c.hp < hp);
});

test('A4: the second leg hit halves approach speed beyond the temporary slow', () => {
  const travel = (shots: number) => {
    const { c, foe, hit } = partsEncounter();
    for (let i = 0; i < shots; i++) hit('legs');
    assert.ok(foe.slowMs > 0);
    foe.distance = 10;
    for (let i = 0; i < 250; i++) c.step(0.01);
    assert.equal(foe.slowMs, 0);
    const start = foe.distance;
    for (let i = 0; i < 100; i++) c.step(0.01);
    return start - foe.distance;
  };
  const normal = travel(1);
  assert.ok(normal > 0);
  assert.ok(Math.abs(travel(2) - normal / 2) < 0.001);
});

function createEncounter(attackIndex = 0, rng: () => number = () => 0.99, direction = 0, start = 0) {
  const enemy = ENEMY_SPECS.infected;
  const combat = new FpsArenaEngine(createFpsRunCatalog(), {
    tacticalMovement: true,
    rng,
    customWave: {
      key: 'test',
      label: 'tactical',
      desc: '',
      enemies: [{ spec: enemy, distance: enemy.range }],
    },
  });
  combat.enemies[0].restMs = 0;
  combat.enemies[0].attackIndex = attackIndex;
  combat.tactical!.position = start;
  combat.tactical!.direction = direction;
  combat.step(0.41);
  return combat;
}

test('RE4R 4-beat Ganado attack syntax mixes fast slash, heavy cleave, oblique cut, grab, and flying axe', () => {
  const player = new TacticalPlayer();
  const a0 = createEnemyAttack(player, 'melee', 0);
  const a1 = createEnemyAttack(player, 'melee', 1);
  const a2 = createEnemyAttack(player, 'melee', 2);
  const a3 = createEnemyAttack(player, 'melee', 3);
  const axe = createEnemyAttack(player, 'ranged', 0);

  assert.equal(a0.windupKind, 'fast');
  assert.equal(a1.windupKind, 'heavy');
  assert.ok((a1.windupMs ?? 0) > (a0.windupMs ?? 0));
  assert.equal(a2.name, '斜斩');
  assert.equal(a3.isGrab, true);
  assert.equal(a3.height, 'high');
  assert.equal(axe.windupKind, 'axe');
  assert.equal(player.damageMultiplier(a0), 1);
});

test('flick mouse widens bloom, focus lock triggers glint timer, and cancelReload interrupts cleanly', () => {
  const weapon = resolveRe4WeaponSpec('sls_pistol');
  const viewport = { width: 1280, height: 720, worldW: 1280, worldH: 720, baseScale: 1 };
  const aim = createFpsAimState();
  aim.adsProgress = 1;
  aim.focusProgress = 0.8;

  stepFpsAim(
    aim,
    weapon,
    FPS_JUICE_PRESETS.tactical,
    { mouseX: 640, mouseY: 360, mouseDown: false, rmbActive: true, shiftDown: false },
    0.05,
    viewport,
  );
  const focusBeforeFlick = aim.focusProgress;
  stepFpsAim(
    aim,
    weapon,
    FPS_JUICE_PRESETS.tactical,
    { mouseX: 760, mouseY: 360, mouseDown: false, rmbActive: true, shiftDown: false },
    0.05,
    viewport,
  );
  assert.ok(aim.bloom > 0, 'large mouse flick must expand bloom');
  assert.ok(aim.focusProgress < focusBeforeFlick, 'large mouse flick must degrade focus');

  // Completing focus fires lock glint timer
  aim.focusProgress = 0.92;
  stepFpsAim(
    aim,
    weapon,
    FPS_JUICE_PRESETS.tactical,
    { mouseX: 760, mouseY: 360, mouseDown: false, rmbActive: true, shiftDown: false },
    0.2,
    viewport,
  );
  assert.ok((aim.focusJustLockedTimer ?? 0) > 0, 'locking focus must emit glint timer');

  // True recoil lifts reticle upward
  const basePos = getAimScreenPos({ mouseX: 640, mouseY: 360 }, aim);
  applyRecoilImpulse(aim, weapon, FPS_JUICE_PRESETS.tactical, () => 0.5);
  assert.ok(getAimScreenPos({ mouseX: 640, mouseY: 360 }, aim).y < basePos.y);

  // Parry/knife cancelReload clears reload without completing mag refill
  aim.reloading = true;
  aim.reloadTimer = 0.9;
  cancelReload(aim);
  assert.equal(aim.reloading, false);
  assert.equal(aim.reloadTimer, 0);
});

test('focused probabilistic crit, Wince with guard protection, and slow stance decay work separately', () => {
  // Non-crit focused headshot does NOT force instant stagger (preserves tension!)
  const noCrit = createEncounter(0, () => 0.95);
  const f1 = noCrit.enemies[0];
  f1.chargeMs = 0;
  noCrit.fireWeapon(
    noCrit.activeSpecs.sls_pistol,
    [{ enemyUid: f1.uid, part: 'head' }],
    { consumeResource: false, focused: true },
  );
  assert.equal(f1.downMs, 0, 'non-crit focused headshot builds stagger (22/40) instead of instant kneeling');
  assert.ok((f1.winceMs ?? 0) > 0, 'hit triggers brief Wince');
  assert.ok((f1.winceGuardMs ?? 0) > 0, 'Wince sets protection guard');
  const stanceAfterFirst = f1.stance;

  // Second non-crit focused headshot fills stopping power -> face stagger (pose=2)
  noCrit.fireWeapon(
    noCrit.activeSpecs.sls_pistol,
    [{ enemyUid: f1.uid, part: 'head' }],
    { consumeResource: false, focused: true },
  );
  assert.ok(f1.downMs > 0);
  assert.equal(f1.staggerKind, 'face');
  assert.ok(f1.distance >= 2.25, 'stagger keeps enemy safely inside 720p viewport');

  // Leg stagger branches to knee pose (pose=3)
  const critLeg = createEncounter(0, () => 0.05);
  const f2 = critLeg.enemies[0];
  critLeg.fireWeapon(
    critLeg.activeSpecs.sls_pistol,
    [{ enemyUid: f2.uid, part: 'legs' }],
    { consumeResource: false, focused: true },
  );
  assert.ok(f2.downMs > 0);
  assert.equal(f2.staggerKind, 'knee');

  // Untouched enemy slowly recovers Stopping Power bar
  const decay = createEncounter(0, () => 0.95);
  const f3 = decay.enemies[0];
  f3.chargeMs = 0;
  f3.stance = 20;
  f3.recentHitMs = 0;
  decay.step(1.0);
  assert.ok(f3.stance > 20 && stanceAfterFirst < ENEMY_SPECS.infected.maxStance);
});

test('knife parry (-2, instant stagger) vs passive guard (-10, 0 HP damage, recovery) vs grab bypass', () => {
  // Perfect parry: -2 knife, 0 HP loss, face stagger at >=2.35m
  const parry = createEncounter(0);
  const startKnife = parry.knife;
  parry.step(0.36); // fast windup is 560ms, parry window is last 260ms
  assert.ok(parry.isEnemyInYellowWindow(parry.enemies[0]));
  parry.triggerGuard();
  parry.releaseGuard();
  const parryEv = parry.step(0.28).find((e) => e.kind === 'parry');
  assert.ok(parryEv);
  assert.equal(parry.hp, 100);
  assert.equal(parry.knife, startKnife - 2);
  assert.ok(parry.enemies[0].downMs > 0);
  assert.equal(parry.enemies[0].staggerKind, 'face');
  assert.ok(parry.enemies[0].distance >= 2.35);

  // Passive early guard: -10 knife, 0 HP damage, pushes back into recovery
  const block = createEncounter(0);
  const bkStart = block.knife;
  block.triggerGuard();
  const blockEv = block.step(0.8).find((e) => e.kind === 'block');
  assert.ok(blockEv);
  assert.equal(block.hp, 100, 'RE4R knife guard cancels HP damage at high durability cost');
  assert.equal(block.knife, bkStart - 10);
  assert.ok((block.enemies[0].recoveryMs ?? 0) > 0);

  // Passive guard and the knife cannot release a latched grab.
  const grab = createEncounter(3);
  grab.triggerGuard();
  grab.step(.85);
  const knife = grab.knife;
  assert.equal(grab.grabbedByUid, grab.enemies[0].uid);
  assert.equal(grab.triggerGuard(), null);
  assert.deepEqual(grab.triggerQuickKnife(), []);
  assert.equal(grab.knife, knife);
  assert.equal(grab.struggleCount, 0);
  assert.equal(grab.step(1.5).filter(ev => ev.kind === 'hurt').length, 3);
  assert.equal(grab.hp, 85);
  assert.ok(grab.grabbedByUid);
});

test('lateral grab rolls once on real movement and can be dodged or ducked', () => {
  for (const avoid of ['crouch', 'backstep', 'none']) {
    const c = createEncounter(0, () => .69, 1);
    const e = c.enemies[0];
    assert.equal(e.tacticalAttack?.isGrab, true);
    c.tactical!.direction = 0;
    if (avoid === 'crouch') assert.ok(c.toggleCrouch());
    if (avoid === 'backstep') assert.ok(c.triggerBackstep());
    for (let i = 0; i < 70; i++) c.step(.01);
    assert.equal(Boolean(c.grabbedByUid), avoid === 'none', avoid);
    assert.equal(c.hp, 100);
  }
  assert.equal(createEncounter(0, () => .7, -1).enemies[0].tacticalAttack?.windupKind, 'fast');
  assert.equal(createEncounter(0, () => 0, 1, 1.2).enemies[0].tacticalAttack?.windupKind, 'fast');
  const locked = createEncounter(0, () => 0);
  locked.tactical!.direction = 1;
  locked.step(.1);
  assert.equal(locked.enemies[0].tacticalAttack?.windupKind, 'fast');
});

test('four presses escape at any HP, partial progress persists, pause freezes damage', () => {
  const c = createEncounter(3);
  c.step(.7);
  assert.ok(c.grabbedByUid);
  const hp = c.enemies[0].hp;
  const knife = c.knife;
  assert.equal(c.triggerBackstep(), null);
  assert.equal(c.toggleCrouch(), false);
  for (let i = 0; i < 3; i++) assert.equal(c.struggle(), null);
  assert.equal(c.hp, 100);
  c.paused = true;
  c.step(2);
  assert.equal(c.struggle(), null);
  assert.equal(c.struggleCount, 3);
  assert.equal(c.hp, 100);
  c.paused = false;
  c.step(1);
  assert.equal(c.struggleCount, 3);
  assert.equal(c.hp, 90);
  assert.equal(c.struggle()?.kind, 'safe');
  assert.equal(c.hp, 90);
  assert.equal(c.knife, knife);
  assert.equal(c.grabbedByUid, null);
  assert.equal(c.struggleCount, 0);
  assert.equal(c.enemies[0].hp, hp);
  assert.ok(c.enemies[0].distance >= 2.8);
  const low = createEncounter(3);
  low.step(.7);
  low.hp = 1;
  for (let i = 0; i < 4; i++) low.struggle();
  assert.equal(low.hp, 1);
  assert.equal(low.grabbedByUid, null);
  assert.equal(low.outcome, null);
});

test('grab damage only records remaining HP and death stops the QTE', () => {
  const low = createEncounter(3);
  low.step(.7);
  low.hp = 8;
  low.struggle();
  const events = low.step(4);
  assert.deepEqual(events.map(e => e.dmg), [5, 3]);
  assert.equal(low.hp, 0);
  assert.equal(low.stats.damageTaken, 8);
  assert.equal(low.grabbedByUid, null);
  assert.equal(low.struggleCount, 0);
  assert.equal(low.outcome, 'defeated');
  assert.equal(low.struggle(), null);
  assert.deepEqual(low.step(1), []);
});

test('a close enemy holds ground through recovery and chains another attack', () => {
  const c = createEncounter();
  const e = c.enemies[0];
  for (let i = 0; i < 400 && e.attackIndex === 1; i++) {
    const z = e.distance;
    c.step(.01);
    assert.ok(e.distance <= z);
  }
  assert.equal(e.attackIndex, 2);
});

test('walking transfers weight unevenly and stops on attack', () => {
  const e = createEncounter().enemies[0];
  e.chargeMs = 0;
  e.aiState = 'approach';
  e.walkWeight = 1;
  e.walkPhase = Math.PI / 2;
  const step = enemyMotion(e).stride;
  e.walkPhase += Math.PI;
  const drag = enemyMotion(e).stride;
  assert.ok(step > .8 && drag < 0 && Math.abs(drag) < step / 2);
  e.chargeMs = 50;
  assert.equal(enemyMotion(e).stride, 0);
});

test('surface rays respect walls and all range impacts emit world particles', () => {
  assert.equal(roomSurface(640, 240, 1280, 720, 'loading', 0, 0), 'wall');
  assert.equal(roomSurface(640, 480, 1280, 720, 'corridor', 0, 0), 'floor');
  assert.equal(roomSurface(840, 480, 1280, 720, 'corridor', 1.2, 0), 'wall');
  const pool = new FpsVfxPool();
  for (const material of ['body', 'head', 'metal', 'target', 'wall', 'floor'] as const) {
    pool.clear();
    pool.impact(300, 200, material);
    assert.ok(pool.particles.length > 0 && pool.particles.every(p => p.space === 'world'));
  }
  for (const type of ['brass', '12g', '556', '338', null] as const) {
    pool.ejectShell(type, { x: 410, y: 355, angle: 0 });
  }
  assert.equal(pool.shells.length, 4);
  assert.equal(pool.shells[0].x, 440);
  assert.equal(pool.shells[0].y, 415);
  pool.step(2, 2);
  assert.equal(pool.shells.length, 0);
});

test('free kick grants invuln + prone state (pose=4) -> knife-stab finisher (-18) -> getup armor', () => {
  const c = new FpsArenaEngine(createFpsRunCatalog(), {
    tacticalMovement: true,
    customWave: {
      key: 'kick',
      label: 'kick',
      desc: '',
      enemies: [
        { spec: { ...ENEMY_SPECS.infected, maxHp: 220 }, distance: 2.3 },
        { spec: ENEMY_SPECS.infected, distance: 3.4 },
      ],
    },
  });
  const e1 = c.enemies[0];
  const e2 = c.enemies[1];
  e1.downMs = 2500;
  e1.chargeMs = 0;
  e2.chargeMs = 200;
  const startKnife = c.knife;

  // Kick is free, grants invuln, puts e1 prone, bowls back e2
  const kickEv = c.triggerExecute();
  assert.ok(kickEv && kickEv.label.includes('踹飞'));
  assert.equal(c.knife, startKnife);
  assert.ok(c.playerInvulnMs > 0);
  assert.ok((e1.proneMs ?? 0) > 2500);
  assert.equal(e1.aiState, 'prone');
  assert.ok(e2.stunMs >= 1200);

  // Prone target is eligible for knife-stab finisher (-18 knife)
  assert.equal(c.getProneFinishTarget()?.uid, e1.uid);
  const finishEv = c.triggerExecute();
  assert.ok(finishEv?.isProneFinish);
  assert.equal(c.knife, startKnife - 18);
});

test('light slash vs hold thrust bonus in recovery window', () => {
  const c = createEncounter(0);
  const f = c.enemies[0];
  f.chargeMs = 0;
  f.recoveryMs = 500;
  const k0 = c.knife;
  const hp0 = f.hp;
  const lightEv = c.triggerQuickKnife('light');
  assert.equal(lightEv[0].dmg, 18);
  assert.equal(c.knife, k0 - 2);

  c.elapsedMs += 300;
  f.distance = 1.5;
  f.recoveryMs = 500;
  const thrustEv = c.triggerQuickKnife('thrust');
  assert.equal(thrustEv[0].dmg, Math.round(38 * 1.35));
  assert.equal(c.knife, k0 - 6);
  assert.ok(f.hp < hp0 - 50);
});

test('depleted blade keeps a weak light attack without free control or finishers', () => {
  for (const durability of [0, 1]) {
    const c = createEncounter();
    c.knife = durability;
    const foe = c.enemies[0];
    const { hp, chargeMs, stance, distance } = foe;
    assert.deepEqual(c.triggerQuickKnife('thrust'), []);
    assert.equal(c.triggerQuickKnife('light')[0].dmg, 6);
    assert.equal(foe.hp, hp - 6);
    assert.deepEqual([foe.chargeMs, foe.stance, foe.distance], [chargeMs, stance, distance]);
    assert.equal(foe.winceMs ?? 0, 0);
    assert.equal(c.stats.interrupts, 0);
    c.paused = true;
    c.step(1);
    c.paused = false;
    c.step(0.49);
    assert.deepEqual(c.triggerQuickKnife('light'), []);
    c.step(0.01);
    assert.equal(c.triggerQuickKnife('light')[0].dmg, 6);
    c.step(0.1);
    assert.ok(c.hp < 100, 'weak attacks must not cancel the strike');
    c.step(0.5);
    foe.downMs = 500;
    foe.hp = 7;
    assert.equal(c.triggerQuickKnife('light')[0].dmg, 6);
    c.step(0.5);
    assert.equal(c.triggerQuickKnife('light')[0].dmg, 1);
    assert.equal(c.outcome, 'victory');
    assert.equal(c.knife, durability);
  }
});

test('repeated guard taps spend once per incoming strike, durable grip never makes parry free', () => {
  for (const [durability, cost] of [[12, 2], [2, 2], [1, 1]]) {
    const c = createEncounter();
    c.knife = durability;
    if (cost === 1) {
      const knife = c.board.placed.find((i) => i.id === 'combat_knife')!;
      const [grip] = c.board.addItemToTray('durable_grip');
      assert.ok(c.board.placeFromTray(grip.uid, knife.x - 1, knife.y, 0).ok);
      assert.ok(c.hasCore('combat_knife', 'durable_grip'));
    }
    c.step(0.36);
    for (let i = 0; i < 6; i++) {
      c.triggerGuard();
      c.releaseGuard();
    }
    c.step(0.28);
    assert.equal(c.stats.parries, 1);
    assert.equal(c.knife, durability - cost);
    if (c.knife > 0) continue;
    for (let i = 0; i < 800 && c.hp === 100; i++) {
      c.triggerGuard();
      c.step(0.01);
    }
    assert.ok(c.hp < 100, 'the next strike must connect after the blade breaks');
    assert.equal(c.stats.parries, 1);
    assert.equal(c.stats.blocks, 0);
    assert.equal(c.knife, 0);
  }
});

test('zero durability hides the parry prompt but preserves sidestepping', () => {
  const c = createEncounter();
  c.knife = 0;
  c.step(0.36);
  assert.equal(c.isEnemyInYellowWindow(c.enemies[0]), false);
  c.triggerGuard();
  assert.ok(c.tactical!.shift(1));
  c.step(0.22);
  assert.equal(c.stats.dodges, 1);
  assert.equal(c.hp, 100);
});

test('three enemies rotate cleanly around the player and airborne axes keep their target', () => {
  for (const edge of [-1.2, 0, 1.2]) {
    const c = new FpsArenaEngine(createFpsRunCatalog(), {
      tacticalMovement: true,
      customWave: {
        key: 'rotation',
        label: 'rotation',
        desc: '',
        enemies: [ENEMY_SPECS.infected, ENEMY_SPECS.infected, ENEMY_SPECS.thrower].map((spec) => ({
          spec,
          distance: spec.range,
        })),
      },
    });
    const player = c.tactical!;
    player.position = edge;
    let flight = false;
    for (let i = 0; i < 1200; i++) {
      c.step(0.02);
      const attackers = c.livingEnemies.filter((e) => e.chargeMs > 0);
      assert.ok(attackers.length + c.incomingAxes.length <= 1);
      for (const e of attackers) assert.ok(e.visibleMs! >= 400);
      const axe = c.incomingAxes[0];
      if (axe) {
        assert.equal(axe.tacticalAttack?.center, edge);
        player.position = edge > 0 ? -0.8 : 0.8;
        flight = true;
      } else if (flight) {
        player.position = edge;
        if (c.enemies.every((e) => e.attackIndex! > 0)) break;
      }
    }
    assert.ok(flight && c.stats.dodges >= 1);
    assert.ok(c.enemies.every((e) => e.attackIndex! > 0));
  }
});

test('enemy dimensions follow camera depth and feet stay on the floor through melee range', () => {
  for (const height of [360, 720, 1080]) {
    const width = height * 16 / 9;
    const reference = projectTacticalEnemy(0, 1.5, width, height);
    for (const z of [12, 6, 4, 3.15, 2.5, 1.6, 1.55, 1.2]) {
      for (const crouch of [0, 1]) {
        const p = projectTacticalEnemy(.5, z, width, height, crouch);
        const floor = projectTacticalGround(.5, z, width, height, crouch);
        assert.equal(p.y, floor.y);
        assert.equal(p.x, floor.x);
        assert.ok(Math.abs(p.height * z - reference.height * 1.5) < 1e-8);
        assert.ok(Math.abs(p.width * z - reference.width * 1.5) < 1e-8);
      }
    }
  }
});

test('windup, contact and recovery do not resize the enemy', () => {
  for (const index of [0, 1, 3]) {
    const c = createEncounter(index);
    const e = c.enemies[0];
    for (let i = 0; i < 100; ++i) {
      c.step(.01);
      const motion = enemyMotion(e);
      assert.equal(motion.width, 1);
      assert.equal(motion.height, 1);
    }
  }
});

test('crouch improves spread stability', () => {
  const weapon = resolveRe4WeaponSpec('sls_pistol');
  const standAim = createFpsAimState();
  const crouchAim = createFpsAimState();
  crouchAim.crouchProgress = 1;
  assert.ok(
    computeEffectiveSpread(weapon, crouchAim, FPS_JUICE_PRESETS.tactical) <
      computeEffectiveSpread(weapon, standAim, FPS_JUICE_PRESETS.tactical),
  );
});

test('loading bay holds flanks at range then keeps both attackers viable at either edge', () => {
  for (const x of [-1.2, 0, 1.2]) {
    const c = new FpsArenaEngine(createFpsRunCatalog(), {
      tacticalMovement: true, customWave: loadingBayWave(), rng: () => .99,
    });
    c.tactical!.position = x;
    assert.deepEqual(c.enemies.map(e => e.distance), [8, 10]);
    const attackers = new Set<string>();
    for (let frame = 0; frame < 1200; frame++) {
      c.step(1/60);
      if (frame === 240) {
        assert.ok(c.enemies[1].distance >= 7.4);
        assert.ok(c.enemies[1].lanePosition! - c.enemies[0].lanePosition! > 1.7);
      }
      const active = c.enemies.filter(e => e.chargeMs > 0);
      assert.ok(active.length <= 1);
      for (const e of active) attackers.add(e.uid);
    }
    assert.equal(attackers.size, 2);
    assert.ok(c.hp < 100);
  }
});

test('freeze, blindness, explosive stagger and lethal area damage retire a pending axe swing', () => {
  for (const reason of ['freeze', 'flash', 'stagger', 'death']) {
    const c = createEncounter();
    const e = c.enemies[0];
    assert.ok(e.tacticalAttack);
    e.glintFired = true;
    e.defended = 'perfect';
    if (reason === 'freeze') {
      c.fireWeapon(c.activeSpecs.sls_pistol, [{enemyUid:e.uid,part:'body'}], {consumeResource:false, chillAdd:100});
      assert.ok(e.frozenTimer > 0);
    } else if (reason === 'flash') c.triggerFlashbang();
    else {
      e.stance = 1;
      c.triggerAoeDamage(reason === 'death' ? 500 : 10);
    }
    assert.equal(e.tacticalAttack, undefined, reason);
    assert.equal(e.chargeMs, 0);
    assert.equal(e.defended, null);
    assert.equal(e.glintFired, false);
    for (let i = 0; i < 35; i++) c.step(.05);
    assert.equal(c.hp, 100);
    assert.equal(e.chargeMs, 0);
  }
});

test('early torso hit leaves the axe raised, commitment keeps time and recovery is visible', () => {
  const c = createEncounter();
  const e = c.enemies[0];
  const shoot = () => c.fireWeapon(c.activeSpecs.sls_pistol, [{enemyUid:e.uid,part:'body'}], {consumeResource:false});
  const locked = e.tacticalAttack;
  shoot();
  assert.equal(e.winceMs, 150);
  assert.equal(enemyMotion(e).pose, 1);
  c.step(.08);
  assert.equal(e.tacticalAttack, locked);
  assert.equal(enemyMotion(e).height, 1);
  c.step(.08);
  c.step(.32);
  assert.ok(c.isEnemyInYellowWindow(e));
  e.winceGuardMs = 0;
  shoot();
  assert.equal(e.winceMs, 0);
  c.step(.18);
  assert.equal(enemyMotion(e).pose, 0, 'the weapon drops before contact');
  c.step(.07);
  assert.equal(e.aiState, 'recovery');
  assert.equal(enemyMotion(e).pose, 0);
  assert.equal(e.chargeMs, 0);
});

test('leg break and close shotgun cancel the locked attack and give distinct poses', () => {
  for (const shotgun of [false,true]) {
    const c = createEncounter();
    const e = c.enemies[0];
    if (!shotgun) e.stance = 12;
    c.fireWeapon(shotgun ? c.activeSpecs.m870_shotgun : c.activeSpecs.sls_pistol,
      [{enemyUid:e.uid,part:shotgun ? 'body' : 'legs'}], {consumeResource:false});
    assert.equal(e.chargeMs, 0);
    assert.equal(e.tacticalAttack, undefined);
    assert.equal(enemyMotion(e).pose, shotgun ? 4 : 3);
    assert.ok(!c.isEnemyInYellowWindow(e));
    c.step(.6);
    assert.equal(c.hp, 100);
  }
});

test('grab, cut and heavy anticipation are distinct. A kill leaves no target during the fall', () => {
  const motions = [0,1,3].map(index => {
    const c = createEncounter(index);
    c.step(.26);
    return enemyMotion(c.enemies[0]);
  });
  assert.ok(motions[0].swayAngle < 0 && motions[1].swayAngle > 0);
  assert.equal(motions[2].pose, 0);
  assert.notEqual(motions[2].swayAngle, motions[0].swayAngle);
  const c = createEncounter();
  const e = c.enemies[0];
  e.hp = 1;
  c.fireWeapon(c.activeSpecs.sls_pistol,[{enemyUid:e.uid,part:'head'}],{consumeResource:false});
  assert.equal(c.livingEnemies.length, 0);
  assert.equal(enemyMotion(e,.05).pose, 2);
  assert.equal(enemyMotion(e,.32).pose, 4);
});

test('Spectrum shotgun applies falloff separately per enemy, charges one shell and records one shot',()=>{
 const c = new FpsArenaEngine(createFpsRunCatalog(),{
   tacticalMovement:true, rng:()=>0.99,
   customWave:{key:'drill',label:'depths',desc:'',enemies:[4,7,11].map(distance=>({spec:ENEMY_SPECS.infected,distance}))},
 });
 const gun=c.activeSpecs.m870_shotgun;
 const before=c.enemies.map(e=>e.hp);
 const shells=c.ammoPools.shotgun.mag;
 const hits=c.enemies.flatMap(e=>Array.from({length:2},()=>({enemyUid:e.uid,part:'body' as const})));
 c.fireWeapon(gun,hits,{hitObject:true});
 assert.deepEqual(c.enemies.map((e,i)=>before[i]-e.hp),[14,8,4]);
 assert.equal(c.ammoPools.shotgun.mag,shells-1);
 assert.equal(c.stats.shotsHit,1);
 assert.equal(c.stats.shotsFired,1);
 assert.equal(c.stats.misses,0);
});

test('Spectrum grid stores independent magazines and one reserve per ammunition type',()=>{
 const c=new FpsArenaEngine(createFpsRunCatalog(),{tacticalMovement:true,ammoMode:'grid',usePlacedWeaponsOnly:true});
 c.board.placed=[];c.board.tray=[];c.board.rebuildOccupancy();
 const put=(id:string,x:number,y:number,count=1)=>{
   const item=c.board.addItemToTray(id,count)[0];
   assert.ok(c.board.placeFromTray(item.uid,x,y,0).ok);
 };
 put('sls_pistol',0,0);put('vector_smg',2,0);
 for(let y=0;y<2;y++)for(let x=4;x<7;x++)put('pistol_round',x,y,10);
 c.syncFromBoard();
 c.resetWave('mixed');
 const fire=()=>c.fireWeapon(c.activeWeapon,[]);
 c.selectSlot(0);
 assert.deepEqual(c.activeAmmo,{mag:10,magMax:10,reserve:17});
 fire();
 c.selectSlot(1);
 assert.deepEqual(c.activeAmmo,{mag:33,magMax:33,reserve:17});
 fire();fire();
 assert.equal(c.completeReload(),2);
 c.selectSlot(0);
 assert.deepEqual(c.activeAmmo,{mag:9,magMax:10,reserve:15});
 assert.equal(c.countGridAmmo('pistol_round'),57);
 assert.equal(c.completeReload(),1);
 c.selectSlot(1);
 assert.equal(c.activeAmmo?.reserve,14);
 assert.equal(c.countGridAmmo('pistol_round'),57);
});

function corridorFight(n = 1) {
  const c = new FpsArenaEngine(createFpsRunCatalog(), {
    tacticalMovement: true,
    rng: () => 0.99,
    customWave: {
      key: 'drill',
      label: '近身',
      desc: '',
      enemies: Array.from({ length: n }, (_, i) => ({
        spec: ENEMY_SPECS.infected,
        distance: 1.6 + i * 3,
      })),
    },
  });
  c.enableCorridor(42);
  const p = c.corridor!,
    e = c.enemies[0];
  e.lanePosition = 0;
  return { c, p, e, player: c.tactical! };
}

function frontRank(n: number) {
  const fight = corridorFight(n);
  fight.c.enemies.forEach((e, i) => {
    e.distance = e.visualDistance = 1.6;
    e.restMs = 0;
    e.lanePosition = [0, .66, -.66][i] ?? 0;
  });
  return fight;
}

test('drill melee contacts rotate faster with each front rank member, leaving time to defend', () => {
  for (const [n, min, max] of [[1, 2000, 2800], [2, 1400, 1800], [3, 1000, 1400]]) {
    const { c } = frontRank(n);
    const hits: string[] = [];
    let last = 0;
    for (let i = 0; i < 1900 && hits.length < n * 2 + 1; i++) {
      const events = c.step(.01);
      assert.ok(c.enemies.filter(e => e.chargeMs).length <= 1);
      for (const ev of events) {
        if (ev.hitSource !== 'slash' && ev.hitSource !== 'heavy') continue;
        const delta = c.elapsedMs - last;
        assert.ok(!last || (delta >= min && delta <= max), n + ' enemies: ' + delta + ' ms');
        hits.push(ev.enemyUid!);
        last = c.elapsedMs;
      }
    }
    assert.equal(hits.length, n * 2 + 1);
    assert.equal(new Set(hits.slice(0,n)).size, n);
    assert.equal(c.hp, 100 - hits.length * 12);
  }
});

test('a fourth melee enemy waits behind the front rank and moves in when a slot opens', () => {
  const { c, e } = frontRank(4);
  const rear = c.enemies[3];
  rear.distance = rear.visualDistance = 3.2;
  for (let i = 0; i < 220; i++) {
    c.step(.01);
    assert.equal(rear.chargeMs, 0);
    assert.ok(rear.distance >= 2.5 && rear.distance <= 3.5);
  }
  e.hp = 0;
  for (let i = 0; i < 450 && !rear.chargeMs; i++) c.step(.01);
  assert.ok(rear.chargeMs && rear.distance <= 1.6);
  assert.ok((rear.visibleMs ?? 0) >= 400);
});

test('drill parry leaves a standing target, then a single free kick sweeps both neighbors', () => {
  const { c, e } = frontRank(3);
  for (let i = 0; i < 120 && !c.isEnemyInYellowWindow(e); i++) c.step(.01);
  c.triggerGuard();
  c.releaseGuard();
  c.step(.26);
  assert.equal(c.stats.parries, 1);
  assert.equal(e.staggerKind, 'face');
  assert.ok(!e.proneMs && e.downMs >= 2750 && e.distance < 1);
  assert.equal(c.getExecutionTarget(), e);
  const knife = c.knife;
  c.step(.58);
  assert.ok(c.enemies.every(foe => !foe.chargeMs));
  c.triggerExecute();
  c.step(.23);
  assert.equal(c.knife, knife);
  assert.equal(e.proneMs, 3200);
  assert.equal(e.hp, 64);
  assert.ok(e.distance > 3.3);
  for (const side of c.enemies.slice(1)) {
    assert.equal(side.stunMs, 1200);
    assert.ok(side.distance >= 3.39 && side.hp <= 108 && side.hp >= 102);
    assert.equal(side.chargeMs, 0);
  }
});

test('drill kick excludes rear, far, outside the cone and behind solid cover', () => {
  const { p, e } = corridorFight();
  e.distance = -1;
  assert.equal(p.inKickArc(e), false);
  e.distance = 2;
  assert.equal(p.inKickArc(e), true);
  e.distance = 2.01;
  assert.equal(p.inKickArc(e), false);
  e.distance = 1;
  e.lanePosition = Math.tan(35 * Math.PI / 180);
  assert.equal(p.inKickArc(e), true);
  e.lanePosition += .001;
  assert.equal(p.inKickArc(e), false);
  p.yaw = 20;
  assert.equal(p.inKickArc(e), true);
  p.yaw = 0;
  const box = p.boxAt(0);
  p.x = e.lanePosition = box.x;
  p.z = box.z - 1.4;
  e.distance = 1.95;
  assert.equal(p.inKickArc(e), false);
  p.damageBox(0, 100);
  assert.equal(p.inKickArc(e), true);
});

test('drill locked lunge can miss after backing away or sidestepping', () => {
  for (const key of ['KeyS', 'KeyD']) {
    const { c, e, p } = frontRank(1);
    for (let i = 0; i < 80 && !e.chargeMs; i++) c.step(.01);
    assert.ok(e.chargeMs);
    const start = e.distance + p.z;
    p.key(key, true);
    for (let i = 0; i < 60 && e.chargeMs; i++) c.step(.01);
    assert.ok(Math.abs(e.distance + p.z - start + .7) < .01);
    assert.equal(c.hp, 100);
    assert.ok(e.recoveryMs);
  }
});

test('drill grab decays between independent taps, two per second fails and five wins', () => {
  const { c, e } = frontRank(1);
  e.attackIndex = 3;
  for (let i = 0; i < 160 && !c.canStruggle; i++) c.step(.01);
  assert.ok(c.canStruggle);
  for (let i = 0; i < 6; i++) {
    c.struggle();
    assert.equal(c.struggleProgress, 20);
    c.step(.5);
    assert.equal(c.struggleProgress, 0);
  }
  assert.equal(c.hp, 76);
  for (let i = 0; i < 8; i++) {
    assert.equal(c.struggle(), null);
    c.step(.2);
  }
  assert.equal(c.struggleProgress, 80);
  assert.equal(c.struggle()?.label, '挣脱');
  assert.equal(c.interaction?.kind, 'escape');
  assert.equal(c.grabbedByUid, null);
});

function incomingBlow(grab = false) {
  const fight = frontRank(1);
  const { e, c } = fight;
  e.attackIndex = grab ? 3 : 0;
  for (let i = 0; i < 100 && !e.chargeMs; i++) c.step(.01);
  assert.ok(e.tacticalAttack);
  assert.equal(!!e.tacticalAttack.isGrab, grab);
  return fight;
}

test('corridor grabs ignore both guards, invulnerability and lane evasion at contact, but miss a duck', () => {
  for (const knife of [0, 20]) {
    for (const crouch of [false, true]) {
      const { c, e, p } = incomingBlow(true);
      const windup = e.tacticalAttack!.windupMs!;
      c.knife = knife;
      while (e.chargeMs && e.chargeMs < windup - 180) c.step(.01);
      assert.equal(c.isEnemyInYellowWindow(e), false);
      assert.equal(c.meleeGlint(e), 0);
      c.triggerGuard();
      assert.ok(!e.defended);
      if (crouch) c.toggleCrouch();
      c.playerInvulnMs = 400;
      // Outside the locked lane, still inside actual arm's reach.
      p.x = .59;
      for (let i = 0; i < 25 && e.chargeMs; i++) c.step(.01);
      assert.equal(!!c.grabbedByUid, !crouch);
      assert.equal(c.stats.blocks + c.stats.parries + c.stats.dodges, 0);
      assert.equal(c.knife, knife);
    }
  }
  const { c, p, e } = incomingBlow(true);
  p.key('KeyS', true);
  for (let i = 0; i < 80 && e.chargeMs; i++) c.step(.01);
  assert.ok(!c.grabbedByUid && e.recoveryMs);
});

test('melee defense pays at contact, preserves low stamina parries and rejects unaffordable blocks', () => {
  for (const perfect of [false, true]) {
    for (const amount of [0, 4, 5, 10, 19, 20]) {
      const { c, e } = incomingBlow();
      const cost = perfect ? 5 : 20;
      const knife = c.knife;
      if (perfect) e.chargeMs = e.tacticalAttack!.windupMs! - 5;
      c.stamina = amount;
      c.triggerGuard();
      assert.equal(c.stamina, amount);
      assert.equal(c.tactical!.guardHeld, amount >= 5);
      // Put the attacker at the end of the lunge, within actual contact distance.
      e.distance = e.visualDistance = 1;
      e.chargeMs = e.tacticalAttack!.windupMs! - 5;
      const events = c.step(.01);
      const success = amount >= cost;
      assert.ok(events.some(ev => ev.kind === (success ? perfect ? 'parry' : 'block' : 'hurt')));
      assert.ok(Math.abs(c.stamina - (amount + .1 - (success ? cost : 0))) < .001);
      assert.equal(c.knife, knife - (success ? perfect ? 2 : 10 : 0));
      if (success && perfect) assert.ok(e.counterWindowMs);
      if (!success) assert.ok(c.hp < 100);
    }
  }
});

test('simultaneous marked axes recheck parry stamina and cannot spend the same five points twice', () => {
  const { c, e, player } = corridorFight();
  for (const id of ['first', 'second']) {
    c.incomingAxes.push({
      id, enemyUid: e.uid, startDist: 5, progress: .99, durationMs: 600,
      damage: 25, xOffset: 0, defended: null, tacticalAttack: createEnemyAttack(player, 'ranged', 0),
    });
  }
  c.stamina = 5;
  c.triggerGuard();
  assert.ok(c.incomingAxes.every(axe => axe.defended === 'perfect'));
  const events = c.step(.01);
  assert.equal(c.stats.parries, 1);
  assert.equal(events.find(ev => ev.kind === 'parry')?.staminaDelta, -5);
  assert.ok(c.hp < 100 && c.stamina >= 0 && c.stamina < 1);
  assert.match(c.meleeWarning, /防御失败/);
});

test('fists reduce melee and axe damage, log injuries, allow counter kicks and never repair the blade', () => {
  for (const axe of [false, true]) {
    for (const perfect of [false, true]) {
      const { c, e, player } = axe ? corridorFight() : incomingBlow();
      c.knife = 0;
      e.spec = { ...e.spec, damage: 25 };
      if (axe) {
        c.incomingAxes.push({
          id: 'axe', enemyUid: e.uid, startDist: 5, progress: 0, durationMs: 600,
          damage: 25, xOffset: 0, defended: null, tacticalAttack: createEnemyAttack(player, 'ranged', 0),
        });
      }
      const ms = axe ? 600 : e.tacticalAttack!.windupMs!;
      if (perfect) {
        for (let i = 0; i < ms - 120; i += 10) c.step(.01);
      }
      c.triggerGuard();
      assert.ok(player.guardHeld);
      if (perfect) c.releaseGuard();
      for (let i = 0; i < 100 && c.hp === 100; i++) c.step(.01);
      const chip = perfect ? 3 : 10;
      assert.equal(c.hp, 100 - chip);
      assert.equal(c.stats.damageTaken, chip);
      assert.equal(c.stats.injuries.at(-1)?.dmg, chip);
      assert.equal(c.stats.parries, Number(perfect));
      assert.equal(c.stats.blocks, Number(!perfect));
      assert.equal(c.knife, 0);
      if (perfect && !axe) assert.equal(c.getExecutionTarget()?.uid, e.uid);
    }
  }
});

test('a broken blade keeps held guard, limits punches and switches back after repair', () => {
  const { c, player } = incomingBlow();
  c.knife = 10;
  c.triggerGuard();
  for (let i = 0; i < 100 && c.knife; i++) c.step(.01);
  c.step(.01);
  assert.ok(c.unarmed && player.guardHeld);
  c.releaseGuard();
  assert.deepEqual(c.triggerQuickKnife('thrust'), []);
  assert.equal(c.triggerQuickKnife()[0]?.label, '拳击 −5');
  assert.deepEqual(c.triggerQuickKnife(), []);
  c.step(.5);
  assert.equal(c.triggerQuickKnife()[0]?.dmg, 5);
  c.elapsedMs += 500;
  c.knife = 12;
  assert.equal(c.unarmed, false);
  c.triggerQuickKnife();
  assert.equal(c.knife, 10);
});

test('dynamic front passes to the next living enemy on knockback, then clears on death', () => {
  const { c, p, e, player } = corridorFight(2);
  const next = c.enemies[1];
  next.distance = 3;
  assert.equal(c.frontEnemy?.uid, e.uid);
  p.push(e, 4.05);
  assert.equal(c.frontEnemy?.uid, next.uid);
  p.key('KeyW', true);
  for (let i = 0; i < 90; i++) p.advance(player, .01, next.distance - p.z);
  assert.ok(Math.abs(p.z - 1.45) < 1e-6);
  assert.ok(p.frontBlocked && p.frontFlash > 0);
  next.hp = 0;
  assert.equal(c.frontEnemy?.uid, e.uid);
  e.hp = 0;
  assert.equal(c.frontEnemy, undefined);
});

test('drill front line stops a dash even alongside prone enemies, updates immediately on death', () => {
  const { c, p, e } = corridorFight(2);
  e.proneMs = 2000;
  p.x = 1.3;
  p.key('KeyW', true);
  p.key('ShiftLeft', true);
  c.step(0.2);
  assert.equal(e.distance, 1.55);
  assert.equal(p.dodging, null);
  assert.ok(p.frontBlocked);
  assert.equal(c.getProneFinishTarget(), null);
  e.hp = 0;
  c.step(0.2);
  assert.ok(p.z > 0.48);
});

test('drill F needs facing and proximity, freezes world, applies kick and knife only at contact', () => {
  const { c, p, e } = corridorFight(2);
  const other = c.enemies[1];
  other.stunMs = 340;
  e.downMs = 1500;
  e.lanePosition = 0.65;
  assert.equal(c.getExecutionTarget(), null);
  e.lanePosition = 0;
  p.yaw = 42;
  assert.equal(c.getExecutionTarget(), null);
  p.yaw = 0;
  e.distance = 1.91;
  assert.equal(c.getExecutionTarget(), null);
  e.distance = 1.6;
  const hp = e.hp,
    knife = c.knife;
  c.incomingAxes.push({
    id: 'a',
    enemyUid: other.uid,
    startDist: 6,
    progress: 0.4,
    durationMs: 900,
    damage: 20,
    xOffset: 0,
    defended: null,
  });
  c.triggerExecute();
  c.step(0.18);
  assert.equal(e.hp, hp);
  c.triggerExecute();
  c.step(0.08);
  assert.equal(e.hp, hp - 56);
  c.step(0.3);
  assert.equal(other.stunMs, 340);
  assert.equal(c.elapsedMs, 0);
  assert.equal(c.incomingAxes[0].progress, 0.4);
  assert.equal(c.getProneFinishTarget(), null);
  c.incomingAxes = [];
  other.hp = 0;
  p.key('KeyW', true);
  c.step(1.1);
  p.release();
  assert.equal(c.getProneFinishTarget(), e);
  c.triggerExecute();
  c.step(0.35);
  assert.equal(c.knife, knife);
  c.step(0.15);
  assert.equal(c.knife, knife - 18);
  assert.equal(c.outcome, null);
  c.step(0.4);
  assert.equal(c.outcome, 'victory');
});

test('drill crouch, peek, axe interception and break persist across bays without piercing', () => {
  const { c, p, e, player } = corridorFight();
  e.restMs = 10000;
  e.distance = 5;
  const b = p.boxAt(0);
  p.z = b.z - b.half - 0.24;
  p.x = player.position = b.x;
  player.crouching = true;
  c.step(0.3);
  assert.equal(p.shelter?.bay, 0);
  assert.ok(1.56 - 0.47 * player.crouchProgress < b.height);
  const axe = (ty: number) =>
    c.incomingAxes.push({
      id: 'ax',
      enemyUid: e.uid,
      startDist: 5,
      progress: 0,
      durationMs: 300,
      damage: 20,
      xOffset: 0,
      defended: null,
      flight: { x: b.x, z: p.z + 5, y: 1.6, tx: b.x, tz: p.z, ty },
      tacticalAttack: createEnemyAttack(player, 'ranged', 0),
    });
  axe(0.8);
  c.step(0.31);
  assert.equal(p.integrity(0), 66);
  assert.equal(c.hp, 100);
  player.aiming = true;
  c.step(0.25);
  assert.ok(1.56 - 0.47 * player.crouchProgress > b.height);
  axe(b.height + 0.14);
  c.step(0.31);
  assert.equal(c.hp, 84);
  const hp = e.hp;
  c.triggerQuickKnife('light');
  c.elapsedMs += 300;
  c.triggerQuickKnife('light');
  assert.equal(p.integrity(0), 0);
  assert.equal(e.hp, hp);
  assert.equal(p.shelter, undefined);
  p.key('KeyW', true);
  p.advance(player, 3);
  p.release();
  assert.ok(p.z > b.z + 4);
  p.key('KeyS', true);
  p.advance(player, 3);
  assert.ok(!p.boxes.some((box) => box.bay === 0));
  assert.equal(p.solid(p.boxAt(0)), false);
});

test('drill melee destroys a shelter before damaging its occupant', () => {
  const { c, p, e, player } = corridorFight();
  const b = p.boxAt(0);
  p.z = b.z - b.half - 0.24;
  p.x = e.lanePosition = player.position = b.x;
  player.crouching = true;
  e.distance = e.visualDistance = 2.4;
  for (let i = 0; i < 600 && p.solid(b); i++) c.step(1 / 60);
  assert.equal(p.integrity(0), 0);
  assert.equal(c.hp, 100);
  assert.ok(e.recoveryMs);
  for (let i = 0; i < 300 && c.hp === 100; i++) c.step(1 / 60);
  assert.ok(c.hp < 100);
});

test('drill grab drains from latch until death and freezes combat during the QTE', () => {
  const { c, e } = corridorFight();
  e.attackIndex = 3;
  for (let i = 0; i < 150 && !c.interaction; i++) c.step(.016);
  assert.equal(c.interaction?.kind, 'grab');
  const elapsed = c.elapsedMs;
  c.step(.24);
  assert.equal(c.struggle(), null);
  assert.equal(c.struggleCount, 0);
  c.step(.519);
  assert.equal(c.hp, 100);
  c.step(.001);
  assert.equal(c.hp, 96);
  c.struggle();
  c.step(11.999);
  assert.equal(c.hp, 4);
  assert.equal(c.struggleProgress, 0);
  assert.equal(c.struggleCount, 1);
  assert.equal(c.interaction?.kind, 'grab');
  c.step(.001);
  assert.equal(c.outcome, 'defeated');
  assert.equal(c.hp, 0);
  assert.equal(c.elapsedMs, elapsed);
  assert.equal(c.interaction, undefined);
  assert.equal(c.grabbedByUid, null);
});

test('box corner and wall do not starve the only available squad attacker', () => {
  for (const x of [-1.61, -1.12, 2]) {
    const c = new FpsArenaEngine(createFpsRunCatalog(), {
      tacticalMovement: true,
      rng: () => 0.99,
      customWave: {
        key: 'drill',
        label: '侧墙',
        desc: '',
        enemies: [
          { spec: ENEMY_SPECS.infected, distance: 4 },
          { spec: ENEMY_SPECS.thrower, distance: 8.5 },
          { spec: ENEMY_SPECS.infected, distance: 5.5 },
        ],
      },
    });
    c.enableCorridor(42);
    const p = c.corridor!;
    p.x = x;
    p.key('KeyW', true);
    c.toggleCrouch();
    const actors = new Set<string>();
    for (let i = 0; i < 900; i++) {
      c.step(1 / 60);
      const winding = c.enemies.filter((e) => e.chargeMs > 0);
      if (winding[0]) actors.add(winding[0].uid);
      assert.ok(winding.length <= 1);
      assert.ok(c.livingEnemies.every((e) => e.distance >= (e.spec.ranged ? 1.55 : .88) - 1e-6));
    }
    assert.ok(actors.size >= 2);
    assert.ok(c.hp < 100);
    if (x === -1.61) assert.equal(p.integrity(0), 0);
  }
});

test('thrower seeks a box after the first throw and exposes itself before throwing again', () => {
  const { c, foe } = partsEncounter(ENEMY_SPECS.thrower);
  c.enableCorridor(42);
  let hidden = false,
    peeked = false;
  for (let i = 0; i < 800; i++) {
    c.step(1 / 60);
    if (foe.duck === 1 && foe.coverBay === 0) hidden = true;
    if (foe.chargeMs > 0) {
      assert.equal(foe.duck, 0);
      if (hidden) peeked = true;
    }
  }
  assert.ok(hidden && peeked);
});

test('barrel uses a two metre ground circle including lateral offset, with no distant effects', () => {
  const {c} = corridorFight(4);
  c.props.push({id:'oil', lane:1, kind:'barrel', distance:4, triggered:false});
  const [near, edge, side, rear] = c.enemies;
  for (const foe of c.enemies) {
    foe.lanePosition = 1.45;
    foe.distance = 4;
  }
  edge.distance = 6;
  side.lanePosition = -.56;
  side.shieldHp = 90;
  rear.distance = 6.01;
  const before = [side,rear].map(o => ({ ...o }));
  const hits = c.triggerProp('oil').filter(e => e.kind === 'aoe');
  assert.deepEqual(hits.map(h=>h.enemyUid),[near.uid,edge.uid]);
  assert.ok(near.burnTimer && edge.burnTimer && near.hp < edge.hp);
  assert.deepEqual([side,rear],before);
  assert.deepEqual(c.triggerProp('oil'),[]);
});

test('kick snapshots the path, applies one hit per bystander and preserves side splash', () => {
  const {c,e}=frontRank(4);
  const [,near,rear,side]=c.enemies;
  e.downMs=900;
  near.distance=near.visualDistance=1.92;
  near.lanePosition=.12;
  rear.distance=rear.visualDistance=3.15;
  rear.lanePosition=0;
  side.lanePosition=.75;
  c.triggerExecute();
  c.step(.219);
  assert.equal(c.stats.damageDealt,0);
  c.step(.002);
  assert.deepEqual(c.enemies.map(o=>o.hp),[40,96,96,105]);
  assert.equal(c.stats.damageDealt,143);
  assert.equal(c.interaction?.swept?.length,3);
  assert.equal(rear.visualDistance,3.15);
  c.step(.34);
  assert.equal(rear.visualDistance,rear.distance);
  assert.equal(c.stats.damageDealt,143);
});

test('a lethal kick collision caps damage and clears the fight after the animation', () => {
  const { c, e } = frontRank(2);
  const rear = c.enemies[1];
  rear.lanePosition = 0;
  rear.distance = rear.visualDistance = 3.2;
  rear.hp = 12;
  e.hp = 60;
  e.downMs = 900;
  c.triggerExecute();
  c.step(.23);
  assert.equal(c.stats.damageDealt, 72);
  assert.equal(c.livingEnemies.length, 0);
  assert.equal(c.outcome, null);
  c.step(.33);
  assert.equal(c.outcome, 'victory');
});

test('only a kicked body breaks the first crate, leaving the rear attacker protected', () => {
  const {c,e,p}=frontRank(2);
  const box=p.boxAt(0),rear=c.enemies[1];
  c.tactical!.position=p.x=e.lanePosition=rear.lanePosition=box.x;
  p.z=box.z-3;
  rear.distance=rear.visualDistance=4;
  p.push(e,4.1);
  assert.equal(p.integrity(0),100);
  e.distance=1.6;
  e.downMs=900;
  c.triggerExecute();
  c.step(.21);
  assert.equal(p.integrity(0),100);
  c.step(.02);
  assert.equal(p.integrity(0),0);
  assert.ok(!p.boxes.some(b=>b.bay===0));
  assert.equal(e.hp,40);
  assert.equal(rear.hp,120);
  assert.equal(rear.distance,4);
  assert.equal(c.stats.damageDealt,80);
});

test('kick never interrupts an off-path attacker in the second rank', () => {
  const {c,e} = frontRank(2);
  e.downMs = 900;
  const rear = c.enemies[1];
  rear.distance = rear.visualDistance = 2.2;
  rear.chargeMs = 150;
  const before = {...rear};
  c.triggerExecute();
  c.step(.24);
  assert.deepEqual(rear,before);
});

test('melee glint pulses once while defense remains available, throwers never flash', () => {
  const c = createEncounter();
  const e = c.enemies[0];
  const end = e.tacticalAttack!.windupMs!;
  for (const left of [300,260,200,140,80,10]) {
    e.chargeMs = end - left;
    assert.equal(c.meleeGlint(e) > 0, left === 200);
    assert.equal(c.isEnemyInYellowWindow(e), left <= 260);
  }
  const {c: ranged, foe} = partsEncounter();
  foe.chargeMs = foe.spec.windupMs - 200;
  assert.equal(ranged.meleeGlint(foe), 0);
});

test('corridor cuts hold distinct weapon silhouettes until the moving blade takes over', () => {
  const points = [0, 1].map(index => {
    const c = createEncounter(index);
    const e = c.enemies[0];
    const end = e.tacticalAttack!.windupMs!;
    const pose = () => enemyMotion(e, undefined, true).actionPose!;
    e.chargeMs = end - 200;
    const edge = liftedWeaponPoint('default', pose());
    assert.ok(edge && c.meleeGlint(e) > 0);
    e.chargeMs = end - CUT_HANDOFF_MS - 1;
    assert.ok(pose() < FOLLOW);
    e.chargeMs++;
    assert.ok(pose() >= FOLLOW);
    assert.equal(liftedWeaponPoint('default', pose()), undefined);
    return edge;
  });
  assert.ok(points[0].lx < points[1].lx);
  const grab = createEncounter(3).enemies[0];
  const arms = enemyMotion(grab, undefined, true).actionPose!;
  assert.ok(arms >= REACH && arms < LIFT);
  assert.equal(liftedWeaponPoint('default', arms), undefined);
});

test('grab and weapon windups separate early and the bent stagger has its own head anchor', () => {
  const cut = createEncounter(), grab = createEncounter(3);
  cut.step(.15);
  grab.step(.15);
  assert.ok(enemyMotion(cut.enemies[0]).actionPose! >= LIFT);
  const reach = enemyMotion(grab.enemies[0]).actionPose!;
  assert.ok(reach >= REACH && reach < LIFT);
  const { e } = corridorFight();
  e.recentHitPart = 'head';
  e.winceMs = 260;
  assert.equal(enemyMotion(e).pose, 2);
  assert.equal(enemyMotion(e).actionPose, undefined);
  e.downMs = 2400;
  e.staggerKind = 'face';
  const bend = enemyMotion(e).actionPose!;
  assert.ok(bend >= BEND && bend < REACH);
  for (const sheet of ['default','brute','latcher'] as const) {
    assert.ok(actionGeometry(sheet,bend).head[1] > actionGeometry(sheet,BEND).head[1] + 15);
  }
  e.downMs = 0;
  e.stunMs = 1000;
  assert.equal(enemyMotion(e).actionPose, undefined);
});

test('interaction rush precedes a short impulse at contact and respects reduced motion', () => {
  const { e } = corridorFight();
  for (const kind of ['kick', 'finish'] as const) {
    const contact = kind === 'kick' ? 220 : 410;
    const action = {kind,foe:e,start:1.6,ms:contact-60,duration:kind === 'kick' ? 550 : 850};
    const rush = strikeMotion(action);
    assert.ok(rush.zoom > 1 && rush.rush > 0 && !rush.y);
    action.ms = contact;
    assert.ok(Math.abs(strikeMotion(action).y) >= 8);
    assert.deepEqual(strikeMotion(action,true),strikeMotion(undefined));
    action.ms = action.duration;
    assert.equal(strikeMotion(action).zoom,1);
    assert.equal(Math.abs(strikeMotion(action).y),0);
  }
});

test('knife thrust hits only the central foe, spends once and respects recovery', () => {
  const { c } = frontRank(3);
  const before = c.knife;
  for (const e of c.enemies) e.chargeMs = 50;
  const events = c.triggerQuickKnife();
  assert.deepEqual(events.map(ev=>ev.dmg), [14]);
  assert.equal(new Set(events.map(ev=>ev.enemyUid)).size,1);
  assert.equal(c.knife, before-2);
  assert.equal(c.stats.interrupts,1);
  assert.equal(c.stats.damageDealt,14);
  assert.equal(c.enemies[1].chargeMs,50);
  assert.equal(events[0].meleeStopMs,100);
  assert.equal(c.triggerQuickKnife('thrust').length,0);
  c.elapsedMs += 300;
  assert.equal(c.triggerQuickKnife('thrust').length,1);
});

test('yaw, tip distance and depleted guard respect contact geometry', () => {
  const {c,p,e} = corridorFight();
  p.yaw = 45;
  e.lanePosition = -1.6;
  assert.equal(c.triggerQuickKnife()[0].kind,'safe');
  assert.equal(c.knife,100);
  p.yaw = 0;
  e.lanePosition = 0;
  e.distance = 1.42;
  c.elapsedMs += 300;
  assert.equal(c.triggerQuickKnife()[0].dmg,16);
  c.elapsedMs += 300;
  c.knife = 0;
  e.distance = 1.55;
  assert.equal(c.triggerQuickKnife()[0].dmg,5);
});

test('parry HUD window and engine contact window share one source of truth', () => {
  const combat = createEncounter(0);
  const foe = combat.enemies[0];
  const windup = attackWindupMs(foe);
  const perfect = combat.enemyPerfectWindowMs(foe);
  assert.ok(perfect > 185, 'tactical parry window must be the equipped melee parry window');

  foe.chargeMs = windup - perfect - 1;
  assert.equal(combat.isEnemyInYellowWindow(foe), false);
  assert.equal(combat.meleeGlint(foe), 0);

  foe.chargeMs = windup - perfect + 1;
  assert.equal(combat.isEnemyInYellowWindow(foe), true);
  assert.ok(combat.meleeGlint(foe) > 0, 'glint must open with the actual parry window');

  const legacy = new Re4ArenaEngine(createFpsRunCatalog(), 'near', 'rpd_case');
  const attackFoe = legacy.enemies[0];
  assert.equal(legacy.enemyPerfectWindowMs(attackFoe), 185);
  assert.equal(legacy.enemyPerfectWindowMs({ ...attackFoe, spec: PART_DRILL_THROWER }), 350);

  const view = readFileSync(new URL(
    '../packages/modules/depth-combat/components/fps/fps-stage-helpers.ts', import.meta.url), 'utf8');
  assert.equal(view.split('perfectMs: engine.enemyPerfectWindowMs(e)').length - 1, 2);
  assert.ok(view.includes('windupMs: attackWindupMs(e)'));
  assert.ok(!view.includes('e.spec.ranged ? 350 : 185'));
});
