import assert from 'node:assert/strict';
import { Duel } from '../packages/modules/depth-combat/engine/duel.ts';
import fs from 'node:fs';
import { test } from 'node:test';
import yaml from 'yaml';
import { CombatLabDebugEventSchema } from '../packages/schema/combat-lab.ts';
import { DepthCombatCatalogSchema } from '../packages/schema/combat.ts';
import type { HeadlessModuleContext } from '../packages/core/engine/module-hooks.ts';
import type { GameBundle } from '../packages/core/engine/types.ts';
import {
  DEPTH_COMBAT_MODULE_ID,
  depthCombatHooks,
  getCombatPersistentState,
  type DepthCombatRequest,
} from '../packages/modules/depth-combat/hooks.ts';
import { getCombatAnimationState } from '../packages/modules/depth-combat/engine/animation.ts';
import { MELEE_CONTACT_PHASE } from '../packages/modules/depth-combat/engine/attack-motion.ts';
import {
  findFrameCollision,
  isFrameOccluded,
  rayHitsWall,
  resolveFrameHit,
  sampleAlpha,
} from '../packages/modules/depth-combat/engine/collision.ts';
import { resolveCombatPose } from '../packages/modules/depth-combat/engine/pose.ts';
import { buildCombatDebugOverlay } from '../packages/modules/depth-combat/engine/debug-overlay.ts';
import {
  buildWeaponSpec,
  canParryTarget,
  closestEnemyDepth,
  currentSpreadRadiusPx,
  effectiveFocusTimeSec,
  inMeleeReach,
  reserveSlot,
} from '../packages/modules/depth-combat/engine/rules.ts';
import { DepthCombatEngine } from '../packages/modules/depth-combat/engine/combat-engine.ts';
import { ShoulderAim } from '../packages/modules/depth-combat/engine/shoulder-aim.ts';
import {
  DEFAULT_ENEMY_ARCHETYPES,
  DEFAULT_WEAPONS,
  getDepthTier,
  getEnemyScreenRect,
  getPartScreenRect,
  getPerspectiveScale,
  MELEE_SPEC,
} from '../packages/modules/depth-combat/engine/config.ts';
import { computeViewTransform } from '../packages/modules/depth-combat/renderer/view-transform.ts';
import { projectCameraLocalToScreen } from '../packages/modules/depth-combat/renderer/corridor-projection.ts';
import {
  groundAnchorY,
  screenRayToWorld,
  screenRectToCameraLocal,
  shoulderProjectRect,
  tacticalGroundAnchorY,
  worldToScreen,
} from '../packages/modules/depth-combat/engine/projection.ts';
import {
  parseCombatCollisionCatalog,
  parseCombatLabCatalog,
  parseCombatLabScenes,
  presetToEngineOptions,
  resolveCombatLabPreset,
} from '../tools/combat-lab/load-presets.ts';

test('DepthCombat geometry computes monotonic perspective scale and depth tiers', () => {
  assert.equal(getDepthTier(20), 'CLOSE');
  assert.equal(getDepthTier(45), 'MID');
  assert.equal(getDepthTier(80), 'FAR');
  assert.ok(getPerspectiveScale(10) > getPerspectiveScale(50));
  assert.ok(getPerspectiveScale(50) > getPerspectiveScale(95));
});

test('DepthCombat headshot poise break enables [E] melee AoE execution with invulnerability', () => {
  const engine = new DepthCombatEngine({
    wave: [
      { archetypeId: 'infected', slot: 2, depth: 36 },
      { archetypeId: 'infected', slot: 1, depth: 20 },
    ],
    seed: 'test-melee-seed',
  });

  const target = engine.enemies[0];
  const arch = DEFAULT_ENEMY_ARCHETYPES.infected;
  const eRect = getEnemyScreenRect(target, arch);
  const headRect = getPartScreenRect(eRect, arch.hitboxes!.HEAD, target.depth, 'HEAD');

  engine.setMousePos(headRect.x + headRect.w * 0.5, headRect.y + headRect.h * 0.5);
  engine.setAimHeld(true);
  // Hold aim for >0.55s so focus reaches 1.0 (tight 2.5px spread hits dead center)
  for (let i = 0; i < 12; i++) engine.update(0.05);
  assert.ok(engine.player.focus >= 0.99);

  engine.pressFire();
  assert.equal(target.lastHitPart, 'HEAD');
  assert.ok(target.lastHitTimer > 0 && engine.hitMarker > 0);
  assert.ok(engine.effects.some(effect => effect.text?.includes('爆头')));
  assert.ok(target.stateTimer > 0);
  for (let i = 0; i < 6; i++) engine.update(0.05);
  assert.ok(
    target.state === 'STAGGER_HEAD' || target.state === 'DEAD',
    `expected headshot stagger/kill, got ${target.state}`,
  );
  assert.ok(engine.getMeleeCandidate());

  engine.pressMelee();
  assert.equal(engine.player.state, 'MELEE_EXECUTION');
  assert.ok(engine.player.invulnTimer > 0);
  for (let i = 0; i < 15; i++) engine.update(0.05);
  assert.equal(engine.stats.meleeExecutions, 1);
  assert.ok(engine.enemies[1].depth >= 40, 'CLOSE neighbor should be knocked back by melee AoE');
});

test('DepthCombat perfect parry staggers enemy for 5 knife durability vs 18 for held block', () => {
  const engine = new DepthCombatEngine({
    wave: [{ archetypeId: 'infected', slot: 2, depth: 18 }],
    seed: 'test-parry-seed',
  });

  // Advance until enemy enters PARRY_WINDOW
  for (let i = 0; i < 40; i++) {
    engine.update(0.05);
    if (engine.enemies[0].state === 'PARRY_WINDOW') break;
  }
  assert.equal(engine.enemies[0].state, 'PARRY_WINDOW');

  engine.pressGuard();
  assert.equal(engine.enemies[0].state, 'STAGGER_PARRIED');
  assert.equal(engine.player.knifeDurability, 95);
  assert.equal(engine.stats.parries, 1);
});

test('Attack Token prevents two CLOSE melee enemies from winding up simultaneously', () => {
  const engine = new DepthCombatEngine({
    wave: [
      { archetypeId: 'infected', slot: 1, depth: 18 },
      { archetypeId: 'infected', slot: 3, depth: 18 },
    ],
    seed: 'test-token-seed',
  });

  for (let i = 0; i < 30; i++) {
    engine.update(0.05);
    const activeAttackers = engine.enemies.filter((e) =>
      ['WINDUP', 'PARRY_WINDOW', 'ATTACK_ACTIVE'].includes(e.state),
    );
    assert.ok(
      activeAttackers.length <= 1,
      `Attack Token violated: ${activeAttackers.length} simultaneous melee attackers`,
    );
  }
});

test('Q+W 180 turn evacuates safely and preserves partial enemy damage on re-entry', () => {
  const engine = new DepthCombatEngine({
    wave: [
      { archetypeId: 'brute', slot: 2, depth: 82 },
      { archetypeId: 'infected', slot: 1, depth: 75 },
    ],
    seed: 'test-evac-seed',
  });

  // Damage brute before turning
  const brute = engine.enemies[0];
  const rect = getEnemyScreenRect(brute, DEFAULT_ENEMY_ARCHETYPES.brute);
  const head = getPartScreenRect(rect, DEFAULT_ENEMY_ARCHETYPES.brute.hitboxes!.HEAD, brute.depth, 'HEAD');
  engine.setMousePos(head.x + head.w * 0.5, head.y + head.h * 0.5);
  engine.setAimHeld(true);
  for (let i = 0; i < 12; i++) engine.update(0.05);
  engine.pressFire();
  engine.setAimHeld(false);
  for (let i = 0; i < 6; i++) engine.update(0.05);
  assert.ok(brute.hp < brute.maxHp);
  const damagedHp = brute.hp;

  // Turn 180 and hold W for 3.0s
  engine.pressTurn180();
  for (let i = 0; i < 8; i++) engine.update(0.05);
  assert.equal(engine.player.facing, 'BACK');

  engine.setRetreatHeld(true);
  for (let i = 0; i < 65; i++) engine.update(0.05);
  assert.equal(engine.matchStatus, 'EVACUATED');

  const res = engine.exportResult();
  assert.equal(res.outcome, 'evacuated');
  assert.equal(res.remainingEnemies[0].hp, damagedHp);

  // Re-engage using remainingEnemies snapshot
  const reenter = new DepthCombatEngine({
    enemiesSnapshot: res.remainingEnemies,
    runState: { hp: res.nextHp, maxHp: 100, knifeDurability: res.nextKnifeDurability, ammo: res.nextAmmo },
  });
  assert.equal(reenter.enemies[0].hp, damagedHp);
});

test('Case weaponMods shorten reload/focus time and in-combat heal updates inventoryDelta', () => {
  const modded = new DepthCombatEngine({
    wave: [{ archetypeId: 'infected', slot: 2, depth: 70 }],
    weaponMods: {
      pistol: {
        focusTimeMult: 0.5,
        spreadMult: 0.6,
        reloadTimeMult: 0.5,
        magBonus: 4,
        dmgMult: 1.25,
        activeLabels: ['激光瞄具'],
      },
    },
    medicalItems: [{ id: 'first_aid_spray', name: '急救喷雾', healAmount: 60, count: 1 }],
    runState: {
      hp: 40,
      maxHp: 100,
      knifeDurability: 100,
      ammo: { pistol: { mag: 10, reserve: 20 }, shotgun: { mag: 6, reserve: 6 } },
    },
  });

  assert.equal(modded.getWeaponSpec('pistol').magSize, 14);
  assert.ok(modded.getEffectiveFocusTimeSec() < 0.3);
  assert.equal(modded.useMedicalItem('first_aid_spray'), true);
  assert.equal(modded.player.hp, 100);
  assert.equal(modded.exportResult().inventoryDelta.first_aid_spray, -1);
});

test('combat input merges aim sources and clears held and queued actions on blur', async () => {
  const { combatControls } = await import('../packages/modules/depth-combat/engine/controls.ts');
  const e = new DepthCombatEngine({wave: [{ archetypeId: 'infected', slot: 2, depth: 50 }]});
  const controls = combatControls(() => e);
  controls.aim('mouse', true);
  controls.key('ShiftRight', true);
  controls.aim('mouse', false);
  assert.ok(e.input.aimHeld);
  e.pressFire();
  controls.key('KeyF', true);
  controls.key('KeyF', false);
  assert.equal(e.input.bufferedAction, null);
  controls.key('KeyW', true);
  controls.reset();
  assert.ok(!e.input.aimHeld && !e.input.guardHeld && !e.input.retreatHeld);
});

