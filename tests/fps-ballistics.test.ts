import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { bowOffset, crossbowTension, manualCycleDelay } from '../packages/modules/depth-combat/engine/firearm-motion.ts';
import { GridCaseCatalogSchema } from '../packages/schema/grid-case.ts';
import {
  FPS_JUICE_PRESETS,
  V2_SPECTRUM_WEAPONS,
  resolveRe4WeaponSpec,
} from '../packages/modules/depth-combat/engine/fps-weapons.ts';
import {
  computeEffectiveSpread,
  computeZoom,
  createFpsAimState,
  createTargetStatus,
  queryHitboxes,
  resolveChainLightningTargets,
  getAimScreenPos,
  samplePelletPoints,
  spectrumShotPoints,
  screenToWorld,
  stepFpsAim,
  stepProjectiles,
  stepTargetStatus,
  worldToScreen,
} from '../packages/modules/depth-combat/engine/fps-ballistics.ts';
import { Re4ArenaEngine } from '../tools/combat-lab/re4-arena-engine.ts';

test('manual cycles follow weapon action and crossbow tension follows interrupted reload', () => {
  assert.equal(manualCycleDelay('m14_dmr'), 0);
  assert.equal(manualCycleDelay('m24_sniper'), .26);
  assert.equal(manualCycleDelay('m870_shotgun'), .2);
  const aim = { reloading: true, reloadDuration: 1.8, reloadTimer: .9 };
  const mid = crossbowTension(false, aim);
  assert.ok(mid > 0 && mid < 1);
  assert.equal(crossbowTension(false, { ...aim, reloading: false }), 0);
  assert.equal(crossbowTension(true, { ...aim, reloading: false }), 1);
  for (const reloadTimer of [1.8, 1.35, .9, .45, .2, 0]) {
    const frame = { ...aim, reloadTimer, adsProgress: 0 };
    const catchY = 70 + 102 * crossbowTension(false, frame);
    assert.ok(.5 + bowOffset(false, frame).y + catchY / 710 < 1, 'winding catch is on screen');
  }
});

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gridRaw = fs.readFileSync(path.join(root, 'games/rpd-last-roll/grid-case.yaml'), 'utf8');
const catalog = GridCaseCatalogSchema.parse(yaml.load(gridRaw));

test('worldToScreen and screenToWorld are inverse across ADS zoom levels', () => {
  const viewport = { width: 1280, height: 720, worldW: 1280, worldH: 720, baseScale: 1 };
  const samplePoints = [
    { x: 335, y: 528 },
    { x: 640, y: 360 },
    { x: 935, y: 448 },
    { x: 500, y: 340 },
  ];
  for (const zoom of [1.0, 1.28, 2.65]) {
    const cam = { camX: 612, camY: 345, zoom, shakeX: 4.5, shakeY: -3.2 };
    for (const pt of samplePoints) {
      const s = worldToScreen(pt.x, pt.y, viewport, cam);
      const back = screenToWorld(s.x, s.y, viewport, cam);
      assert.ok(Math.abs(back.x - pt.x) < 1e-4, `x mismatch at zoom ${zoom}`);
      assert.ok(Math.abs(back.y - pt.y) < 1e-4, `y mismatch at zoom ${zoom}`);
    }
  }
  assert.ok(computeZoom(V2_SPECTRUM_WEAPONS[3], 1) > 2.6);
});

