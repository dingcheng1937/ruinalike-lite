import assert from 'node:assert/strict';
import test from 'node:test';
import { TacticalPlayer, createEnemyAttack } from '../packages/combat-core/tactical.ts';
import { projectTacticalEnemy, strikeDepth } from '../packages/combat-space/tactical-projection.ts';
import {
  ENEMY_SPECS,
  FpsArenaEngine,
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

function createEncounter(attackIndex = 0, rng: () => number = () => 0.99) {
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

test('knife parry (-2, instant stagger) vs passive guard (-10, 0 HP damage, recovery) vs grab escape (-20)', () => {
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

  // Grab bypasses passive block -> latches -> escape costs 20 knife
  const grab = createEncounter(3);
  assert.equal(grab.enemies[0].tacticalAttack?.isGrab, true);
  grab.triggerGuard();
  grab.step(0.85);
  assert.equal(grab.grabbedByUid, grab.enemies[0].uid);
  const knifeBeforeEsc = grab.knife;
  const escEv = grab.triggerGrabEscape();
  assert.ok(escEv && escEv.label.includes('脱困'));
  assert.equal(grab.grabbedByUid, null);
  assert.equal(grab.knife, knifeBeforeEsc - 20);
  assert.equal(grab.hp, 100);

  // Without durability, player takes full grab damage when timer expires
  const noKnifeGrab = createEncounter(3);
  noKnifeGrab.knife = 5;
  noKnifeGrab.step(0.85);
  assert.ok(noKnifeGrab.grabbedByUid);
  assert.equal(noKnifeGrab.triggerGrabEscape()?.label, '刀耐久不足，无法脱困');
  noKnifeGrab.step(1.5);
  assert.equal(noKnifeGrab.grabbedByUid, null);
  assert.equal(noKnifeGrab.hp, 74);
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

  f.distance = 2.0;
  f.recoveryMs = 500;
  const thrustEv = c.triggerQuickKnife('thrust');
  assert.equal(thrustEv[0].dmg, Math.round(38 * 1.35));
  assert.equal(c.knife, k0 - 6);
  assert.ok(f.hp < hp0 - 50);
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

test('close-range perspective keeps growing and strike depth peaks on contact', () => {
  const views = [4, 3, 2, 1.6, strikeDepth(1.6, 1)].map((z) => projectTacticalEnemy(0, z, 1280, 720));
  for (let i = 1; i < views.length; i++) {
    assert.ok(views[i].height > views[i - 1].height);
    assert.ok(views[i].y > views[i - 1].y);
  }
  assert.equal(strikeDepth(1.6, 0.6), 1.6);
  assert.equal(strikeDepth(1.6, 0, 1), strikeDepth(1.6, 1));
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
