import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { anatomyEncounter, defaultTrial } from '../apps/spectrum-breach/sector04/anatomy.ts';
import { scavengerEncounter, type MutationMode } from '../apps/spectrum-breach/sector04/duel3d/night/scavenger.ts';
import { paperMotion, sweepView } from '../apps/spectrum-breach/sector04/duel3d/night/paper-motion.ts';
import { nightReview, withReview } from '../apps/spectrum-breach/sector04/duel3d/night/review.ts';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import type { ArenaEvent, FpsArenaEngine } from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import type { EyeSide } from '../packages/modules/depth-combat/engine/enemy-revival.ts';
import { impactMaterials, pelletHitsAt } from '../packages/modules/depth-combat/components/fps/ranged-hits.ts';
import { FpsVfxPool } from '../packages/modules/depth-combat/components/hud/fps-vfx.ts';

function setup(mode: MutationMode | 'original' = 'always', seed = 42) {
  const { wave, room, loadout, magazines, firstWeapon } = mode === 'original' ?
    anatomyEncounter() : scavengerEncounter(defaultTrial, mode);
  const run = new FpsRunController(seed);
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
  assert.ok(c.selectSlot(c.slots.findIndex(s => s.key === firstWeapon)));
  return c;
}
function step(c: FpsArenaEngine, ms: number) {
  const events: ArenaEvent[] = [];
  for (let n = 0; n < ms; n += 10) events.push(...c.advanceFrame(10).events);
  return events;
}
function shot(c: FpsArenaEngine, eye?: EyeSide, part: 'head' | 'hand' | 'body' = 'head') {
  const hits = pelletHitsAt({ hits: [{ layout: { enemy: c.enemies[0] }, part, eye, lx: 80, ly: 110 }] },
    { x: 640, y: 360 });
  return c.commitUnifiedRangedFire(c.activeWeapon, hits, { focused: true });
}

test('S13 · 复用 S12 的实际 GLB，S09–11 装备、原斧手、种子与弹药隔离', () => {
  const bytes = (path: string) => readFileSync(new URL('../' + path + '/paper-scavenger.glb', import.meta.url));
  assert.ok(bytes('apps/spectrum-breach/sector04/duel3d/night')
    .equals(bytes('tools/experiments/sector04-blender/paper-scavenger')));
  const paper = setup(), original = setup('original');
  assert.deepEqual([paper.corridor?.room?.forwardWall, original.corridor?.room?.forwardWall], [28, 12]);
  assert.deepEqual(paper.paired, original.paired);
  assert.deepEqual([paper.activeAmmo?.mag, paper.activeAmmo?.reserve, original.activeAmmo?.reserve], [1, 39, 6]);
  assert.equal(paper.knife, original.knife);
  assert.deepEqual([paper.enemies[0].hp, original.enemies[0].hp], [1000, 250]);
  assert.equal(original.enemies[0].revival, undefined);
  assert.equal(shot(original, 'right').events[0]?.dmg, shot(paper, 'right').events[0]?.dmg);
  assert.equal(original.enemies[0].revival, undefined);
  assert.equal(setup().enemies[0].revival?.eye, undefined);
});

test('S13 · 连续两枪打头仍可尝试点睛，第三枪命中眼白保留标记', () => {
  for (let seed = 1; seed <= 16; seed++) {
    const c = setup('always', seed), e = c.enemies[0];
    assert.ok(c.requestReload());
    step(c, 1800);
    for (let i = 0; i < 2; i++) {
      assert.ok(shot(c).fired);
      step(c, 440);
    }
    assert.ok(e.hp > 0 && e.revival?.torn && !e.revival.eye);
    assert.ok(shot(c, 'left').fired);
    assert.deepEqual([e.revival.phase, e.revival.eye, c.knife], ['standing', 'left', 60]);
  }
});

test('S13 · 纸屑让开准星，保留原版斧手和护甲的命中特效', () => {
  const mat = (c: FpsArenaEngine) => impactMaterials(c, { x: 640, y: 360 },
    { hits: [{ layout: { enemy: c.enemies[0] }, part: 'head', lx: 80, ly: 110 }] },
    { width: 1280, height: 720, worldW: 1280, worldH: 720, baseScale: 1 })[0];
  const c = setup(), vfx = new FpsVfxPool();
  assert.equal(mat(setup('original')), 'head');
  assert.equal(mat(c), 'paper');
  vfx.impact(640, 360, mat(c));
  vfx.step(.2, .2);
  assert.ok(vfx.particles.length && vfx.particles.every(p => p.kind === 'paper' && Math.abs(p.x - 640) > 10));
  vfx.step(.55, .55);
  assert.equal(vfx.particles.length, 0);
  c.enemies[0].shieldHp = 1;
  assert.equal(mat(c), 'metal');
  assert.equal(mat(sweep()), 'paper');
});