test('Spectrum single shots use the visible center through sway, recoil and bloom', () => {
  const aim = createFpsAimState();
  const juice = FPS_JUICE_PRESETS.tactical;
  const pistol = resolveRe4WeaponSpec('sls_pistol');
  const shotgun = resolveRe4WeaponSpec('m870_shotgun');
  const input = { mouseX: 420, mouseY: 287 };
  Object.assign(aim, { adsProgress: 1, swayX: 4, swayY: -5, recoilPitch: -12, recoilYaw: 3 });
  const dot = getAimScreenPos(input, aim);
  assert.deepEqual(dot, { x: 426.7, y: 271.2 });
  for (const focusProgress of [0, 0.5, 1]) {
    for (const bloom of [0, pistol.maxBloom]) {
      Object.assign(aim, { focusProgress, bloom });
      assert.deepEqual(spectrumShotPoints(dot, pistol, aim, juice), [{ sx: dot.x, sy: dot.y }]);
      const pellets = spectrumShotPoints(dot, shotgun, aim, juice);
      assert.equal(pellets.length, 8);
      assert.ok(pellets.every(p =>
        Math.hypot(p.sx - dot.x, p.sy - dot.y) <= computeEffectiveSpread(shotgun, aim, juice)
      ));
    }
  }
});

test('Spectrum railgun needs an explicit trigger and never charges just by aiming', () => {
  const state = createFpsAimState();
  const rail = V2_SPECTRUM_WEAPONS.find(w => w.paradigm === 'charge_pierce');
  assert.ok(rail);
  const step = (trigger: 'primary' | 'released') => stepFpsAim(state, rail, FPS_JUICE_PRESETS.tactical,
    { mouseX: 320, mouseY: 220, mouseDown: trigger === 'primary', rmbActive: true,
      shiftDown: false, trigger }, 0.3,
    { width: 1280, height: 720, worldW: 1280, worldH: 720, baseScale: 1 }, { allowAds: true });
  step('released');
  assert.equal(state.railCharge, 0);
  step('primary');
  assert.ok(step('released').firedRailCharge > 0.25);
  assert.equal(step('released').firedRailCharge, 0);
  state.heat = 100;
  state.overheated = true;
  step('primary');
  assert.equal(state.railCharge, 0);
  state.overheated = false;
  state.fireCooldown = 1;
  step('primary');
  assert.equal(state.railCharge, 0);
});

test('sustained frost stops mana regeneration and a meteor requires a full cast', () => {
  const state = createFpsAimState();
  const step = (id: string, trigger: 'primary' | 'alternate' | 'released') =>
    stepFpsAim(state, V2_SPECTRUM_WEAPONS.find(w => w.id === id)!, FPS_JUICE_PRESETS.tactical,
      { mouseX: 320, mouseY: 220, mouseDown: trigger === 'primary', rmbActive: true,
        shiftDown: false, trigger }, .05,
      { width: 1280, height: 720, worldW: 1280, worldH: 720, baseScale: 1 }, { allowAds: true });
  state.mana = 50;
  step('frost_prism', 'primary');
  assert.equal(state.mana, 50);
  step('frost_prism', 'released');
  assert.ok(state.mana > 50);
  state.mana = 26;
  step('fire_tome', 'alternate');
  assert.equal(state.fireCharge, 0);
  state.mana = 28;
  state.fireCooldown = .5;
  step('fire_tome', 'alternate');
  assert.equal(state.fireCharge, 0);
  state.fireCooldown = 0;
  step('fire_tome', 'alternate');
  assert.ok(state.fireCharge > 0);
});