test('all accessibility palettes preserve contrast and safe danger cues', async () => {
  const {combatPalette} = await import('../packages/modules/depth-combat/renderer/palette.ts');
  for (const high of [false, true]) for (const safe of [false,true]) {
    const p = combatPalette(high,safe);
    assert.equal(p.danger, safe ? '#e69f00' : '#ef4444');
    assert.notEqual(p.sky, combatPalette(!high,safe).sky);
    assert.notEqual(p.healthy,p.danger);
  }
});

test('rail intro shoots corridor crate for ammo then transitions to COMBAT_LOCK', () => {
  const engine = new DepthCombatEngine({
    seed: 'rail-test',
    railIntro: {
      durationSec: 2.0,
      prompt: '走廊推进',
      targets: [
        {
          id: 'crate_1',
          label: '弹药箱',
          kind: 'ammo_pistol',
          amount: 5,
          appearAtSec: 0.2,
          durationSec: 1.5,
          xNorm: 0.5,
          yNorm: 0.5,
        },
      ],
    },
    wave: [{ archetypeId: 'infected', slot: 2, depth: 60 }],
    runState: {
      hp: 100,
      maxHp: 100,
      knifeDurability: 100,
      ammo: { pistol: { mag: 8, reserve: 10 }, shotgun: { mag: 3, reserve: 0 } },
    },
  });

  assert.equal(engine.sceneState, 'RAIL_MOVE');
  engine.update(0.5);
  const targets = engine.getActiveRailTargets();
  assert.equal(targets.length, 1);

  engine.setMousePos(targets[0].screenX, targets[0].screenY);
  engine.player.focus = 1;
  engine.pressFire();
  assert.equal(engine.stats.railTargetsHit, 1);
  assert.equal(engine.player.weapons.pistol.reserve, 15);

  // Advance past rail duration -> enters COMBAT_LOCK
  for (let i = 0; i < 20; i++) engine.update(0.1);
  assert.equal(engine.sceneState, 'COMBAT_LOCK');
});

test('anchor positioning, destructible cover, screen latcher, part mutation and boss cancel gauge work', async () => {
  const { getEnemyCoverRect, getEnemyScreenRect, getPartScreenRect } = await import(
    '../packages/modules/depth-combat/engine/config.ts'
  );

  // 1. Ceiling & Wall anchors produce distinct screen coordinates
  const ceilEngine = new DepthCombatEngine({
    seed: 'anchor-test',
    wave: [
      { archetypeId: 'latcher', slot: 2, depth: 60, anchor: 'CEILING' },
      { archetypeId: 'infected', slot: 0, depth: 60, anchor: 'LEFT_WALL' },
    ],
  });
  const ceilRect = getEnemyScreenRect(ceilEngine.enemies[0], ceilEngine.getArchetype('latcher'));
  const wallRect = getEnemyScreenRect(ceilEngine.enemies[1], ceilEngine.getArchetype('infected'));
  assert.equal(ceilRect.anchor, 'CEILING');
  assert.ok(ceilRect.y < 200);
  assert.equal(wallRect.anchor, 'LEFT_WALL');
  assert.ok(wallRect.centerX < 400);

  // 2. Latcher leaps onto screen at close range and is slashed off with F
  ceilEngine.enemies[0].depth = 15;
  ceilEngine.update(0.1);
  assert.equal(ceilEngine.enemies[0].state, 'LATCHED');
  assert.equal(ceilEngine.latchedEnemyUid, ceilEngine.enemies[0].uid);
  ceilEngine.pressGuard();
  assert.equal(ceilEngine.latchedEnemyUid, null);
  assert.equal(ceilEngine.enemies[0].state, 'DEAD');
  assert.equal(ceilEngine.stats.latchersCleared, 1);

  // 3. Destructible cover absorbs shot and shatters
  const coverEngine = new DepthCombatEngine({
    seed: 'cover-test',
    wave: [
      {
        archetypeId: 'thrower',
        slot: 2,
        depth: 55,
        cover: { hp: 30, label: '翻倒铁柜', peekIntervalSec: 5, peekDurationSec: 2 },
      },
    ],
  });
  const thrower = coverEngine.enemies[0];
  assert.equal(thrower.inCover, true);
  const tRect = getEnemyScreenRect(thrower, coverEngine.getArchetype('thrower'));
  const cRect = getEnemyCoverRect(tRect);
  coverEngine.switchWeapon('shotgun');
  coverEngine.setMousePos(cRect.x + cRect.w * 0.5, cRect.y + cRect.h * 0.5);
  coverEngine.player.focus = 1;
  coverEngine.pressFire();
  assert.equal(thrower.coverHp, 0);
  assert.equal(thrower.inCover, false);
  assert.equal(coverEngine.stats.coversDestroyed, 1);

  // 4. Breaking WEAPON_ARM on thrower disarms it permanently; breaking LEGS on infected cripples it
  const mutEngine = new DepthCombatEngine({
    seed: 'mut-test',
    wave: [
      { archetypeId: 'thrower', slot: 1, depth: 45 },
      { archetypeId: 'infected', slot: 3, depth: 45 },
    ],
  });
  const tr = mutEngine.enemies[0];
  const trArch = mutEngine.getArchetype('thrower');
  const armRect = getPartScreenRect(
    getEnemyScreenRect(tr, trArch),
    mutEngine.getHitboxes(trArch).WEAPON_ARM,
    tr.depth,
    'WEAPON_ARM',
  );
  mutEngine.setMousePos(armRect.x + armRect.w * 0.5, armRect.y + armRect.h * 0.5);
  mutEngine.player.focus = 1;
  mutEngine.pressFire();
  assert.equal(tr.disarmed, true);

  const inf = mutEngine.enemies[1];
  const infArch = mutEngine.getArchetype('infected');
  const legRect = getPartScreenRect(
    getEnemyScreenRect(inf, infArch),
    mutEngine.getHitboxes(infArch).LEGS,
    inf.depth,
    'LEGS',
  );
  for (let i = 0; i < 6; i++) mutEngine.update(0.1);
  mutEngine.setMousePos(legRect.x + legRect.w * 0.5, legRect.y + legRect.h * 0.5);
  mutEngine.player.focus = 1;
  mutEngine.pressFire();
  assert.equal(inf.crippledLegs, true);

  // 5. Boss Cancel Gauge breaks special attack into STAGGER_HEAD
  const bossEngine = new DepthCombatEngine({
    seed: 'boss-cancel-test',
    wave: [{ archetypeId: 'brute', slot: 2, depth: 20 }],
  });
  bossEngine.update(0.1);
  const boss = bossEngine.enemies[0];
  assert.equal(boss.state, 'WINDUP');
  assert.equal(boss.isSpecialAttack, true);
  assert.ok(boss.cancelGauge > 0);
  bossEngine.switchWeapon('shotgun');
  const bArch = bossEngine.getArchetype('brute');
  const headRect = getPartScreenRect(
    getEnemyScreenRect(boss, bArch),
    bossEngine.getHitboxes(bArch).HEAD,
    boss.depth,
    'HEAD',
  );
  bossEngine.setMousePos(headRect.x + headRect.w * 0.5, headRect.y + headRect.h * 0.5);
  bossEngine.player.focus = 1;
  bossEngine.pressFire();
  assert.equal(bossEngine.stats.bossCancels, 1);
  assert.equal(boss.state, 'STAGGER_HEAD');
});

test('3D corridor billboard placement round-trips engine screen hitbox coordinates', async () => {
  const { computeBillboardPlacement, projectCameraLocalToScreen, CORRIDOR_CAMERA } = await import(
    '../packages/modules/depth-combat/renderer/corridor-projection.ts'
  );
  const arch = DEFAULT_ENEMY_ARCHETYPES.infected;
  for (const depth of [20, 56, 84]) {
    const rect = getEnemyScreenRect({ depth, slot: 1, state: 'APPROACH' }, arch);
    const placement = computeBillboardPlacement(
      {
        centerX: rect.centerX,
        centerY: rect.y + rect.h * 0.5,
        footY: rect.footY,
        widthPx: rect.w,
        heightPx: rect.h,
      },
      depth,
      'FLOOR',
    );
    const center = projectCameraLocalToScreen(
      placement.localX,
      placement.localY,
      placement.depth,
    );
    assert.ok(Math.abs(center.x - rect.centerX) < 1e-6);
    assert.ok(Math.abs(center.y - (rect.y + rect.h * 0.5)) < 1e-6);
    const top = projectCameraLocalToScreen(
      placement.localX,
      placement.localY + placement.height * 0.5,
      placement.depth,
    );
    const bottom = projectCameraLocalToScreen(
      placement.localX,
      placement.localY - placement.height * 0.5,
      placement.depth,
    );
    assert.ok(Math.abs(bottom.y - top.y - rect.h) < 1e-6);
    assert.ok(placement.width > 0 && placement.height > 0);
    assert.ok(placement.depth >= 2.4 && placement.depth <= CORRIDOR_CAMERA.zMax + 1e-6);
  }

  const near = computeBillboardPlacement(
    { centerX: 480, centerY: 290, footY: 320, widthPx: 80, heightPx: 140 },
    20,
    'FLOOR',
  );
  const far = computeBillboardPlacement(
    { centerX: 480, centerY: 290, footY: 320, widthPx: 80, heightPx: 140 },
    95,
    'FLOOR',
  );
  assert.ok(far.depth > near.depth);

  const ceiling = computeBillboardPlacement(
    { centerX: 480, centerY: 90, footY: 140, widthPx: 70, heightPx: 90 },
    60,
    'CEILING',
  );
  assert.ok(ceiling.localY > 0 && ceiling.localY <= CORRIDOR_CAMERA.ceilingHeight);
  const wall = computeBillboardPlacement(
    { centerX: 140, centerY: 250, footY: 360, widthPx: 90, heightPx: 160 },
    60,
    'LEFT_WALL',
  );
  assert.ok(Math.abs(wall.localX) <= CORRIDOR_CAMERA.corridorHalfWidth);
});

