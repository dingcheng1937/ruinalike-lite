import assert from 'node:assert/strict';
import test from 'node:test';
import { anatomyEncounter } from '../apps/spectrum-breach/sector04/anatomy.ts';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import {
  computeViewmodelViewport,
  extractViewmodelAction,
  hasBottomCoverage,
  projectViewmodelPoint,
  resolveStance,
  resolveWeaponRig,
  solveDualStancePose,
  solveSingleViewportOffset,
  Spring,
  STANDARD_HAND_POSES,
  unprojectViewmodelPoint,
  VIEWMODEL_BLEED_PX,
  ViewmodelDynamics,
  WEAPON_RIGS,
} from '../packages/modules/depth-combat/components/fps/viewmodel/index.ts';

function startAnatomyArena() {
  const { wave, room, loadout, magazines, firstWeapon } = anatomyEncounter();
  const run = new FpsRunController(42);
  run.board.placed = [];
  run.board.tray = [];
  run.board.rebuildOccupancy();
  for (const [id, x, y, count = 1] of loadout) {
    const [item] = run.board.addItemToTray(id, count);
    assert.ok(run.board.placeFromTray(item.uid, x, y, 0), id);
  }
  run.board.rebuildOccupancy();
  run.nextWave = wave;
  const c = run.startCombat('action-drill', room, magazines);
  c.setRpgCombatMode(true);
  assert.ok(c.selectSlot(c.slots.findIndex((s) => s.key === firstWeapon)));
  return c;
}

test('viewmodel · 临界阻尼弹簧跨帧率一致收敛且不超调', () => {
  const s30 = new Spring(0);
  const s60 = new Spring(0);
  const s120 = new Spring(0);
  for (let i = 0; i < 30; i++) s30.advance(1, 24, 1 / 30);
  for (let i = 0; i < 60; i++) s60.advance(1, 24, 1 / 60);
  for (let i = 0; i < 120; i++) s120.advance(1, 24, 1 / 120);
  assert.ok(Math.abs(s30.value - s60.value) < 1e-9);
  assert.ok(Math.abs(s60.value - s120.value) < 1e-9);
  assert.ok(s60.value > 0.999999 && s60.value <= 1);
});

test('viewmodel · 6 通道弹簧处理开火脉冲、格挡瞬时到位与低动态静默', () => {
  const dyn = new ViewmodelDynamics(1000, 0);
  const shot = dyn.step({
    nowMs: 1016,
    adsProgress: 0.6,
    blockActive: false,
    stamina: 100,
    moving: true,
    bladeReady: false,
    shotsFired: 1,
    reducedMotion: false,
    lookDeltaX: 18,
    lookDeltaY: -8,
    strafeInput: 1,
  });
  assert.ok(shot.recoil < -5, '开火脉冲应产生后坐位移');
  assert.ok(shot.flash > 0.7, '开火后 80 ms 内保持枪口光照');
  assert.ok(shot.swayX !== 0 && shot.bobY !== 0);

  const guarded = dyn.step({
    nowMs: 1032,
    adsProgress: 1,
    blockActive: true,
    stamina: 10,
    moving: false,
    bladeReady: false,
    shotsFired: 1,
    reducedMotion: false,
  });
  assert.ok(guarded.guardWeight >= 0.82, '格挡激活必须立即到达拦截线');
  assert.ok(guarded.adsWeight < 0.2, '举防时压低举枪居中权重');

  const released = dyn.step({
    nowMs: 1048,
    adsProgress: 0,
    blockActive: false,
    stamina: 10,
    moving: false,
    bladeReady: false,
    shotsFired: 1,
    reducedMotion: false,
  });
  assert.ok(released.guardWeight <= 0.22, '松开格挡不得残留遮挡下一拍');

  const low = new ViewmodelDynamics(2000, 0);
  const calm = low.step({
    nowMs: 2050,
    adsProgress: 0.8,
    blockActive: false,
    stamina: 0,
    moving: true,
    bladeReady: true,
    shotsFired: 1,
    reducedMotion: true,
    lookDeltaX: 30,
    strafeInput: 1,
  });
  assert.deepEqual([calm.recoil, calm.flash, calm.swayX, calm.swayY, calm.bobX, calm.bobY, calm.breath], [0, 0, 0, 0, 0, 0, 0]);
  assert.ok(calm.adsWeight > 0.5 && calm.fatigue > 0, '低动态保留举枪与低体语义');
});

test('viewmodel · 7 级动作优先级：格挡打断换弹、交互/抓抱强制接管、握持态按装备判定', () => {
  const c = startAnatomyArena();
  assert.equal(resolveStance(c), 'dual');
  assert.equal(extractViewmodelAction(c).kind, 'ready');

  assert.ok(c.requestReload());
  c.advanceFrame(100);
  const reloading = extractViewmodelAction(c);
  assert.equal(reloading.kind, 'reload');
  if (reloading.kind === 'reload') assert.ok(reloading.progress > 0 && reloading.progress < 1);

  c.requestGuard();
  c.advanceFrame(20);
  assert.equal(extractViewmodelAction(c).kind, 'guard');
  c.releaseGuard();
  c.advanceFrame(20);

  c.grabbedByUid = c.enemies[0].uid;
  assert.equal(resolveStance(c), 'override');
  assert.equal(extractViewmodelAction(c).kind, 'override');
  c.grabbedByUid = null;

  assert.equal(resolveWeaponRig('bow').stance, 'two_handed');
  assert.equal(resolveWeaponRig('crossbow').stance, 'two_handed');
  assert.equal(resolveWeaponRig('steel_pipe').stance, 'two_handed');
  assert.equal(resolveWeaponRig('combat_knife').stance, 'single');
  assert.equal(resolveWeaponRig('unarmed').stance, 'unarmed');
});