test('RE4R dynamic crosshair focus and attachment mapping (laser/speed_loader/choke)', () => {
  const basePistol = resolveRe4WeaponSpec('sls_pistol');
  const laserPistol = resolveRe4WeaponSpec('sls_pistol', {
    spreadMult: 0.75,
    focusTimeMult: 0.7,
    activeLabels: ['激光瞄具 → 银鹰手枪'],
  });
  const loaderPistol = resolveRe4WeaponSpec('sls_pistol', {
    reloadTimeMult: 0.65,
    magBonus: 4,
  });
  const chokeShotgun = resolveRe4WeaponSpec('m870_shotgun', {
    spreadMult: 0.7,
    dmgMult: 1.15,
  });

  assert.equal(loaderPistol.magSize, basePistol.magSize + 4);
  assert.ok(loaderPistol.reloadTime < basePistol.reloadTime * 0.7);
  assert.equal(laserPistol.hasLaser, true);
  assert.ok(laserPistol.focusDuration < basePistol.focusDuration * 0.4);
  assert.ok(chokeShotgun.adsSpread < resolveRe4WeaponSpec('m870_shotgun').adsSpread);
  assert.ok(chokeShotgun.damage > resolveRe4WeaponSpec('m870_shotgun').damage);

  const state = createFpsAimState();
  state.adsProgress = 1;
  state.focusProgress = 0;
  const unfocused = computeEffectiveSpread(basePistol, state, FPS_JUICE_PRESETS.tactical);
  state.focusProgress = 1;
  const focused = computeEffectiveSpread(basePistol, state, FPS_JUICE_PRESETS.tactical);
  assert.ok(focused < unfocused);

  // Breath hold stamina drains and sway freezes while holding Shift in ADS scope
  const sniper = V2_SPECTRUM_WEAPONS[3];
  const vp = { width: 1280, height: 720, worldW: 1280, worldH: 720, baseScale: 1 };
  const s2 = createFpsAimState();
  s2.adsProgress = 1;
  const beforeStam = s2.breathStamina;
  stepFpsAim(s2, sniper, FPS_JUICE_PRESETS.tactical, { mouseX: 640, mouseY: 360, mouseDown: false, rmbActive: true, shiftDown: true }, 0.5, vp);
  assert.equal(s2.holdingBreath, true);
  assert.ok(s2.breathStamina < beforeStam);
});

test('Re4ArenaEngine true miss consumes ammo, reload refills from reserve', () => {
  const arena = new Re4ArenaEngine(catalog, 'mixed', 'rpd_case');
  const startMag = arena.activeAmmo!.mag;
  const startHp = arena.enemies[0].hp;

  const missEvents = arena.fireWeapon(arena.activeWeapon, []);
  assert.equal(missEvents[0].kind, 'miss');
  assert.equal(arena.activeAmmo!.mag, startMag - 1);
  assert.equal(arena.stats.shotsFired, 1);
  assert.equal(arena.stats.misses, 1);
  assert.equal(arena.stats.shotsHit, 0);
  assert.equal(arena.enemies[0].hp, startHp);

  const reserveBefore = arena.activeAmmo!.reserve;
  const loaded = arena.completeReload();
  assert.equal(loaded, 1);
  assert.equal(arena.activeAmmo!.mag, startMag);
  assert.equal(arena.activeAmmo!.reserve, reserveBefore - 1);
});

test('M870 8 pellets aggregate damage and apply knockback only once per target', () => {
  const arena = new Re4ArenaEngine(catalog, 'near', 'rpd_case');
  arena.selectSlot(1); // M870
  const foe = arena.enemies[0];
  foe.distance = 4.0;
  const startDist = foe.distance;
  const pellets = samplePelletPoints({ x: 500, y: 300 }, arena.activeWeapon, createFpsAimState(), FPS_JUICE_PRESETS.tactical, () => 0.5);
  assert.equal(pellets.length, 8);

  const hits = Array.from({ length: 8 }, () => ({ enemyUid: foe.uid, part: 'body' as const }));
  const evs = arena.fireWeapon(arena.activeWeapon, hits);
  assert.equal(evs.length, 1);
  assert.ok(foe.hp < foe.spec.maxHp);
  // Single shotgun knockback is 1.5m (NOT 8 * 1.5m = 12m)
  assert.ok(Math.abs(foe.distance - (startDist + 1.5)) < 0.05, `expected single knockback, got ${foe.distance - startDist}`);
});