test('shared combat view transform drives melee zoom, 180 turn slide and screen shake consistently', async () => {
  const { computeViewTransform } = await import(
    '../packages/modules/depth-combat/renderer/view-transform.ts'
  );
  const engine = new DepthCombatEngine({
    seed: 'view-transform-test',
    wave: [{ archetypeId: 'infected', slot: 2, depth: 40 }],
  });

  let view = computeViewTransform(engine);
  assert.equal(view.zoom, 1);
  assert.equal(view.slideX, 0);
  assert.equal(view.shakeX, 0);
  assert.equal(view.shakeY, 0);

  engine.player.state = 'MELEE_EXECUTION';
  engine.player.stateTimer = 0.65 - 0.15;
  view = computeViewTransform(engine);
  assert.ok(view.zoom > 1 && view.zoom <= 1.26);

  engine.player.state = 'TURNING_180';
  engine.player.stateTimer = 0.16;
  view = computeViewTransform(engine);
  assert.ok(view.slideX < 0);

  engine.player.state = 'IDLE_READY';
  engine.screenShake = 10;
  view = computeViewTransform(engine);
  assert.ok(Math.abs(view.shakeX) <= 7);
  assert.ok(Math.abs(view.shakeY) <= 7);
});

test('3D billboard sprite map selects 5-pose frames and archetype banks', async () => {
  const { resolveEnemyPose, resolveEnemySpriteKey, usesFullHeightPose } = await import(
    '../packages/modules/depth-combat/renderer/sprite-map.ts'
  );
  const bank = { default: 'normal.png', heavy: 'special.png' };
  assert.equal(resolveEnemySpriteKey('heavy', bank), 'heavy');
  assert.equal(resolveEnemySpriteKey('unknown', bank), 'default');

  assert.equal(resolveEnemyPose('APPROACH'), 0);
  assert.equal(resolveEnemyPose('WINDUP'), 1);
  assert.equal(resolveEnemyPose('PARRY_WINDOW'), 1);
  assert.equal(resolveEnemyPose('STAGGER_HEAD'), 2);
  assert.equal(resolveEnemyPose('STAGGER_KNEE'), 3);
  assert.equal(resolveEnemyPose('KNOCKED_DOWN'), 4);

  assert.equal(
    usesFullHeightPose({ state: 'KNOCKED_DOWN', anchor: 'FLOOR', crippledLegs: false }),
    true,
  );
  assert.equal(
    usesFullHeightPose({ state: 'APPROACH', anchor: 'CEILING', crippledLegs: false }),
    false,
  );
});

test('Tactical dodge locks fire, clamps movement, resets held inputs and leaves Q for evacuation', async () => {
  const { combatControls } = await import('../packages/modules/depth-combat/engine/controls.ts');
  const engine = new DepthCombatEngine({ tactical: {}, wave: [{archetypeId:'infected', depth:90, slot:2}] });
  const input = combatControls(() => engine);
  input.key('KeyD', true);
  input.key('Space', true);
  input.reset();
  engine.pressFire();
  assert.equal(engine.stats.shotsFired, 0);
  for (let i = 0; i < 11; i++) engine.update(.05);
  assert.ok(Math.abs(engine.x - 1.8) < .001);
  assert.equal(engine.player.facing, 'FRONT');
  input.key('KeyA', true);
  input.key('Space', true);
  assert.equal(engine.dodgeTime, 0);
  input.key('KeyQ', true);
  assert.equal(engine.player.state, 'TURNING_180');
});

test('Cover blocks low throws, preserves ammo on obstruction and persists through retreat', () => {
  const engine = new DepthCombatEngine({ tactical: { portable:true, terrain:'open' } });
  engine.deployCover();
  engine.deployCover();
  assert.equal(engine.inventoryDelta.portable_barrier, -1);
  engine.setMousePos(engine.coverScreenX(engine.covers[0]), 390);
  engine.pressFire();
  assert.equal(engine.stats.shotsFired, 0);
  engine.projectiles.push({ id:'axe', slot:2, alive:true, speed:30, spin:0, depth:1, damage:20, screenX:0, screenY:0, radius:5 });
  engine.update(.02);
  assert.equal(engine.covers[0].hp, 62);
  const restored = new DepthCombatEngine({tactical:{covers:engine.exportResult().covers}});
  assert.deepEqual(restored.covers, engine.covers);
  assert.ok(restored.hidden);
  restored.setAimHeld(true);
  assert.ok(!restored.hidden);
});

for (const fps of [30, 60, 120]) {
  test('last 1 HP barrier absorbs the entire heavy swing at ' + fps + ' fps', () => {
    const engine = new DepthCombatEngine({ tactical: { portable: true, terrain: 'open' },
      wave: [{ archetypeId: 'brute', slot: 2, depth: 19 }] });
    engine.deployCover();
    engine.covers[0].hp = 1;
    engine.player.hp = 1;
    const enemy = engine.enemies[0];
    for (let i = 0; i < fps * 6 && enemy.state !== 'ATTACK_RECOVERY'; i++) engine.update(1 / fps);
    assert.equal(engine.covers[0].hp, 0);
    assert.equal(engine.stats.coversDestroyed, 1);
    assert.equal(engine.player.hp, 1);
    assert.equal(engine.matchStatus, 'PLAYING');
    assert.equal(engine.stats.damageTaken, 0);
    for (let i = 0; i < fps * 10 && engine.player.hp; i++) engine.update(1 / fps);
    assert.equal(engine.matchStatus, 'DEFEATED');
    assert.equal(engine.player.hp, 0);
    assert.match(engine.logs[0].text, /HP/);
  });
}

test('destroying the last barrier by shooting costs no health', () => {
  const engine = new DepthCombatEngine({ tactical: { portable: true, terrain: 'open' } });
  engine.deployCover();
  engine.covers[0].hp = 1;
  engine.covers[0].kind = 'supply';
  const hp = engine.player.hp;
  engine.setMousePos(engine.coverScreenX(engine.covers[0]), 390);
  engine.pressFire();
  assert.equal(engine.covers[0].hp, 0);
  assert.equal(engine.player.hp, hp);
  assert.equal(engine.matchStatus, 'PLAYING');
});

test('Side movement changes parallax, attackers cannot teleport across lanes or hit during alignment', () => {
  const eng = new DepthCombatEngine({tactical:{terrain:'open'},wave:[
    {archetypeId:'infected',slot:0,depth:19}, {archetypeId:'infected',slot:0,depth:85}]});
  const [near,far] = eng.enemies;
  const start = eng.screenRect(far).centerX;
  eng.rightHeld = true;
  for (let i=0; i<14; i++) {
    const x = near.worldX!;
    eng.update(.05);
    assert.ok(Math.abs(near.worldX! - x) <= .1);
    assert.equal(near.state, 'APPROACH');
  }
  assert.ok(eng.x > 1.9 && eng.screenRect(far).centerX < start);
  assert.equal(eng.stats.damageTaken, 0);
});

test('Aiming exposes the character, lowering the weapon intercepts a real axe before impact', () => {
  for (const aim of [false,true]) {
    const eng = new DepthCombatEngine({tactical:{terrain:'fortified',startingCover:true},
      wave:[{archetypeId:'thrower',slot:4,depth:70}]});
    eng.setAimHeld(aim);
    for (let n=0;n<70;n++) eng.update(.05);
    assert.equal(eng.coverAt(0)?.hp,aim ? 90 : 72);
    assert.equal(eng.stats.damageTaken,aim ? 15 : 0);
  }
});

test('scaled pointer maps to exact steady shot at near and far head positions', async () => {
  const { pointerToAim } = await import('../packages/modules/depth-combat/engine/aim.ts');
  for (const depth of [20, 85]) {
    const eng = new DepthCombatEngine({ wave: [{ archetypeId: 'infected', slot: 2, depth }] });
    const e = eng.enemies[0];
    const head = getPartScreenRect(eng.screenRect(e), eng.getHitboxes(eng.getArchetype('infected')).HEAD, depth, 'HEAD');
    const aim = pointerToAim(10 + (head.x + head.w / 2) / 2, 50 + (head.y + head.h / 2) / 2,
      { left: 10, top: 50, width: 480, height: 290 });
    eng.setMousePos(aim.x, aim.y);
    eng.setAimHeld(true);
    eng.player.focus = 1;
    assert.equal(eng.getCurrentSpreadRadiusPx(), 0);
    eng.pressFire();
    assert.equal(e.lastHitPart, 'HEAD');
  }
});

test('sprite head and foot landmarks reproject onto the hitbox and floor', async () => {
  const { alignFrame } = await import('../packages/modules/depth-combat/renderer/sprite-map.ts');
  const rect = { centerX: 280, footY: 440, w: 90, h: 200 };
  const head = { x: .34, y: .03, w: .32, h: .21 };
  for (const [x, y] of [[98, 97], [86, 91], [78, 92], [94, 91]]) {
    const frame = alignFrame(rect, head, [x, y]);
    assert.ok(Math.abs(frame.centerX + (x / 160 - .5) * frame.widthPx - 280) < .001);
    assert.ok(Math.abs(frame.centerY + (y / 300 - .5) * frame.heightPx - 267) < .001);
    assert.ok(Math.abs(frame.centerY + (296 / 300 - .5) * frame.heightPx - 440) < .001);
  }
});

test('melee contact waits for the swing and an interrupted swing cannot deal damage', () => {
  for (const interrupted of [false, true]) {
    const eng = new DepthCombatEngine({ tactical: {terrain:'open'}, wave:[{archetypeId:'infected',slot:2,depth:18}] });
    const e = eng.enemies[0];
    for (let i=0; i<500 && e.state !== 'ATTACK_ACTIVE'; i++) eng.update(.01);
    assert.equal(e.state,'ATTACK_ACTIVE');
    eng.update(.01);
    assert.equal(eng.stats.damageTaken,0);
    if (interrupted) { e.state = 'FLINCH'; e.stateTimer = .3; }
    for (let i=0; i<20; i++) eng.update(.01);
    assert.equal(eng.stats.damageTaken, interrupted ? 0 : eng.getArchetype('infected').attackDamage);
  }
});

