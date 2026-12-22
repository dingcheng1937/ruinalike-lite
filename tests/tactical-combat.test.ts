import assert from 'node:assert/strict';
import test from 'node:test';
import { TacticalPlayer, TACTICAL_LANES } from '../packages/combat-core/tactical.ts';
import { projectTacticalEnemy } from '../packages/combat-space/tactical-projection.ts';
import {
  ENEMY_SPECS,
  FpsArenaEngine,
} from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import { createFpsRunCatalog } from '../packages/modules/depth-combat/engine/fps-run-catalog.ts';
import {
  computeEffectiveSpread,
  createFpsAimState,
  stepFpsAim,
} from '../packages/modules/depth-combat/engine/fps-ballistics.ts';
import {
  FPS_JUICE_PRESETS,
  resolveRe4WeaponSpec,
} from '../packages/modules/depth-combat/engine/fps-weapons.ts';

test('tactical lanes use the actual continuous body position, with no gap between covered lanes', () => {
  const player = new TacticalPlayer();
  const single = player.lockAttack([0], 'mid');
  const all = player.lockAttack(TACTICAL_LANES, 'mid');
  assert.ok(player.shift(1));
  player.step(0.1);
  assert.ok(player.moving);
  assert.equal(player.avoid(single), 'hit');
  assert.equal(player.avoid(all), 'hit');
  player.step(0.15);
  assert.equal(player.position, 1);
  assert.equal(player.avoid(single), 'dodge');
  assert.equal(player.avoid(all), 'hit');
  assert.equal(player.shift(1), false);
  const safe = player.lockAttack([-1], 'mid');
  assert.equal(player.avoid(safe), 'safe');
});

test('crouch has physical height and an effective window, with low attack vulnerability', () => {
  const player = new TacticalPlayer();
  const high = player.lockAttack(TACTICAL_LANES, 'high');
  const low = player.lockAttack(TACTICAL_LANES, 'low');
  player.toggleCrouch();
  player.step(0.07);
  assert.equal(player.avoid(high), 'hit');
  player.step(0.2);
  assert.equal(player.avoid(high), 'crouch');
  assert.equal(player.avoid(low), 'hit');
  assert.equal(player.damageMultiplier(low), 1.3);
  assert.equal(player.avoid(player.lockAttack(TACTICAL_LANES, 'high')), 'safe');
  player.toggleCrouch();
  player.step(0.25);
  assert.equal(player.damageMultiplier(low), 1);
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
  combat.step(0.01);
  return combat;
}

test('actual arena attacks lock lanes, report evasion and apply low-sweep damage', () => {
  const dodge = createEncounter();
  assert.deepEqual(dodge.enemies[0].tacticalAttack?.lanes, [0]);
  assert.ok(dodge.shiftLane(1));
  const events = dodge.step(1.2);
  assert.ok(events.some((e) => e.kind === 'dodge'));
  assert.equal(dodge.hp, 100);
  assert.equal(dodge.buildBattleReport().reactionSide.dodges, 1);

  const crouch = createEncounter(1);
  assert.equal(crouch.enemies[0].tacticalAttack?.height, 'high');
  assert.ok(crouch.toggleCrouch());
  assert.ok(crouch.step(1.2).some((e) => e.kind === 'crouch_evade'));
  assert.equal(crouch.hp, 100);

  const low = createEncounter(2);
  low.toggleCrouch();
  low.step(1.2);
  assert.equal(low.hp, 100 - Math.ceil(ENEMY_SPECS.infected.damage * 1.3));
});

test('a timed parry and held guard are available with tactical movement', () => {
  const c = createEncounter();
  c.step(0.95);
  assert.ok(c.isEnemyInYellowWindow(c.enemies[0]));
  c.triggerGuard();
  c.releaseGuard();
  assert.ok(c.step(0.2).some((e) => e.kind === 'parry'));
  assert.equal(c.hp, 100);
  const early = createEncounter();
  early.triggerGuard();
  assert.ok(early.step(1.2).some((e) => e.kind === 'block'));
  assert.ok(early.hp > 100 - ENEMY_SPECS.infected.damage && early.hp < 100);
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

test('stable tactical lanes project symmetrically and distant enemies shrink', () => {
  const left = projectTacticalEnemy(-1, 4, 1280, 720);
  const right = projectTacticalEnemy(1, 4, 1280, 720);
  const far = projectTacticalEnemy(-1, 10, 1280, 720);
  assert.equal(left.x + right.x, 1280);
  assert.ok(far.height < left.height);
  assert.ok(far.y < left.y);
  assert.ok(left.x < far.x && far.x < 640);
});