test('Legs stagger -> kneel -> F execute, and yellow-window Space perfect parry', () => {
  const arena = new Re4ArenaEngine(catalog, 'near', 'rpd_case');
  const foe = arena.enemies[0];
  // Shoot legs twice to break stance
  arena.fireWeapon(arena.activeWeapon, [{ enemyUid: foe.uid, part: 'legs' }]);
  arena.fireWeapon(arena.activeWeapon, [{ enemyUid: foe.uid, part: 'legs' }]);
  assert.ok(foe.downMs > 0, 'enemy should be kneeling after stance break');
  assert.equal(arena.getExecutionTarget()?.uid, foe.uid);

  const execEv = arena.triggerExecute();
  assert.equal(execEv?.kind, 'execute');
  assert.equal(arena.stats.executions, 1);
  assert.ok(foe.hp < foe.spec.maxHp - 90);

  // Test yellow-window melee perfect parry
  const foe2 = arena.enemies[1];
  foe2.distance = foe2.spec.range;
  foe2.restMs = 0;
  foe2.chargeMs = foe2.spec.windupMs - 100;
  assert.equal(arena.isEnemyInYellowWindow(foe2), true);
  arena.triggerGuard();
  const stepEvents = arena.step(0.15);
  assert.ok(stepEvents.some((e) => e.kind === 'parry'));
  assert.equal(arena.stats.parries, 1);
  assert.equal(arena.hp, arena.maxHp);
});

test('v2 paradigms: pierce, chain lightning, flashbang, freeze+shatter, burn DoT, projectiles', () => {
  // 1. Multi-target hitbox penetration
  const boxes = [
    { id: 'front', depth: 4, boxes: [{ part: 'body', x: 10, y: 10, w: 50, h: 100, priority: 1 }] },
    { id: 'back', depth: 8, boxes: [{ part: 'head', x: 10, y: 10, w: 50, h: 100, priority: 3 }] },
  ];
  assert.equal(queryHitboxes(25, 30, boxes, false).length, 1);
  assert.equal(queryHitboxes(25, 30, boxes, true).length, 2);

  // 2. Chain lightning jumps up to 3 nearby targets
  const chain = resolveChainLightningTargets(
    { id: 'a', x: 0, y: 0 },
    [
      { id: 'b', x: 100, y: 0 },
      { id: 'c', x: 200, y: 0 },
      { id: 'd', x: 300, y: 0 },
      { id: 'e', x: 400, y: 0 },
    ],
    3,
    180,
  );
  assert.deepEqual(chain.map((c) => c.id), ['b', 'c', 'd']);

  // 3. Burn DoT & freeze slowdown
  const status = createTargetStatus();
  status.burnTimer = 2;
  status.burnTick = 0.2;
  status.frozenTimer = 1;
  const sRes = stepTargetStatus(status, 0.3);
  assert.equal(sRes.burnDamage, 12);
  assert.equal(sRes.slowMult, 0);

  // 4. Freeze + Ice Lance 2.8x shatter in Re4ArenaEngine
  const arena = new Re4ArenaEngine(catalog, 'near', 'v2_experimental');
  const foe = arena.enemies[0];
  const hpBefore = foe.hp;
  foe.frozenTimer = 2.0;
  foe.chill = 100;
  const evs = arena.fireWeapon(arena.activeSpecs.frost_prism, [{ enemyUid: foe.uid, part: 'body' }], {
    consumeResource: false,
    damageMult: 4,
    apOverride: true,
    shatter: true,
  });
  assert.ok(evs.some((e) => e.kind === 'shatter'));
  assert.equal(arena.stats.shatters, 1);
  assert.ok(hpBefore - foe.hp >= 90);

  // 5. Flashbang blinds entire corridor
  const flashEv = arena.triggerFlashbang();
  assert.equal(flashEv.kind, 'flash');
  assert.ok(arena.blindMs >= 3000);

  // 6. Bezier missile projectile completes and reports impact
  const projs = [
    {
      type: 'missile' as const,
      x: 0,
      y: 0,
      p0x: 0,
      p0y: 0,
      cx: 50,
      cy: -100,
      tx: 100,
      ty: 0,
      vx: 0,
      vy: 0,
      g: 0,
      t: 0,
      speed: 2,
      life: 1,
      maxLife: 1,
      damage: 40,
      radius: 5,
      aoeRadius: 0,
    },
  ];
  const impacts = stepProjectiles(projs, 0.6);
  assert.equal(impacts.length, 1);
  assert.equal(projs.length, 0);
});