test('solo pistol guarantees only the first leg hit per encounter and leaves normal poise intact', () => {
  for (const guaranteeFirstLegStagger of [false, true]) {
    const engine = new DepthCombatEngine({
      guaranteeFirstLegStagger,
      temporaryLegStagger: true,
      primaryMeleeKnockback: 10,
      archetypes: { infected: { ...DEFAULT_ENEMY_ARCHETYPES.infected, maxHp: 150 } },
      wave: [{ archetypeId: 'infected', slot: 2, depth: 50 }],
      tuning: { pistolBaseSpreadPx: 0, inputBufferSec: 0.3 },
      seed: 'combat-lab:solo',
    });
    for (let round = 0; round < 2; round++) {
      engine.reset();
      const target = engine.enemies[0];
      const arch = engine.getArchetype('infected');
      const fire = (part: 'TORSO' | 'LEGS') => {
        const rect = getPartScreenRect(getEnemyScreenRect(target, arch), engine.getHitboxes(arch)[part], target.depth, part);
        engine.setMousePos(rect.x + rect.w / 2, rect.y + rect.h / 2);
        engine.pressFire();
        assert.equal(target.lastHitPart, part);
      };
      engine.setMousePos(10, 10);
      engine.pressFire();
      const recover = () => { for (let i = 0; i < 9; i++) engine.update(0.05); };
      recover();
      fire('TORSO');
      recover();
      fire('LEGS');
      assert.equal(target.state === 'STAGGER_KNEE', guaranteeFirstLegStagger);
      if (guaranteeFirstLegStagger) {
        assert.equal(engine.getMeleeCandidate(), target);
        recover();
        fire('LEGS');
        assert.equal(engine.stats.staggers, 1);
        const beforeKick = target.depth;
        engine.pressMelee();
        recover();
        recover();
        assert.equal(target.state, 'KNOCKED_DOWN');
        assert.equal(target.depth, beforeKick + 10);
        for (let i = 0; i < 60 && target.state === 'KNOCKED_DOWN'; i++) engine.update(0.05);
        assert.equal(engine.enemies[0].state, 'GET_UP');
        for (let i = 0; i < 18; i++) engine.update(0.05);
        assert.equal(engine.enemies[0].state, 'APPROACH');
        // Knockback changes perspective. Compare with a standing enemy at the same depth.
        const standing = getEnemyScreenRect({ ...target, crippledLegs: false }, arch);
        assert.equal(target.crippledLegs, false);
        assert.deepEqual(getEnemyScreenRect(target, arch), standing);
      }
    }
  }
});

function shoulderDuel(depth: number) {
  return new DepthCombatEngine({
    tactical: { terrain: 'open' },
    wave: [{ archetypeId: 'infected', slot: 2, depth }],
    archetypes: { infected: { ...DEFAULT_ENEMY_ARCHETYPES.infected, attackRangeDepth: 9, windupDuration: 0.5 } },
    shoulderAim: true,
    meleeReach: { depth: 15, lateral: 0.65 },
    guaranteeFirstLegStagger: true,
    temporaryLegStagger: true,
    primaryMeleeKnockback: 10,
    tuning: { pistolBaseSpreadPx: 0, inputBufferSec: 0.3, alwaysAimTrackpad: true },
  });
}

test('shoulder fire needs a raised pistol and release cancels the buffered shot and recentres', () => {
  const game = shoulderDuel(50);
  const view = game.aimView!;
  const { yaw, pitch } = view;
  game.setMousePos(0, 0);
  assert.deepEqual([game.input.mouseX, game.input.mouseY], [480, 290]);
  game.pressFire();
  game.setAimHeld(true);
  game.update(0.1);
  game.pressFire();
  assert.equal(game.stats.shotsFired, 0);
  game.update(0.1);
  view.turn(500, 500);
  game.pressFire();
  game.pressFire();
  assert.equal(game.input.bufferedAction?.type, 'FIRE');
  game.setAimHeld(false);
  for (let i=0; i<20; i++) game.update(0.025);
  assert.equal(game.stats.shotsFired, 1);
  assert.equal(game.stats.shotsHit, 0);
  assert.deepEqual([view.raised, view.yaw, view.pitch], [0, yaw, pitch]);
});

test('shoulder centre can reach the head and knees at both boundaries and after strafing', () => {
  for (const depth of [9, 15]) for (const part of ['HEAD','LEGS'] as const) {
    const game = shoulderDuel(depth);
    const enemy = game.enemies[0];
    const view = game.aimView!;
    game.setAimHeld(true);
    game.rightHeld = true;
    for (let i=0; i<12; i++) game.update(1/60);
    const boxes = game.getHitboxes(game.getArchetype('infected'));
    for (let i=0; i<5; i++) {
      const box = getPartScreenRect(game.screenRect(enemy), boxes[part], enemy.depth, part);
      view.turn((box.x+box.w/2-480)/1.47, (box.y+box.h/2-290)/1.47);
    }
    game.pressFire();
    assert.equal(enemy.lastHitPart, part);
  }
});

test('kick needs stagger, depth and lateral alignment, enemy cannot wind up before depth 9', () => {
  const game = shoulderDuel(16);
  const enemy = game.enemies[0];
  enemy.state = 'STAGGER_KNEE';
  assert.equal(game.getMeleeCandidate(), null);
  enemy.depth = 15;
  enemy.worldX = 0.66;
  assert.equal(game.getMeleeCandidate(), null);
  enemy.worldX = 0.65;
  assert.equal(game.getMeleeCandidate(), enemy);
  enemy.state = 'APPROACH';
  assert.equal(game.getMeleeCandidate(), null);
  for (let i=0; i<110 && enemy.state === 'APPROACH'; i++) game.update(1/60);
  assert.equal(enemy.depth, 9);
  assert.equal(enemy.state, 'WINDUP');
  game.leftHeld = true;
  for (let i=0; i<60; i++) game.update(1/60);
  assert.equal(game.stats.damageTaken, 0);
});

const presetsUrl = new URL('../tools/combat-lab/presets.yaml', import.meta.url);

function loadSoloPreset() {
  const catalog = parseCombatLabCatalog(fs.readFileSync(presetsUrl, 'utf8'));
  return resolveCombatLabPreset(catalog, 'solo');
}

test('combat lab presets are schema-backed and solo boundaries stay fixed', () => {
  const solo = loadSoloPreset();
  assert.equal(solo.id, 'solo');
  assert.equal(solo.seed, 'combat-lab:solo');
  assert.deepEqual(solo.runState?.availableWeapons, ['pistol']);
  assert.equal(solo.tactical?.terrain, 'open');
  assert.equal(solo.meleeReach?.depth, 15);
  assert.equal(solo.meleeReach?.lateral, 0.65);
  assert.equal(solo.archetypes?.infected?.attackRangeDepth, 9);
  assert.equal(solo.archetypes?.infected?.windupDuration, 0.5);
  assert.equal(solo.tuning?.inputBufferSec, 0.3);

  const options = presetToEngineOptions(solo);
  const engine = new DepthCombatEngine(options);
  assert.deepEqual(engine.player.availableWeapons, ['pistol']);
  assert.equal(engine.enemies[0].depth, 50);
});

test('seeded combat lab runs emit identical debug events with hit facts', () => {
  const solo = loadSoloPreset();
  const run = (seed: string) => {
    const game = new DepthCombatEngine(presetToEngineOptions(solo, {
      seed,
      tuning: { pistolBaseSpreadPx: 0, inputBufferSec: 0.3, focusTimeSec: 0.2 },
    }));
    const enemy = game.enemies[0];
    const view = game.aimView!;
    game.setAimHeld(true);
    game.rightHeld = true;
    for (let i = 0; i < 20; i++) game.update(1 / 60);
    const boxes = game.getHitboxes(game.getArchetype('infected'));
    for (let i = 0; i < 5; i++) {
      const rect = getPartScreenRect(game.screenRect(enemy), boxes.LEGS, enemy.depth, 'LEGS');
      view.turn(
        (rect.x + rect.w / 2 - 480) / 1.47,
        (rect.y + rect.h / 2 - 290) / 1.47,
      );
    }
    game.pressFire();
    for (let i = 0; i < 20; i++) game.update(1 / 60);
    game.pressReload();
    for (let i = 0; i < 5; i++) game.update(1 / 60);
    return game.debugEvents;
  };

  const first = run('combat-lab:solo');
  const second = run('combat-lab:solo');
  assert.deepEqual(first, second);
  for (const event of first) CombatLabDebugEventSchema.parse(event);
  assert.ok(first.some((event) => event.type === 'SHOT'));
  const hit = first.find((event) => event.type === 'HIT' && event.part === 'LEGS');
  assert.ok(hit);
  assert.ok(hit.range);
  assert.ok(hit.depth !== undefined && hit.lateral !== undefined);
  assert.ok(first.some((event) => event.type === 'STAGGER'));
  assert.ok(first.some((event) => event.type === 'RELOAD'));
});

test('view transform shake is derived from seeded engine noise', () => {
  const create = () => new DepthCombatEngine({
    seed: 'view-noise-test',
    wave: [{ archetypeId: 'infected', slot: 2, depth: 50 }],
  });
  const first = create();
  const second = create();
  first.screenShake = 9;
  second.screenShake = 9;
  const firstView = computeViewTransform(first);
  const secondView = computeViewTransform(second);
  assert.deepEqual(firstView, secondView);
  assert.ok(Number.isFinite(firstView.shakeX) && Number.isFinite(firstView.shakeY));
});

test('shoulder aim applies sensitivity, recoil kick and deterministic decay', () => {
  const view = new ShoulderAim({ aimSensitivity: 0.005, aimRaiseSec: 0.1, aimLowerSec: 0.2 });
  const yaw = view.yaw;
  view.turn(100, 0);
  assert.equal(view.yaw, yaw + 0.5);
  view.kick(10, 1);
  const kicked = view.recoilPitch;
  assert.ok(kicked < 0 && view.recoilYaw > 0);
  for (let i = 0; i < 20; i++) view.update(1 / 60, true);
  assert.ok(Math.abs(view.recoilPitch) < Math.abs(kicked));
  assert.equal(view.raised, 1);
  for (let i = 0; i < 20; i++) view.update(1 / 60, false);
  assert.equal(view.raised, 0);
});

test('reload animation is independent and melee damage lands on the visual contact frame', () => {
  assert.equal(MELEE_CONTACT_PHASE, MELEE_SPEC.impactTime / MELEE_SPEC.duration);

  const reloadGame = shoulderDuel(50);
  reloadGame.setAimHeld(true);
  for (let i = 0; i < 14; i++) reloadGame.update(1 / 60);
  reloadGame.pressFire();
  for (let i = 0; i < 24; i++) reloadGame.update(1 / 60);
  reloadGame.pressReload();
  for (let i = 0; i < 6; i++) reloadGame.update(1 / 60);
  const reloadAnim = getCombatAnimationState(reloadGame);
  assert.equal(reloadGame.player.state, 'RELOADING');
  assert.ok(reloadAnim.reload > 0 && reloadAnim.reload <= 1);

  const game = shoulderDuel(15);
  const enemy = game.enemies[0];
  enemy.state = 'STAGGER_KNEE';
  enemy.stateTimer = 3;
  game.pressMelee();
  let contactFrame = -1;
  for (let i = 0; i < 60; i++) {
    const anim = getCombatAnimationState(game);
    if (anim.melee.contact && contactFrame < 0) contactFrame = i;
    if (game.player.meleeImpacted) {
      assert.ok(contactFrame >= 0 && i === contactFrame);
      break;
    }
    game.update(1 / 60);
  }
  assert.ok(contactFrame >= 0);
  assert.equal(game.stats.meleeExecutions, 1);
});

