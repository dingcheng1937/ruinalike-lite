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
  computeEffectiveSpread,
  createFpsAimState,
  getAimScreenPos,
  stepFpsAim,
} from '../packages/modules/depth-combat/engine/fps-ballistics.ts';
import {
  FPS_JUICE_PRESETS,
  resolveRe4WeaponSpec,
} from '../packages/modules/depth-combat/engine/fps-weapons.ts';

test('RE4R enemy attack syntax uses slash, heavy cleave, grab, and high flying axe', () => {
  const player = new TacticalPlayer();
  const slash = createEnemyAttack(player, 'melee', 0);
  const cleave = createEnemyAttack(player, 'melee', 1);
  const grab = createEnemyAttack(player, 'melee', 2);
  const axe = createEnemyAttack(player, 'ranged', 0);

  assert.equal(slash.name, '挥砍');
  assert.equal(slash.height, 'mid');
  assert.equal(cleave.name, '重劈');
  assert.equal(grab.name, '扑抓');
  assert.equal(grab.height, 'high');
  assert.equal(grab.isGrab, true);
  assert.equal(axe.name, '飞斧');
  assert.equal(axe.height, 'high');
  // No fighting-game crouch low-sweep penalty multiplier
  assert.equal(player.damageMultiplier(slash), 1);
  assert.equal(player.damageMultiplier(grab), 1);
});

test('crouch has physical height and evades high grabs/axes without low penalty', () => {
  const player = new TacticalPlayer();
  const high = player.lockAttack(2.6, 'high', '扑抓');
  player.toggleCrouch();
  player.step(0.07);
  assert.equal(player.avoid(high), 'hit');
  player.step(0.2);
  assert.equal(player.avoid(high), 'crouch');
  assert.equal(player.avoid(player.lockAttack(2.6, 'high')), 'safe');
  player.toggleCrouch();
  player.step(0.25);
  assert.equal(player.crouchProgress, 0);
});