test('viewmodel · 武器注册表齐全，多纵横比坐标互逆且底部袖口出血不穿帮', () => {
  assert.equal(STANDARD_HAND_POSES.length, 7);
  for (const [id, rig] of Object.entries(WEAPON_RIGS)) {
    assert.equal(rig.id, id);
    assert.ok(rig.cels.ready, id + ' 缺少 ready 帧');
    assert.ok(rig.springHz.ads > 0 && rig.springHz.recoil > 0 && rig.springHz.sway > 0, id);
    if (rig.stance === 'two_handed') assert.ok(rig.support, id + ' 双手武器必须声明副手托点');
  }
  const viewports = [
    [1280, 720],
    [1024, 768],
    [2560, 1080],
    [960, 540],
    [768, 1024],
  ] as const;
  for (const [w, h] of viewports) {
    const vp = computeViewmodelViewport(w, h);
    const local = { x: 210, y: 522 };
    const screen = projectViewmodelPoint(vp, local);
    const back = unprojectViewmodelPoint(vp, screen);
    assert.ok(Math.abs(back.x - local.x) < 1e-9 && Math.abs(back.y - local.y) < 1e-9);
    assert.ok(hasBottomCoverage(vp, 582, VIEWMODEL_BLEED_PX), `${w}x${h} 底边覆盖`);
  }
  const off = solveSingleViewportOffset({
    width: 1280,
    height: 720,
    nowMs: 500,
    adsProgress: 0,
    moving: true,
    reducedMotion: true,
    hurtTimer: 0.16,
    hurtSide: 'left',
    switchLowered: 0,
    kickTimer: 0,
    fatigue: 0,
  });
  assert.equal(off.x, 640);
  assert.equal(off.y, 0);
});

test('viewmodel · 双通道姿态求解：换弹隐刀、精防对齐接触点并延展袖口、短刺落空偏离准星', () => {
  const vp = computeViewmodelViewport(1280, 720);
  const dyn = new ViewmodelDynamics(0, 0);
  const readyDyn = dyn.step({
    nowMs: 16,
    adsProgress: 0,
    blockActive: false,
    stamina: 100,
    moving: false,
    bladeReady: false,
    shotsFired: 0,
    reducedMotion: true,
  });
  const midReload = solveDualStancePose({
    vp,
    dyn: readyDyn,
    action: { kind: 'reload', weapon: 'sls_pistol', progress: 0.5 },
    recoveryTotalMs: 400,
    bladeHasTarget: false,
    rightHandEmpty: false,
    parry: false,
    defended: false,
    defenseAgeMs: Infinity,
    blockActive: false,
  });
  assert.equal(midReload.knifeHide, 1);
  assert.equal(midReload.knifeTransform.visible, false);

  const guardDyn = dyn.step({
    nowMs: 32,
    adsProgress: 0,
    blockActive: true,
    stamina: 100,
    moving: false,
    bladeReady: false,
    shotsFired: 0,
    reducedMotion: true,
  });
  const parryPose = solveDualStancePose({
    vp,
    dyn: guardDyn,
    action: { kind: 'guard', weapon: 'sls_pistol', age: 20 },
    recoveryTotalMs: 400,
    bladeHasTarget: false,
    rightHandEmpty: false,
    parry: true,
    defended: true,
    defenseAgeMs: 20,
    blockActive: true,
    contactLocal: { x: 40, y: 310 },
  });
  assert.equal(parryPose.knifeLabel, 'parry');
  assert.equal(parryPose.extendKnifeCuff, true);

  const hitThrust = solveDualStancePose({
    vp,
    dyn: readyDyn,
    action: { kind: 'windup', weapon: 'sls_pistol', tool: 'knife', heavy: false, progress: 0.9, lift: 0 },
    recoveryTotalMs: 400,
    bladeHasTarget: true,
    rightHandEmpty: false,
    parry: false,
    defended: false,
    defenseAgeMs: Infinity,
    blockActive: false,
  });
  const missThrust = solveDualStancePose({
    vp,
    dyn: readyDyn,
    action: { kind: 'windup', weapon: 'sls_pistol', tool: 'knife', heavy: false, progress: 0.9, lift: 0 },
    recoveryTotalMs: 400,
    bladeHasTarget: false,
    rightHandEmpty: false,
    parry: false,
    defended: false,
    defenseAgeMs: Infinity,
    blockActive: false,
  });
  assert.equal(hitThrust.knifeCel, 'stab');
  assert.ok(missThrust.knifeTransform.x > hitThrust.knifeTransform.x + 150, '超距短刺必须收在准星右下方');
  assert.ok(missThrust.knifeTransform.y > hitThrust.knifeTransform.y + 80);
});