test('shared projection keeps ground anchors and camera-local placement in sync', () => {
  assert.equal(groundAnchorY(0), 545);
  assert.equal(groundAnchorY(100), 290);
  assert.ok(groundAnchorY(20) > groundAnchorY(60));

  const enemy = {
    depth: 50,
    slot: 2,
    state: 'APPROACH',
    worldX: 0,
    cameraX: 0.62,
  };
  const rect = getEnemyScreenRect(enemy, DEFAULT_ENEMY_ARCHETYPES.infected);
  assert.equal(rect.footY, tacticalGroundAnchorY(50));

  const identity = shoulderProjectRect(rect, { yaw: 0, pitch: 0, zoom: 1 });
  for (const key of ['x', 'y', 'w', 'h', 'centerX', 'footY', 'scale'] as const) {
    assert.ok(Math.abs(identity[key] - rect[key]) < 1e-6, `${key} should stay unchanged`);
  }
  assert.equal(identity.anchor, rect.anchor);

  const placement = screenRectToCameraLocal(
    {
      centerX: identity.centerX,
      centerY: identity.y + identity.h / 2,
      footY: identity.footY,
      widthPx: identity.w,
      heightPx: identity.h,
    },
    enemy.depth,
    'FLOOR',
    { height: 1.62, fovDeg: 62, zMax: 44, corridorHalfWidth: 2.6 },
  );
  const roundTrip = projectCameraLocalToScreen(placement.localX, placement.localY, placement.depth);
  assert.ok(Math.abs(roundTrip.x - identity.centerX) < 0.001);
  assert.ok(Math.abs(roundTrip.y - (identity.y + identity.h / 2)) < 0.001);
});

const collisionUrl = new URL('../tools/combat-lab/frame-collision.yaml', import.meta.url);

function loadCollisionCatalog() {
  return parseCombatCollisionCatalog(fs.readFileSync(collisionUrl, 'utf8'));
}

test('frame collision catalog covers five poses with opaque part pixels and transparent edges', () => {
  const catalog = loadCollisionCatalog();
  assert.deepEqual(catalog.frames.map((frame) => frame.pose), [0, 1, 2, 3, 4]);
  assert.equal(resolveCombatPose('STAGGER_KNEE'), 3);
  assert.equal(resolveCombatPose('KNOCKED_DOWN'), 4);

  const gameCollisionUrl = new URL('../games/rpd-last-roll/combat-art/collision.yaml', import.meta.url);
  const gameCatalog = parseCombatCollisionCatalog(fs.readFileSync(gameCollisionUrl, 'utf8'));
  for (const frame of catalog.frames) {
    const gameFrame = findFrameCollision(gameCatalog, 'infected', frame.pose);
    assert.ok(gameFrame, `game collision catalog needs pose ${frame.pose}`);
    assert.deepEqual(gameFrame.parts, frame.parts);
    assert.deepEqual(gameFrame.alphaMask, frame.alphaMask);
    assert.equal(frame.alphaMask.width, 16);
    assert.equal(frame.alphaMask.height, 16);
    assert.equal(frame.alphaMask.bits.length, 256);
    assert.equal(sampleAlpha(frame.alphaMask, 0.01, 0.01), false);

    const rect = { x: 100, y: 100, w: 100, h: 200, centerX: 150, footY: 300, scale: 1, anchor: 'FLOOR' as const };
    for (const part of ['HEAD', 'TORSO', 'WEAPON_ARM', 'LEGS'] as const) {
      const partBox = frame.parts[part];
      let opaqueHit = false;
      for (let gy = 0; gy < frame.alphaMask.height && !opaqueHit; gy += 1) {
        for (let gx = 0; gx < frame.alphaMask.width && !opaqueHit; gx += 1) {
          const u = (gx + 0.5) / frame.alphaMask.width;
          const v = (gy + 0.5) / frame.alphaMask.height;
          if (u < partBox.x || u > partBox.x + partBox.w || v < partBox.y || v > partBox.y + partBox.h) continue;
          const hit = resolveFrameHit(rect, frame, 100 + u * 100, 100 + v * 200);
          if (hit?.part === part) opaqueHit = true;
        }
      }
      assert.ok(opaqueHit, `pose ${frame.pose} ${part} needs an opaque pixel that resolves to that part`);
    }
  }

  const standing = findFrameCollision(catalog, 'infected', 0)!;
  const rect = { x: 100, y: 100, w: 100, h: 200, centerX: 150, footY: 300, scale: 1, anchor: 'FLOOR' as const };
  const head = standing.parts.HEAD;
  assert.equal(
    resolveFrameHit(rect, standing, 100 + (head.x + head.w / 2) * 100, 100 + (head.y + head.h / 2) * 200)?.part,
    'HEAD',
  );
  assert.equal(resolveFrameHit(rect, standing, 100 + 0.5 * 100, 100 + 0.82 * 200), null);
  assert.equal(resolveFrameHit(rect, standing, 102, 102), null);
});

test('frame collision rejects wall-blocked and depth-occluded shots', () => {
  const catalog = loadCollisionCatalog();
  const frame = findFrameCollision(catalog, 'infected', 0)!;
  const wall = { id: 'test-wall', x1: 300, y1: 0, x2: 300, y2: 580, depth: 10 };
  assert.equal(rayHitsWall([wall], { x: 480, y: 290 }, { x: 200, y: 200 }, 50), true);
  assert.equal(rayHitsWall([wall], { x: 480, y: 290 }, { x: 200, y: 200 }, 5), false);

  const rect = { x: 100, y: 100, w: 100, h: 200, centerX: 150, footY: 300, scale: 1, anchor: 'FLOOR' as const };
  assert.equal(isFrameOccluded(50, 155, 166, [{ rect, depth: 20, frame }]), true);
  assert.equal(isFrameOccluded(50, 155, 166, [{ rect, depth: 60, frame }]), false);
  assert.equal(isFrameOccluded(50, 102, 102, [{ rect, depth: 20, frame }]), false);
});

const scenesUrl = new URL('../tools/combat-lab/scenes.yaml', import.meta.url);

function loadLabCatalog() {
  return parseCombatLabCatalog(fs.readFileSync(presetsUrl, 'utf8'));
}

test('combat lab scenes expose three resettable encounters and a tactical variable', () => {
  const scenes = parseCombatLabScenes(fs.readFileSync(scenesUrl, 'utf8'));
  const catalog = loadLabCatalog();
  assert.deepEqual(scenes.scenes.map((scene) => scene.id), [
    'solo_baseline',
    'dual_infected',
    'mixed_threat',
  ]);
  for (const scene of scenes.scenes) {
    const preset = resolveCombatLabPreset(catalog, scene.presetId);
    assert.ok(preset.wave.length >= 1);
    assert.ok(scene.routes.length >= 2, `scene ${scene.id} needs two scripted routes`);
    assert.equal(new Set(scene.routes.map((route) => route.tactic)).size, scene.routes.length);
    assert.equal(new Set(scene.routes.map((route) => route.id)).size, scene.routes.length);
  }
  for (const presetId of ['dual_infected', 'infected_thrower']) {
    const preset = resolveCombatLabPreset(catalog, presetId);
    assert.equal(preset.archetypes?.infected?.attackRangeDepth, 9);
    assert.equal(preset.meleeReach?.depth, 15);
  }
  const mixed = resolveCombatLabPreset(catalog, 'infected_thrower');
  assert.equal(mixed.wave.length, 2);
  assert.ok(mixed.railIntro);
  assert.equal(mixed.canEvacuate, true);
});

test('combat lab uses sandbox-local combat art instead of aliasing a game folder', () => {
  const viteConfig = fs.readFileSync(
    new URL('../tools/combat-lab/vite.config.ts', import.meta.url),
    'utf8',
  );
  assert.equal(viteConfig.includes('games/'), false, 'sandbox config must not point at a game folder');
  const manifest = fs.readFileSync(
    new URL('../tools/combat-lab/combat-art/index.ts', import.meta.url),
    'utf8',
  );
  assert.equal(manifest.includes('games/'), false, 'sandbox art manifest must stay self-contained');
  for (const asset of [
    '../tools/combat-lab/combat-art/ganado_sheet_5poses.webp',
    '../tools/combat-lab/combat-art/chainsaw_sheet_5poses.webp',
  ]) {
    assert.ok(fs.existsSync(new URL(asset, import.meta.url)), `missing sandbox art ${asset}`);
  }
});

test('dual infected scene serialises windups and keeps lanes separated', () => {
  const catalog = loadLabCatalog();
  const preset = resolveCombatLabPreset(catalog, 'dual_infected');
  const engine = new DepthCombatEngine(presetToEngineOptions(preset));
  for (let i = 0; i < 240; i += 1) {
    engine.update(0.05);
    const attackers = engine.enemies.filter((e) =>
      ['WINDUP', 'PARRY_WINDOW', 'ATTACK_ACTIVE'].includes(e.state));
    assert.ok(attackers.length <= 1, 'attack token must serialise melee windups');
    const active = engine.enemies.filter((e) => e.worldX !== undefined && e.state === 'APPROACH');
    for (let a = 0; a < active.length; a += 1) {
      for (let b = a + 1; b < active.length; b += 1) {
        if (Math.abs(active[a].depth - active[b].depth) >= 8) continue;
        const gap = Math.abs(active[a].worldX! - active[b].worldX!);
        assert.ok(gap >= 0.7, 'enemies at similar depth must not overlap in a lane');
      }
    }
  }
});