function createEncounter(attackIndex = 0) {
  const enemy = ENEMY_SPECS.infected;
  const combat = new FpsArenaEngine(createFpsRunCatalog(), {
    tacticalMovement: true,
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

test('sidestep evade and crouch evade work without stamina bar blocking defense', () => {
  const dodge = createEncounter(0);
  assert.equal(dodge.enemies[0].tacticalAttack?.center, 0);
  assert.ok(dodge.shiftLane(1));
  const events = dodge.step(1.2);
  assert.ok(events.some((e) => e.kind === 'dodge'));
  assert.equal(dodge.hp, 100);
  assert.equal(dodge.buildBattleReport().reactionSide.dodges, 1);

  const crouch = createEncounter(2);
  assert.equal(crouch.enemies[0].tacticalAttack?.height, 'high');
  assert.ok(crouch.toggleCrouch());
  assert.ok(crouch.step(1.2).some((e) => e.kind === 'crouch_evade'));
  assert.equal(crouch.hp, 100);
});

test('RE4R knife parry costs 1 durability and puts non-elite into immediate kick stagger; block costs 6; grabs bypass passive block', () => {
  // Perfect parry on non-elite -> 1 knife cost, instant stagger (downMs > 0)
  const parry = createEncounter(0);
  const startKnife = parry.knife;
  parry.step(0.92);
  assert.ok(parry.isEnemyInYellowWindow(parry.enemies[0]));
  parry.triggerGuard();
  parry.releaseGuard();
  const parryEv = parry.step(0.25).find((e) => e.kind === 'parry');
  assert.ok(parryEv);
  assert.equal(parry.hp, 100);
  assert.equal(parry.knife, startKnife - 1);
  assert.ok(parry.enemies[0].downMs > 0);
  assert.ok(parry.getExecutionTarget());

  // Passive early guard -> 6 knife cost + chip damage
  const block = createEncounter(0);
  const bkStart = block.knife;
  block.triggerGuard();
  assert.ok(block.step(1.2).some((e) => e.kind === 'block'));
  assert.equal(block.knife, bkStart - 6);
  assert.ok(block.hp > 100 - ENEMY_SPECS.infected.damage && block.hp < 100);

  // Passive guard does NOT block a grab
  const grab = createEncounter(2);
  assert.equal(grab.enemies[0].tacticalAttack?.isGrab, true);
  grab.triggerGuard();
  const grabEv = grab.step(1.2).find((e) => e.kind === 'hurt');
  assert.ok(grabEv);
  assert.equal(grab.hp, 100 - ENEMY_SPECS.infected.damage);

  // Zero knife durability blocks guarding entirely
  const broken = createEncounter(0);
  broken.knife = 0;
  const brokenEv = broken.triggerGuard();
  assert.equal(brokenEv?.label, '短刀已损毁');
});

test('focused RE4R handgun shot staggers in 1 head or leg hit; unfocused takes more', () => {
  const focusedHead = createEncounter(0);
  const foe1 = focusedHead.enemies[0];
  focusedHead.fireWeapon(
    focusedHead.activeSpecs.sls_pistol,
    [{ enemyUid: foe1.uid, part: 'head' }],
    { consumeResource: false, focused: true },
  );
  assert.ok(foe1.downMs > 0, 'focused headshot must immediately stagger infected');

  const unfocusedHead = createEncounter(0);
  const foe2 = unfocusedHead.enemies[0];
  unfocusedHead.fireWeapon(
    unfocusedHead.activeSpecs.sls_pistol,
    [{ enemyUid: foe2.uid, part: 'head' }],
    { consumeResource: false, focused: false },
  );
  assert.equal(foe2.downMs, 0, 'unfocused single headshot should not instant-stagger');

  const focusedLeg = createEncounter(0);
  const foe3 = focusedLeg.enemies[0];
  focusedLeg.fireWeapon(
    focusedLeg.activeSpecs.sls_pistol,
    [{ enemyUid: foe3.uid, part: 'legs' }],
    { consumeResource: false, focused: true },
  );
  assert.ok(foe3.downMs > 0, 'focused leg shot must immediately kneel infected');
});

test('free RE4R roundhouse kick spends 0 knife durability and bowls back nearby enemies', () => {
  const c = new FpsArenaEngine(createFpsRunCatalog(), {
    tacticalMovement: true,
    customWave: {
      key: 'kick',
      label: 'kick',
      desc: '',
      enemies: [
        { spec: ENEMY_SPECS.infected, distance: 2.2 },
        { spec: ENEMY_SPECS.infected, distance: 3.4 },
      ],
    },
  });
  const e1 = c.enemies[0];
  const e2 = c.enemies[1];
  e1.downMs = 2500;
  e1.chargeMs = 0;
  e2.chargeMs = 300;
  const startKnife = c.knife;
  const startHp2 = e2.hp;

  const ev = c.triggerExecute();
  assert.ok(ev && ev.label.includes('回旋踢'));
  assert.equal(c.knife, startKnife, 'RE4R kick must be free (0 knife cost)');
  assert.ok(e1.distance >= 4.7);
  assert.ok(e2.hp < startHp2, 'nearby enemy must take bowling impact damage');
  assert.ok(e2.stunMs >= 1200, 'nearby enemy must be stunned');
  assert.equal(e2.chargeMs, 0, 'nearby enemy windup must be interrupted');
});

test('quick knife interrupts windup and finishes staggered foes; backstep adds depth with cooldown', () => {
  const c = createEncounter(0);
  const foe = c.enemies[0];
  const startKnife = c.knife;
  const evs = c.triggerQuickKnife();
  assert.ok(evs.some((e) => e.isQuickKnife));
  assert.equal(c.knife, startKnife - 3);
  assert.equal(foe.chargeMs, 0);
  assert.ok(foe.distance > foe.spec.range);

  // Backstep pushes enemies back and starts cooldown
  const dBefore = foe.distance;
  const backEv = c.triggerBackstep();
  assert.ok(backEv);
  assert.ok(foe.distance > dBefore + 1.0);
  assert.equal(c.triggerBackstep(), null);
  c.step(1.4);
  assert.ok(c.triggerBackstep());
});

test('true recoil lifts aim screen coordinates and crouch improves stability', () => {
  const weapon = resolveRe4WeaponSpec('sls_pistol');
  const viewport = { width: 1280, height: 720, worldW: 1280, worldH: 720, baseScale: 1 };
  const input = { mouseX: 640, mouseY: 360, mouseDown: false, rmbActive: false, shiftDown: false };

  const aim = createFpsAimState();
  const basePos = getAimScreenPos(input, aim);
  applyRecoilImpulse(aim, weapon, FPS_JUICE_PRESETS.tactical, () => 0.5);
  const kickPos = getAimScreenPos(input, aim);
  assert.ok(kickPos.y < basePos.y, 'recoil must lift the live reticle upward');

  const standAim = createFpsAimState();
  const crouchAim = createFpsAimState();
  crouchAim.crouchProgress = 1;
  assert.ok(
    computeEffectiveSpread(weapon, crouchAim, FPS_JUICE_PRESETS.tactical) <
      computeEffectiveSpread(weapon, standAim, FPS_JUICE_PRESETS.tactical),
  );

  const reloadAim = createFpsAimState();
  reloadAim.reloading = true;
  reloadAim.reloadTimer = 0.8;
  reloadAim.reloadDuration = 1.15;
  stepFpsAim(reloadAim, weapon, FPS_JUICE_PRESETS.tactical, input, 0.3, viewport, { pauseReload: true });
  assert.equal(reloadAim.reloadTimer, 0.8);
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
  assert.ok(views[3].y > 720 && views[3].height > 720);
  assert.equal(strikeDepth(1.6, 0.6), 1.6);
  assert.equal(strikeDepth(1.6, 0, 1), strikeDepth(1.6, 1));
});

test('windup pistol body shot only nudges back 0.10m while hand interrupts and idle keeps 0.45m', () => {
  const windup = createEncounter(0);
  const foe = windup.enemies[0];
  const d0 = foe.distance;
  windup.fireWeapon(
    windup.activeSpecs.sls_pistol,
    [{ enemyUid: foe.uid, part: 'body' }],
    { consumeResource: false },
  );
  assert.ok(Math.abs(foe.distance - (d0 + 0.1)) < 1e-6);

  const idle = createEncounter(0);
  const idleFoe = idle.enemies[0];
  idleFoe.chargeMs = 0;
  const idleD0 = idleFoe.distance;
  idle.fireWeapon(
    idle.activeSpecs.sls_pistol,
    [{ enemyUid: idleFoe.uid, part: 'body' }],
    { consumeResource: false },
  );
  assert.ok(Math.abs(idleFoe.distance - (idleD0 + 0.45)) < 1e-6);

  const handInterrupt = createEncounter(0);
  const handFoe = handInterrupt.enemies[0];
  handFoe.spec = ENEMY_SPECS.thrower;
  handFoe.chargeMs = 200;
  handInterrupt.fireWeapon(
    handInterrupt.activeSpecs.sls_pistol,
    [{ enemyUid: handFoe.uid, part: 'hand' }],
    { consumeResource: false },
  );
  assert.equal(handFoe.chargeMs, 0);
  assert.equal(handInterrupt.stats.interrupts, 1);
});

test('tactical ADS stays active while focus and charged attacks are suspended', () => {
  const state = createFpsAimState();
  state.adsProgress = 1;
  state.focusProgress = 1;
  state.railCharge = 0.9;
  const weapon = resolveRe4WeaponSpec('sls_pistol');
  const input = { mouseX: 640, mouseY: 360, mouseDown: false, rmbActive: false, shiftDown: false };
  const viewport = { width: 1280, height: 720, worldW: 1280, worldH: 720, baseScale: 1 };
  const focusedSpread = computeEffectiveSpread(weapon, state, FPS_JUICE_PRESETS.tactical);
  const result = stepFpsAim(state, weapon, FPS_JUICE_PRESETS.tactical, input, 0.1, viewport, {
    aimActive: true,
    suspendFocus: true,
  });
  assert.equal(state.adsProgress, 1);
  assert.equal(state.focusProgress, 0);
  assert.equal(state.railCharge, 0);
  assert.equal(result.firedRailCharge, 0);
  assert.ok(computeEffectiveSpread(weapon, state, FPS_JUICE_PRESETS.tactical) > focusedSpread);
  stepFpsAim(state, weapon, FPS_JUICE_PRESETS.tactical, input, 0.1, viewport, { aimActive: true });
  assert.equal(state.adsProgress, 1);
  assert.ok(state.focusProgress > 0);
});