test('S13 · 验证射击结算才点睛，换弹、短刺、躯干、超距与头部伤口独立', () => {
  const c = setup(), e = c.enemies[0];
  c.requestReload();
  assert.equal(shot(c, 'left').fired, false);
  assert.equal(e.revival?.eye, undefined);
  step(c, 1800);
  assert.ok(shot(c, 'right', 'body').fired);
  assert.equal(e.revival?.eye, undefined);
  assert.ok(!e.revival?.torn);
  step(c, 440);
  assert.ok(shot(c).fired);
  assert.ok(e.revival?.torn);
  assert.equal(e.revival?.eye, undefined);
  step(c, 440);
  assert.ok(shot(c, 'left').fired);
  assert.deepEqual([e.revival?.eye, e.revival?.phase, e.revival?.torn], ['left', 'standing', true]);
  const stab = setup(), t = stab.enemies[0];
  t.distance = t.visualDistance = 1.1;
  assert.ok(stab.requestMeleeAttack('quick_knife', { hit: {
    enemyUid: t.uid, part: 'head', lx: 80, ly: 30, wx: 640, wy: 360,
  } }).started);
  step(stab, 150);
  assert.ok(t.revival?.torn);
  assert.equal(t.revival?.eye, undefined);
  const far = setup();
  far.enemies[0].distance = 30;
  shot(far, 'right');
  assert.equal(far.enemies[0].revival?.eye, undefined);
});

test('S13 · 双侧点睛与致命枪同帧，滑坐和爆开不提前清场，起身仅一次，沿用本局资源', () => {
  for (const side of ['right', 'left'] as const) {
    const c = setup(), e = c.enemies[0], s = e.revival!;
    const hud = withReview(() => {});
    e.hp = 1;
    const hit = shot(c, side);
    hud.observe?.(c, hit.events);
    assert.deepEqual([s.eye, s.phase, e.hp, c.livingEnemies.length, c.corridor?.cleared],
      [side, 'fallen', 0, 0, false]);
    assert.ok(!s.torn);
    assert.equal(paperMotion(e, c.elapsedMs).clip, 11);
    step(c, 1490);
    c.paused = true;
    step(c, 900);
    c.paused = false;
    assert.equal(c.elapsedMs, 1490);
    assert.ok(!c.corridor!.cleared);
    step(c, 10);
    hud.observe?.(c, []);
    assert.equal(s.phase, 'split');
    assert.equal(paperMotion(e, c.elapsedMs).clip, 12);
    c.corridor!.key('KeyW', true);
    step(c, 1210);
    assert.ok(e.distance >= 1.55 - 1e-6);
    assert.equal(c.livingEnemies.length, 0);
    c.corridor!.release();
    step(c, 10);
    hud.observe?.(c, []);
    assert.equal(c.livingEnemies[0], e);
    assert.deepEqual([s.phase, s.eye, e.hp, c.activeAmmo?.mag, c.activeAmmo?.reserve, c.knife],
      ['risen', side, 104, 0, 39, 60]);
    assert.equal(paperMotion(e, c.elapsedMs).clip, 13);
    assert.deepEqual(nightReview(c).map(r => r.action).slice(1, 5),
      [side === 'right' ? '右眼点睛' : '左眼点睛', '脱手滑坐', '纸头爆开', '异变起身']);
    assert.ok(c.requestReload());
    step(c, 1800);
    e.hp = 1;
    assert.ok(shot(c, side === 'right' ? 'left' : 'right').fired);
    assert.equal(s.eye, side);
    assert.equal(s.phase, 'defeated');
    step(c, 900);
    assert.equal(e.hp, 0);
    assert.ok(c.corridor!.cleared);
    c.corridor!.key('KeyW', true);
    step(c, 1200);
    assert.ok(e.distance < 1.55, '彻底击败后不再保留异变起身所需的空间');
  }
});