test('mixed encounter supports precision stagger and cover evacuation outcomes', () => {
  const catalog = loadLabCatalog();
  const preset = resolveCombatLabPreset(catalog, 'infected_thrower');
  const options = presetToEngineOptions(preset);

  const precision = new DepthCombatEngine({
    ...options,
    tuning: { ...options.tuning, pistolBaseSpreadPx: 0, focusTimeSec: 0.2 },
  });
  const target = precision.enemies[0];
  const view = precision.aimView!;
  precision.setAimHeld(true);
  for (let i = 0; i < 20; i++) precision.update(1 / 60);
  const boxes = precision.getHitboxes(precision.getArchetype(target.archetypeId));
  for (let i = 0; i < 5; i++) {
    const rect = getPartScreenRect(precision.screenRect(target), boxes.LEGS, target.depth, 'LEGS');
    view.turn((rect.x + rect.w / 2 - 480) / 1.47, (rect.y + rect.h / 2 - 290) / 1.47);
  }
  precision.pressFire();
  for (let i = 0; i < 10; i++) precision.update(1 / 60);
  assert.ok(['STAGGER_KNEE', 'FLINCH'].includes(target.state), 'precision route should stagger the lead threat');

  const evacuate = new DepthCombatEngine(options);
  for (let i = 0; i < 60; i++) evacuate.update(0.05);
  const cover = evacuate.covers[0];
  if (cover) evacuate.x = cover.x;
  evacuate.player.weapons.pistol.mag = 3;
  evacuate.pressReload();
  assert.equal(evacuate.player.state, 'RELOADING');
  assert.equal(evacuate.hidden, true, 'cover route should stay hidden while reloading');
  evacuate.pressTurn180();
  evacuate.input.retreatHeld = true;
  for (let i = 0; i < 90; i++) evacuate.update(0.05);
  assert.equal(evacuate.matchStatus, 'EVACUATED');
});

test('engine uses frame collision data for head hits when a catalog is supplied', () => {
  const catalog = loadCollisionCatalog();
  const engine = new DepthCombatEngine({
    wave: [{ archetypeId: 'infected', slot: 2, depth: 50 }],
    collisionCatalog: catalog,
    tuning: { pistolBaseSpreadPx: 0 },
    seed: 'frame-hit-test',
  });
  const enemy = engine.enemies[0];
  const arch = engine.getArchetype('infected');
  const rect = getEnemyScreenRect(enemy, arch);
  const frame = findFrameCollision(catalog, 'infected', 0)!;
  const head = frame.parts.HEAD;
  engine.setMousePos(
    rect.x + (head.x + head.w / 2) * rect.w,
    rect.y + (head.y + head.h / 2) * rect.h,
  );
  engine.setAimHeld(true);
  for (let i = 0; i < 12; i++) engine.update(0.05);
  engine.pressFire();

  assert.equal(enemy.lastHitPart, 'HEAD');
  const hit = engine.debugEvents.find((event) => event.type === 'HIT');
  assert.equal(hit?.collisionSource, 'frame');
});

test('formal combat catalog enables v2 only on the short power-room encounter', () => {
  const catalogPath = new URL('../games/rpd-last-roll/combat.yaml', import.meta.url);
  const catalog = DepthCombatCatalogSchema.parse(yaml.parse(fs.readFileSync(catalogPath, 'utf8')));
  assert.equal(catalog.encounters.enc_power.runtimeProfile, 'v2');
  assert.equal(catalog.encounters.enc_power.runtimeTuning?.inputBufferSec, 0.3);
  assert.equal(catalog.encounters.enc_power.startingCover, true);
  for (const id of ['enc_entry_guard', 'enc_office_guard', 'enc_store_guard']) {
    assert.equal(catalog.encounters[id].runtimeProfile, undefined);
  }
});

test('headless combat hydrates legacy saves and writes resources once per encounter', async () => {
  const catalog = DepthCombatCatalogSchema.parse(
    yaml.parse(fs.readFileSync(new URL('../games/rpd-last-roll/combat.yaml', import.meta.url), 'utf8')),
  );
  const bundle = {
    manifest: { id: 'rpd-last-roll' },
    region: { flags: { 'status.hp': 100 }, locations: [], roads: [] },
    items: { items: {} },
    quests: { quests: {} },
    files: { files: {} },
    combat: catalog,
  } as unknown as GameBundle;

  const initial = getCombatPersistentState({
    getBundle: () => bundle,
    getModuleState: () => undefined,
  });
  assert.deepEqual(Object.keys(initial).sort(), ['ammo', 'encounters', 'knifeDurability', 'version']);
  assert.equal(initial.version, 1);
  assert.equal(initial.knifeDurability, 100);
  assert.deepEqual(initial.ammo, {
    pistol: { mag: 8, reserve: 6 },
    shotgun: { mag: 3, reserve: 0 },
  });
  assert.deepEqual(initial.encounters, {});

  const legacy = getCombatPersistentState({
    getBundle: () => bundle,
    getModuleState: () => ({ version: 1, knifeDurability: 73, ammo: { pistol: { mag: 5, reserve: 2 } } }),
  });
  assert.equal(legacy.knifeDurability, 73);
  assert.deepEqual(legacy.ammo, {
    pistol: { mag: 5, reserve: 2 },
    shotgun: { mag: 3, reserve: 0 },
  });
  assert.deepEqual(legacy.encounters, {});

  const flags: Record<string, string | number | boolean | null> = { 'status.hp': 100 };
  const inventory: Record<string, number> = {};
  const logs: string[] = [];
  const requests: DepthCombatRequest[] = [];
  let moduleState: unknown;
  let jumpedTo = '';
  const responses: unknown[] = [
    {
      headless: true,
      stepOptions: {
        combatOutcome: 'evacuated',
        combatDamage: 8,
        combatAmmoUsed: { pistol: 2 },
        combatEnemyHpLeft: 61,
      },
    },
    {
      headless: true,
      stepOptions: { combatOutcome: 'victory', combatDamage: 12, combatAmmoUsed: { pistol: 3 } },
    },
    {
      headless: true,
      stepOptions: { combatOutcome: 'victory', combatDamage: 4, combatAmmoUsed: { pistol: 1 } },
    },
  ];
  const ctx: HeadlessModuleContext = {
    hasFlag: (path) => Boolean(flags[path]),
    getFlagNumber: (path) => Number(flags[path] ?? 0),
    setFlag: (path, val) => {
      flags[path] = val;
    },
    addFlag: (path, delta) => {
      flags[path] = Number(flags[path] ?? 0) + delta;
    },
    hasItem: (id, count = 1) => (inventory[id] ?? 0) >= count,
    addItem: (id, count = 1) => {
      inventory[id] = (inventory[id] ?? 0) + count;
    },
    removeItem: (id, count = 1) => {
      inventory[id] = Math.max(0, (inventory[id] ?? 0) - count);
    },
    openPuzzle: async () => false,
    jumpToKnot: (knotName) => {
      jumpedTo = knotName;
    },
    getBundle: () => bundle,
    getInventory: () => inventory,
    openInteraction: async <TResult,>(_channel: string, payload: unknown): Promise<TResult> => {
      requests.push(payload as DepthCombatRequest);
      return responses.shift() as TResult;
    },
    getModuleState: (id) => (id === DEPTH_COMBAT_MODULE_ID ? moduleState : undefined),
    setModuleState: (id, state) => {
      if (id === DEPTH_COMBAT_MODULE_ID) moduleState = state;
    },
    appendSystemLog: (text) => {
      logs.push(text);
    },
  };
  const reachable = () => getCombatPersistentState(ctx);

  const combatTag = depthCombatHooks.inkTags!.combat!;
  await combatTag('preset:enc_power', ctx);
  assert.equal(requests[0].encounterId, 'enc_power');
  assert.equal(requests[0].encounter.runtimeProfile, 'v2');
  assert.equal(requests[0].playerHp, 100);
  assert.equal(flags['status.hp'], 100);
  let persisted = reachable();
  assert.equal(persisted.knifeDurability, 100);
  assert.deepEqual(persisted.ammo, { pistol: { mag: 5, reserve: 6 }, shotgun: { mag: 3, reserve: 0 } });
  assert.equal(persisted.encounters.enc_power.cleared, false);
  assert.equal(persisted.encounters.enc_power.remainingEnemies?.[0].hp, 65);
  assert.equal(jumpedTo, 'lr_power_flee');
  assert.match(logs.at(-1) ?? '', /成功撤离/);

  await combatTag('preset:enc_power', ctx);
  assert.equal(requests[1].playerHp, 100, 're-entry must carry persisted hp');
  assert.equal(requests[1].enemiesSnapshot?.[0].hp, 65, 're-entry must carry persisted enemy hp');
  assert.equal(flags['status.hp'], 100);
  persisted = reachable();
  assert.equal(persisted.knifeDurability, 100);
  assert.deepEqual(persisted.ammo, { pistol: { mag: 2, reserve: 6 }, shotgun: { mag: 3, reserve: 0 } });
  assert.equal(persisted.encounters.enc_power.cleared, true);
  assert.equal(persisted.encounters.enc_power.remainingEnemies, null);
  assert.equal(jumpedTo, 'lr_power_win');
  assert.equal(
    depthCombatHooks.externalFunctions!.combat_is_cleared.handler(ctx, 'enc_power'),
    true,
  );
  assert.equal(
    depthCombatHooks.externalFunctions!.combat_remaining_enemies.handler(ctx, 'enc_power'),
    0,
  );

  await combatTag('preset:enc_entry_guard', ctx);
  assert.equal(requests[2].encounterId, 'enc_entry_guard');
  assert.equal(requests[2].encounter.runtimeProfile, undefined, 'legacy encounters stay classic in headless');
  assert.equal(flags['status.hp'], 96);
  persisted = reachable();
  assert.equal(persisted.knifeDurability, 90);
  assert.deepEqual(persisted.ammo, { pistol: { mag: 1, reserve: 6 }, shotgun: { mag: 3, reserve: 0 } });
  assert.equal(jumpedTo, 'lr_entry_combat_win');
  assert.equal(depthCombatHooks.externalFunctions!.combat_get_ammo.handler(ctx, 'pistol'), 7);
  for (const name of ['combat_add_ammo', 'combat_repair_knife', 'combat_reset_run']) {
    assert.equal(depthCombatHooks.externalFunctions![name].lookaheadSafe, false, `${name} must stay non-lookahead-safe`);
  }
});

test('worldToScreen and screenRayToWorld round-trip across depth tiers and camera angles', () => {
  const cameras = [
    { yaw: 0, pitch: 0, zoom: 1 },
    { yaw: -0.5, pitch: 0.25, zoom: 1.12 },
    { yaw: 0.4, pitch: -0.1, zoom: 1.22 },
  ];
  for (const depth of [9, 15, 50, 100]) {
    for (const worldX of [-1.2, 0, 1.2]) {
      for (const camera of cameras) {
        const point = { worldX, cameraX: 0.62, height: 1.1, depth };
        const screen = worldToScreen(point, camera);
        const back = screenRayToWorld(screen, camera, depth, point.cameraX);
        assert.ok(Math.abs(back.worldX - worldX) < 1e-6, `worldX depth ${depth}: ${back.worldX}`);
        assert.ok(Math.abs(back.height - point.height) < 1e-6, `height depth ${depth}: ${back.height}`);
      }
    }
  }

  const rect = getEnemyScreenRect(
    { depth: 50, slot: 2, state: 'APPROACH', worldX: 0, cameraX: 0.62 },
    DEFAULT_ENEMY_ARCHETYPES.infected,
  );
  const foot = worldToScreen(
    { worldX: 0, cameraX: 0.62, height: 0, depth: 50 },
    { yaw: 0, pitch: 0, zoom: 1 },
  );
  assert.ok(Math.abs(foot.x - rect.centerX) < 1e-6);
  assert.ok(Math.abs(foot.y - rect.footY) < 1e-6);
});