test('spring sway recoil, smooth knockback visualDistance, decals, and incoming axe intercept/parry', () => {
  const arena = new Re4ArenaEngine(catalog, 'mixed', 'rpd_case');
  const e1 = arena.enemies[0];
  const distBefore = e1.distance;

  arena.fireWeapon(arena.activeWeapon, [
    { enemyUid: e1.uid, part: 'head', lx: 90, ly: 95, wx: 420, wy: 290 },
  ]);
  assert.ok(Math.abs(e1.swayVel) > 0, 'hit must impart spring sway velocity');
  assert.equal(e1.decals.length, 1, 'hit must store local body decal');
  assert.ok(e1.distance > distBefore, 'target distance increases on knockback');
  assert.ok(e1.visualDistance < e1.distance, 'visualDistance smoothly lags behind target distance');

  // Step simulation so sway rotates and visualDistance catches up smoothly
  arena.step(0.08);
  assert.ok(Math.abs(e1.swayAngle) > 0);
  assert.ok(e1.visualDistance > distBefore && e1.visualDistance < e1.distance);

  // Thrower launches a physical rotating axe -> shoot down midair
  const thrower = arena.enemies[1];
  thrower.distance = thrower.spec.range;
  thrower.restMs = 0;
  thrower.chargeMs = thrower.spec.windupMs - 20;
  const throwEvs = arena.step(0.04);
  assert.ok(throwEvs.some((e) => e.kind === 'axe_throw'));
  assert.equal(arena.incomingAxes.length, 1);

  const axeId = arena.incomingAxes[0].id;
  const intEv = arena.interceptAxe(axeId, 640, 320);
  assert.equal(intEv?.kind, 'axe_intercept');
  assert.equal(arena.incomingAxes.length, 0);
  assert.equal(arena.stats.axesShotDown, 1);

  // Launch second axe -> SPACE perfect parry deflects with zero damage
  thrower.restMs = 0;
  thrower.chargeMs = thrower.spec.windupMs - 20;
  arena.step(0.04);
  assert.equal(arena.incomingAxes.length, 1);
  arena.incomingAxes[0].progress = 0.85;
  assert.equal(arena.isAxeInYellowWindow(arena.incomingAxes[0]), true);
  arena.triggerGuard();
  const hpBefore = arena.hp;
  const parryEvs = arena.step(0.25);
  assert.ok(parryEvs.some((e) => e.kind === 'parry'));
  assert.equal(arena.hp, hpBefore);
  assert.equal(arena.stats.parries, 1);
});

test('audio freeze redline: zero Web Audio API or volume/SFX controls in new 2D FPS files', () => {
  const files = [
    'packages/modules/depth-combat/engine/fps-weapons.ts',
    'packages/modules/depth-combat/engine/fps-ballistics.ts',
    'packages/modules/depth-combat/components/hud/fps-sprite-collider.ts',
    'packages/modules/depth-combat/components/hud/fps-vfx.ts',
    'packages/modules/depth-combat/components/hud/fps-viewmodel.ts',
    'tools/combat-lab/range-targets.ts',
    'tools/combat-lab/RangeLab.vue',
    'tools/combat-lab/re4-arena-engine.ts',
    'tools/combat-lab/Re4Arena.vue',
  ];
  const forbidden = /AudioContext|webkitAudioContext|createOscillator|optSfx|optVolume|TacticalAudio/;
  for (const rel of files) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.ok(!forbidden.test(content), `forbidden audio marker found in ${rel}`);
  }
});