test('S13 · 未点睛绝不异变，点睛不变对照仍显示黑眼滑坐，八成模式只在致死时抽一次', () => {
  for (const [mode, eye] of [['always', undefined], ['never', 'left']] as const) {
    const c = setup(mode), e = c.enemies[0];
    e.hp = 1;
    shot(c, eye);
    assert.deepEqual([e.revival!.eye, e.revival!.willRise, e.revival!.phase], [eye, false, 'fallen']);
    step(c, 1490);
    assert.ok(!c.corridor!.cleared);
    step(c, 10);
    assert.ok(c.corridor!.cleared);
    assert.equal(c.livingEnemies.length, 0);
  }
  const outcomes = new Set<boolean>();
  for (let seed = 1; seed <= 16; seed++) {
    const c = setup('chance', seed), e = c.enemies[0];
    assert.equal(e.revival!.rule.chance, .8);
    e.hp = 1;
    shot(c, 'left');
    const draw = e.revival!.willRise!;
    outcomes.add(draw);
    step(c, 3000);
    assert.equal(e.hp > 0, draw);
    assert.equal(c.corridor!.cleared, !draw);
  }
  assert.equal(outcomes.size, 2);
});

function sweep() {
  const c = setup(), e = c.enemies[0];
  e.hp = 1;
  shot(c, 'right');
  c.requestReload();
  while (!e.chargeMs && c.elapsedMs < 7500) step(c, 10);
  assert.equal(e.tacticalAttack?.height, 'low');
  assert.equal(e.tacticalAttack?.name, '贴地横扫');
  assert.equal(e.tacticalAttack?.isGrab, undefined);
  assert.equal(e.tacticalAttack?.windupMs, 800);
  return c;
}

test('S13 · 松手和精防窗口一致，横扫一次结算，蹲下挨打，后退挥空，早防与精防有别', () => {
  for (const response of ['still', 'crouch', 'back', 'early', 'perfect'] as const) {
    const c = sweep(), e = c.enemies[0];
    if (response === 'back') c.corridor!.key('KeyS', true);
    if (response === 'crouch') c.tactical!.crouching = true;
    if (response === 'early') c.requestGuard();
    step(c, 530 - e.chargeMs);
    assert.equal(paperMotion(e, c.elapsedMs).clip, 13);
    step(c, 10);
    assert.equal(paperMotion(e, c.elapsedMs).clip, 14);
    if (response === 'perfect') {
      assert.ok(c.isEnemyInYellowWindow(e));
      c.requestGuard(); c.releaseGuard();
    }
    const events = step(c, 560).filter(ev => ev.strikeHeight === 'low');
    assert.equal(events.length, 1, response);
    assert.equal(e.revival!.contact?.guarded, response === 'early' || response === 'perfect');
    const dipping = sweepView(e, c.elapsedMs);
    assert.ok(dipping > 0 && dipping < 1);
    if (response === 'perfect') {
      assert.deepEqual([events[0].kind, c.hp, c.knife, c.kickReady], ['parry', 100, 58, true]);
    } else if (response === 'early') {
      assert.deepEqual([events[0].kind, c.hp, c.knife, c.kickReady], ['block', 100, 50, false]);
    } else if (response === 'back') {
      assert.equal(events[0].meleeMiss, 'enemy-whiff');
      assert.equal(c.hp, 100);
    } else {
      assert.deepEqual([events[0].kind, c.hp, c.stats.crouchEvades], ['hurt', 80, 0]);
    }
    step(c, 320);
    assert.equal(sweepView(e, c.elapsedMs), 0);
    assert.notEqual(paperMotion(e, c.elapsedMs).clip, 14);
  }
});

test('S13 · 持械手打断真实起手，重新蓄势仍横扫，不能沿用上一击', () => {
  const c = sweep(), e = c.enemies[0];
  step(c, 130);
  const id = e.attackActionId;
  const response = shot(c, undefined, 'hand');
  assert.ok(response.fired && response.events[0].stoppedAttack);
  assert.equal(e.chargeMs, 0);
  assert.equal(e.tacticalAttack, undefined);
  step(c, 740);
  assert.equal(c.hp, 100);
  while (!e.chargeMs && c.elapsedMs < 12500) step(c, 10);
  assert.notEqual(e.attackActionId, id);
  assert.equal(c.enemies[0].tacticalAttack?.height, 'low');
});