test('30/60/120 fps steps keep the same frame-collision hit result', () => {
  const run = (fps: number) => {
    const game = shoulderDuel(50);
    const enemy = game.enemies[0];
    const view = game.aimView!;
    game.setAimHeld(true);
    const frames = Math.round(0.2 * fps);
    for (let i = 0; i < frames; i += 1) game.update(1 / fps);
    const boxes = game.getHitboxes(game.getArchetype('infected'));
    for (let i = 0; i < 5; i += 1) {
      const rect = getPartScreenRect(game.screenRect(enemy), boxes.HEAD, enemy.depth, 'HEAD');
      view.turn((rect.x + rect.w / 2 - 480) / 1.47, (rect.y + rect.h / 2 - 290) / 1.47);
    }
    game.player.focus = 1;
    game.pressFire();
    for (let i = 0; i < Math.ceil(0.3 * fps); i += 1) game.update(1 / fps);
    return { part: enemy.lastHitPart, shots: game.stats.shotsFired, hpLost: enemy.maxHp - enemy.hp };
  };
  const results = [30, 60, 120].map(run);
  for (const result of results) {
    assert.equal(result.shots, 1);
    assert.equal(result.part, 'HEAD');
  }
  assert.ok(results[0].hpLost > 0);
  assert.ok(Math.abs(results[0].hpLost - results[2].hpLost) <= 2);
});

test('non-frame archetypes respect walls, muzzle blockage and cross-wall enemy attacks', () => {
  const base = loadCollisionCatalog();
  const wall = { id: 'test-screen-wall', x1: 400, y1: 0, x2: 400, y2: 580, depth: 5 };
  const blockedCatalog = { ...base, walls: [wall] };
  const options = {
    tactical: { terrain: 'open' as const },
    wave: [{ archetypeId: 'thrower' as const, slot: 0, depth: 60 }],
    tuning: { pistolBaseSpreadPx: 0, focusTimeSec: 0.1, alwaysAimTrackpad: true },
    seed: 'wall-shot-test',
  };

  const aimTorso = (game: DepthCombatEngine) => {
    const enemy = game.enemies[0];
    const box = getPartScreenRect(
      game.screenRect(enemy),
      DEFAULT_ENEMY_ARCHETYPES.thrower.hitboxes!.TORSO,
      enemy.depth,
      'TORSO',
    );
    game.setMousePos(box.x + box.w / 2, box.y + box.h / 2);
  };

  const blocked = new DepthCombatEngine({ ...options, collisionCatalog: blockedCatalog });
  blocked.setAimHeld(true);
  for (let i = 0; i < 12; i += 1) blocked.update(0.05);
  aimTorso(blocked);
  blocked.pressFire();
  assert.equal(blocked.stats.shotsFired, 0, 'muzzleBlocked must reject a wall-blocked line of fire');
  assert.equal(blocked.enemies[0].hp, blocked.enemies[0].maxHp);

  const open = new DepthCombatEngine(options);
  open.setAimHeld(true);
  for (let i = 0; i < 12; i += 1) open.update(0.05);
  aimTorso(open);
  open.pressFire();
  assert.equal(open.stats.shotsFired, 1);
  assert.ok(open.enemies[0].hp < open.enemies[0].maxHp);

  const meleeWall = { id: 'melee-wall', x1: 0, y1: 340, x2: 960, y2: 340, depth: 5 };
  const meleeCatalog = { ...base, walls: [meleeWall] };
  const meleeOptions = {
    tactical: { terrain: 'open' as const },
    wave: [{ archetypeId: 'infected' as const, slot: 2, depth: 9 }],
    seed: 'wall-melee-test',
  };
  const shielded = new DepthCombatEngine({ ...meleeOptions, collisionCatalog: meleeCatalog });
  for (let i = 0; i < 80; i += 1) shielded.update(0.05);
  assert.equal(shielded.player.hp, shielded.player.maxHp);
  assert.equal(shielded.stats.damageTaken, 0);

  const exposed = new DepthCombatEngine(meleeOptions);
  for (let i = 0; i < 80; i += 1) exposed.update(0.05);
  assert.ok(exposed.stats.damageTaken > 0);
});

test('debug overlay marks transparent cells, wall blocking and closer-enemy occlusion', () => {
  const catalog = loadCollisionCatalog();
  const frame = findFrameCollision(catalog, 'infected', 0)!;
  let transparentIndex = -1;
  for (let i = 0; i < frame.alphaMask.bits.length; i += 1) {
    if (frame.alphaMask.bits[i] === '0') {
      transparentIndex = i;
      break;
    }
  }
  assert.ok(transparentIndex >= 0);
  const gx = transparentIndex % frame.alphaMask.width;
  const gy = Math.floor(transparentIndex / frame.alphaMask.width);
  const opts = {
    tactical: { terrain: 'open' as const },
    wave: [{ archetypeId: 'infected' as const, slot: 2, depth: 50 }],
    tuning: { pistolBaseSpreadPx: 0, focusTimeSec: 0.1, enemySpeedScale: 0, alwaysAimTrackpad: true },
    seed: 'overlay-test',
  };
  const wall = { id: 'overlay-wall', x1: 0, y1: 300, x2: 960, y2: 300, depth: 5 };
  const blocked = new DepthCombatEngine({ ...opts, collisionCatalog: { ...catalog, walls: [wall] } });
  const enemy = blocked.enemies[0];
  const rect = blocked.screenRect(enemy);
  blocked.setMousePos(
    rect.x + ((gx + 0.5) * rect.w) / frame.alphaMask.width,
    rect.y + ((gy + 0.5) * rect.h) / frame.alphaMask.height,
  );
  const overlay = buildCombatDebugOverlay(blocked);
  assert.equal(overlay.wallCount, 1);
  const info = overlay.enemies[0];
  assert.equal(info.uid, enemy.uid);
  assert.equal(info.hasFrame, true);
  assert.equal(info.pose, 0);
  assert.equal(info.transparentCells + info.opaqueCells, 256);
  assert.ok(info.transparentCells > 0 && info.opaqueCells > 0);
  assert.equal(info.aimAlpha, 'transparent');
  assert.equal(info.aimPart, null);
  assert.equal(info.wallBlocked, true);

  const open = new DepthCombatEngine({ ...opts, collisionCatalog: catalog });
  const target = open.enemies[0];
  const targetRect = open.screenRect(target);
  const head = frame.parts.HEAD;
  open.setMousePos(
    targetRect.x + (head.x + head.w * 0.5) * targetRect.w,
    targetRect.y + (head.y + head.h * 0.5) * targetRect.h,
  );
  const openInfo = buildCombatDebugOverlay(open).enemies.find((entry) => entry.uid === target.uid)!;
  assert.equal(openInfo.aimAlpha, 'opaque');
  assert.equal(openInfo.aimPart, 'HEAD');
  assert.equal(openInfo.wallBlocked, false);

  const stacked = new DepthCombatEngine({
    ...opts,
    collisionCatalog: catalog,
    wave: [
      { archetypeId: 'infected', slot: 2, depth: 35 },
      { archetypeId: 'infected', slot: 2, depth: 20 },
    ],
  });
  const [far, near] = stacked.enemies;
  assert.notEqual(far.slot, undefined);
  const farInfo = buildCombatDebugOverlay(stacked).enemies.find((entry) => entry.uid === far.uid)!;
  assert.equal(farInfo.occludedBy, near.uid, 'closer enemy should occlude the far target head ray');
});

test('mixed encounter can be cleared with weapon-arm/head staggers and a parry without first-leg guarantee', () => {
  const catalog = loadLabCatalog();
  const preset = resolveCombatLabPreset(catalog, 'infected_thrower');
  const options = presetToEngineOptions(preset);
  assert.equal(options.guaranteeFirstLegStagger, false);
  const engine = new DepthCombatEngine({
    ...options,
    railIntro: undefined,
    tactical: {},
    wave: [
      { archetypeId: 'infected', slot: 1, depth: 44 },
      { archetypeId: 'thrower', slot: 4, depth: 52 },
    ],
    tuning: { ...options.tuning, pistolBaseSpreadPx: 0, focusTimeSec: 0.15, enemySpeedScale: 0 },
  });
  const infected = engine.enemies.find((enemy) => enemy.archetypeId === 'infected')!;
  const thrower = engine.enemies.find((enemy) => enemy.archetypeId === 'thrower')!;
  const aimPart = (enemy: typeof infected, part: 'HEAD' | 'WEAPON_ARM' | 'LEGS') => {
    const view = engine.aimView!;
    const boxes = engine.getHitboxes(engine.getArchetype(enemy.archetypeId));
    for (let i = 0; i < 8; i += 1) {
      const partRect = getPartScreenRect(engine.screenRect(enemy), boxes[part], enemy.depth, part);
      view.turn((partRect.x + partRect.w * 0.5 - 480) / 1.47, (partRect.y + partRect.h * 0.5 - 290) / 1.47);
    }
  };
  const calm = () => {
    for (let i = 0; i < 12; i += 1) engine.update(1 / 60);
  };
  const shoot = (enemy: typeof infected, part: 'HEAD' | 'WEAPON_ARM' | 'LEGS') => {
    engine.setAimHeld(true);
    aimPart(enemy, part);
    calm();
    aimPart(enemy, part);
    engine.pressFire();
    for (let i = 0; i < 14; i += 1) engine.update(1 / 60);
    aimPart(enemy, part);
  };

  // Route 1: break the thrower's weapon arm (permanent disarm + STAGGER_HEAD).
  shoot(thrower, 'WEAPON_ARM');
  assert.equal(thrower.disarmed, true);
  assert.equal(thrower.state, 'STAGGER_HEAD');
  assert.ok(engine.debugEvents.some((event) => event.type === 'STAGGER' && event.part === 'WEAPON_ARM'));

  // Route 2: head stagger on the infected, then a parry and melee execution.
  shoot(infected, 'HEAD');
  assert.ok(['STAGGER_HEAD', 'DEAD'].includes(infected.state));
  assert.ok(engine.debugEvents.some((event) => event.type === 'STAGGER' && event.part === 'HEAD'));
  assert.equal(
    engine.debugEvents.some((event) => event.type === 'STAGGER' && event.part === 'LEGS'),
    false,
    'first-leg stagger must not be required',
  );

  if (infected.state !== 'DEAD') {
    infected.depth = 8;
    infected.state = 'APPROACH';
    infected.stateTimer = 0;
    engine.player.state = 'IDLE_READY';
    engine.player.focus = 0;
    engine.setAimHeld(false);
    for (let i = 0; i < 200 && String(infected.state) !== 'PARRY_WINDOW'; i += 1) engine.update(1 / 60);
    assert.equal(infected.state, 'PARRY_WINDOW', 'close infected should offer a parry window');
    engine.pressGuard();
    assert.equal(infected.state, 'STAGGER_PARRIED');
    assert.ok(engine.stats.parries >= 1);
    assert.ok(engine.player.knifeDurability < 100);
    engine.releaseGuard();
    assert.ok(engine.getMeleeCandidate(), 'parried infected must be a melee candidate');
    engine.pressMelee();
    for (let i = 0; i < 40; i += 1) engine.update(1 / 60);
    assert.ok(engine.stats.meleeExecutions >= 1);
  }

  // Clean up both targets with focused headshots; the encounter must reach VICTORY.
  for (let guard = 0; guard < 12 && engine.matchStatus === 'PLAYING'; guard += 1) {
    const alive = engine.enemies.find((enemy) => enemy.state !== 'DEAD');
    if (!alive) break;
    if (engine.player.state === 'MELEE_EXECUTION') {
      for (let i = 0; i < 40; i += 1) engine.update(1 / 60);
      continue;
    }
    shoot(alive, 'HEAD');
  }
  for (let i = 0; i < 20 && engine.matchStatus === 'PLAYING'; i += 1) engine.update(1 / 60);
  assert.equal(engine.matchStatus, 'VICTORY');
  assert.equal(engine.stats.kills, 2);
  assert.equal(
    engine.debugEvents.some((event) => event.type === 'STAGGER' && event.part === 'LEGS'),
    false,
    'clear must not rely on leg stagger',
  );
});

test('combat rules module resolves weapon modifiers, slots, reach and parry conditions', () => {
  const spec = buildWeaponSpec(
    { ...DEFAULT_WEAPONS.pistol, baseSpreadPx: 30 },
    'pistol',
    19,
    { spreadMult: 0.72, reloadTimeMult: 0.65, magBonus: 4, dmgMult: 1.1, focusTimeMult: 0.68 },
  );
  assert.equal(spec.magSize, DEFAULT_WEAPONS.pistol.magSize + 4);
  assert.equal(spec.baseSpreadPx, 13.68);
  assert.equal(spec.dmg, Math.round(DEFAULT_WEAPONS.pistol.dmg * 1.1));
  assert.ok(spec.reloadTime < DEFAULT_WEAPONS.pistol.reloadTime);
  assert.equal(effectiveFocusTimeSec(0.55, { focusTimeMult: 0.68 }), 0.55 * 0.68);
  assert.equal(effectiveFocusTimeSec(0.1, undefined), 0.15);
  assert.equal(currentSpreadRadiusPx(spec, 1), 0);
  assert.ok(currentSpreadRadiusPx(DEFAULT_WEAPONS.shotgun, 1) > 0);
  assert.ok(currentSpreadRadiusPx(spec, 0.5) > currentSpreadRadiusPx(spec, 1));

  const enemies = [
    { uid: 'E1', state: 'APPROACH', slot: 2, depth: 40 },
    { uid: 'E2', state: 'APPROACH', slot: 1, depth: 42 },
    { uid: 'E3', state: 'DEAD', slot: 3, depth: 10 },
  ];
  assert.equal(reserveSlot(enemies, 2, 41, null), 3);
  assert.equal(reserveSlot(enemies, 2, 80, null), 2);
  assert.equal(closestEnemyDepth(enemies), 40);
  assert.equal(inMeleeReach(12, 0.4, { depth: 15, lateral: 0.65 }), true);
  assert.equal(inMeleeReach(12, 0.8, { depth: 15, lateral: 0.65 }), false);
  assert.equal(
    canParryTarget({
      isSpecialAttack: false,
      state: 'PARRY_WINDOW',
      depth: 9,
      strikeX: 0.3,
      playerX: 0,
      attackRangeDepth: 9,
      useReachRange: true,
      covered: false,
    }),
    true,
  );
  assert.equal(
    canParryTarget({
      isSpecialAttack: true,
      state: 'PARRY_WINDOW',
      depth: 9,
      strikeX: 0.3,
      playerX: 0,
      attackRangeDepth: 9,
      useReachRange: true,
      covered: false,
    }),
    false,
  );
});

test('combat stats summarise weapon ammo, knife durability and evacuation choice', () => {
  const solo = loadSoloPreset();
  const game = new DepthCombatEngine(presetToEngineOptions(solo, {
    tuning: { pistolBaseSpreadPx: 0, inputBufferSec: 0.3, focusTimeSec: 0.2 },
  }));
  game.setAimHeld(true);
  for (let i = 0; i < 12; i += 1) game.update(1 / 60);
  game.pressFire();
  assert.equal(game.stats.pistolShots, 1);
  assert.equal(game.stats.shotgunShots, 0);
  assert.equal(game.stats.knifeSpent, 0);
  assert.equal(game.stats.evacuated, false);

  const parry = new DepthCombatEngine({
    wave: [{ archetypeId: 'infected', slot: 2, depth: 18 }],
    seed: 'stats-parry',
  });
  for (let i = 0; i < 80 && parry.enemies[0].state !== 'PARRY_WINDOW'; i += 1) parry.update(0.05);
  assert.equal(parry.enemies[0].state, 'PARRY_WINDOW');
  parry.pressGuard();
  assert.equal(parry.stats.knifeSpent, 5);
  assert.equal(parry.player.knifeDurability, 95);

  const evac = new DepthCombatEngine({
    wave: [{ archetypeId: 'brute', slot: 2, depth: 82 }],
    seed: 'stats-evac',
  });
  evac.pressTurn180();
  for (let i = 0; i < 8; i += 1) evac.update(0.05);
  evac.setRetreatHeld(true);
  for (let i = 0; i < 450 && evac.matchStatus === 'PLAYING'; i += 1) evac.update(0.05);
  assert.equal(evac.matchStatus, 'EVACUATED');
  assert.equal(evac.stats.evacuated, true);
  assert.equal(evac.exportResult().stats.evacuated, true);
});

function benchmark(pack: 'fast' | 'shield' | 'bare') {
  const catalog = DepthCombatCatalogSchema.parse(
    yaml.parse(fs.readFileSync(new URL('../games/rpd-last-roll/combat.yaml', import.meta.url), 'utf8')),
  );
  return new Duel({
    encounterId: 'enc_power', encounter: catalog.encounters.enc_power,
    playerHp: 100, maxHp: 100, knifeDurability: 100, hasBarrier: true,
    ammo: { pistol: {mag: 2, reserve: 3}, shotgun: {mag: 0, reserve: 0} },
    availableWeapons: ['pistol'], enemiesSnapshot: null, medicalItems: [],
  },pack);
}

test('duel: same five rounds, three no-damage paths', () => {
  for (const [pack, bonus, time, ammo] of [
    ['fast','kick',6400,1], ['shield','kick',6600,2], ['shield','skip',11000,0],
  ] as const) {
    const b = benchmark(pack);
    b.resume();
    if (pack === 'fast') {
      b.target = 'hand';
      assert.equal(b.preview('hand'),'先手打断');
      b.advance(1600);
      b.target = 'legs';
    }
    b.advance(9999);
    assert.equal(b.phase,'danger');
    b.resume();
    b.advance(9999);
    assert.equal(b.phase,'knee');
    b.target = 'body';
    b.choose(bonus);
    b.advance(9999);
    b.resume();
    b.advance(9999);
    assert.deepEqual([b.outcome,b.elapsed,b.hp,b.ammo],['victory',time,100,ammo]);
    assert.equal(b.result().inventoryDelta.portable_barrier,pack === 'shield' ? -1 : undefined);
  }
});

test('duel: frozen progress, lethal tie, retreat through rest and empty magazine', () => {
  const b = benchmark('fast');
  b.hp = 35;
  b.target = 'hand';
  b.resume();
  b.advance(1000);
  b.hold = true;
  b.advance(400);
  assert.equal(b.progress,1000);
  b.hold = false;
  assert.match(b.preview('hand'),/敌先/);
  b.advance(600);
  assert.deepEqual([b.outcome,b.ammo],['defeated',5]);
  const retreat = benchmark('fast');
  retreat.target = 'hand';
  retreat.resume();
  retreat.advance(1600);
  retreat.leave();
  retreat.advance(4000);
  assert.deepEqual([retreat.elapsed,retreat.hp,retreat.outcome],[5100,65,'evacuated']);
  const empty = benchmark('shield');
  empty.ammo = 0;
  empty.leave();
  empty.advance(3000);
  assert.deepEqual([empty.shots,empty.blocks,empty.hp],[0,1,100]);
});

test('duel: preparation spends one resource, including a held immediate shot', () => {
  for (const action of ['fire', 'heal'] as const) {
    const b = benchmark('fast');
    b.request.medicalItems.push({ id: 'herb', name: '草药', healAmount: 40, count: 1 });
    b.resume();
    b.advance(3500);
    assert.equal(b.phase, 'knee');
    assert.equal(b.hp, 65);
    b.hold = true;
    b.target = 'body';
    b.choose(action);
    assert.deepEqual([b.ammo,b.hp,b.enemy,b.progress],action === 'fire' ? [2,65,40,0] : [3,100,70,0]);
    b.leave();
    b.advance(7000);
    assert.equal(b.result().inventoryDelta.herb,action === 'heal' ? -1 : undefined);
  }
});

test('duel: shotgun is selected before combat and only spends its own ammo', () => {
  const req = benchmark('fast').request;
  req.availableWeapons.push('shotgun');
  req.ammo.shotgun.mag = 3;
  const b = new Duel(req,'shield','shotgun');
  b.resume();
  b.advance(3500);
  b.resume();
  b.advance(2500);
  assert.equal(b.phase,'knee');
  b.choose('kick');
  b.target = 'body';
  b.advance(3000);
  assert.equal(b.outcome,'victory');
  assert.deepEqual(b.result().nextAmmo, { pistol: req.ammo.pistol, shotgun: { mag: 0, reserve: 0 } });
});
