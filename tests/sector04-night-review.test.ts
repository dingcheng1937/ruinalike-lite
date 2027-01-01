import assert from 'node:assert/strict';
import test from 'node:test';
import { anatomyEncounter, defaultTrial, type Trial } from '../apps/spectrum-breach/sector04/anatomy.ts';
import { nightReview, withReview } from '../apps/spectrum-breach/sector04/duel3d/night/review.ts';
import type { VisorHudRenderer } from '../packages/modules/depth-combat/components/fps/visor-combat-hud.ts';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';

function setup(options: Partial<Trial> = {}) {
  const { wave, room, loadout, firstWeapon, magazines } = anatomyEncounter({ ...defaultTrial, ...options });
  const run = new FpsRunController(42);
  run.board.placed = [];
  run.board.tray = [];
  run.board.rebuildOccupancy();
  for (const [id, x, y, count = 1] of loadout) {
    const [item] = run.board.addItemToTray(id, count);
    assert.ok(run.board.placeFromTray(item.uid, x, y, 0));
  }
  run.nextWave = wave;
  const a = run.startCombat('action-drill', room, magazines);
  a.setRpgCombatMode(true);
  assert.ok(a.selectSlot(a.slots.findIndex(s => s.key === firstWeapon)));
  let draws = 0, observed = 0;
  const original: VisorHudRenderer = () => { draws++; };
  original.integratedSight = true;
  original.directionalImpact = true;
  original.observe = (_, events) => { observed += events.length; };
  original.snapshot = () => ({ draws, observed });
  const hud = withReview(original);
  const frame = () => hud({} as CanvasRenderingContext2D, { engine: a } as Parameters<VisorHudRenderer>[1]);
  function step(ms: number) {
    for (let i = 0; i < ms; i += 10) {
      const { events } = a.advanceFrame(10);
      if (events.length) hud.observe!(a, events);
      if (!a.interaction) frame();
    }
  }
  function fire(part: 'hand' | 'legs') {
    const e = a.enemies[0];
    while (!e.chargeMs && a.elapsedMs < 9000) step(10);
    assert.ok(e.chargeMs > 0);
    const shot = a.commitUnifiedRangedFire(a.activeWeapon, [{ enemyUid: e.uid, part }],
      { focused: true, consumeResource: true });
    assert.ok(shot.fired);
    hud.observe!(a, shot.events);
    frame();
  }
  return { a, hud, frame, fire, step, actions: () => nightReview(a).map(row => row.action) };
}

test('夜班复盘 · 首枪、打断返弹和换弹以实付为准，重复绘制不重复记账', () => {
  const { a, hud, frame, fire, step, actions } = setup({ rig: 'disrupt_core' });
  assert.equal(hud.integratedSight, true);
  assert.equal(hud.directionalImpact, true);
  frame();
  assert.deepEqual(hud.snapshot!(), { draws: 1, observed: 0 });
  fire('hand');
  const shot = nightReview(a)[0];
  assert.equal(shot.ms, a.elapsedMs);
  assert.equal(shot.detail, '打断 · 返弹 +2');
  assert.deepEqual([shot.mag, shot.reserve, shot.hp, shot.knife], [2, 6, 100, 60]);
  assert.ok((hud.snapshot!() as { observed: number }).observed > 0);
  step(480);
  assert.ok(a.requestReload());
  step(420);
  a.requestGuard();
  frame();
  assert.deepEqual(actions(), ['首枪 · 持械手', '开始换弹', '换弹中断', '当前']);
  a.releaseGuard();
  step(480);
  assert.ok(a.requestReload());
  step(1900);
  assert.equal(nightReview(a).find(row => row.action === '换弹完成')?.reserve, a.activeAmmo!.reserve);
  assert.ok(a.activeAmmo!.reserve < 6);
  assert.equal(shot.reserve, 6);
  assert.deepEqual(setup().actions(), ['当前']);
});

test('夜班复盘 · 追踢按接触时刻记体力，错过时机不算追踢，全程常速不记专注', () => {
  const { a, fire, step, actions } = setup({ weakened: true, focus: false });
  fire('legs');
  const at = a.elapsedMs;
  assert.deepEqual(actions(), ['首枪 · 腿', '可追踢', '当前']);
  a.triggerExecute();
  step(210);
  assert.ok(!actions().includes('追踢命中'));
  step(10);
  const kick = nightReview(a).find(row => row.action === '追踢命中');
  assert.deepEqual([kick?.ms, kick?.stamina, kick?.focus], [at + 220, 76, undefined]);
  assert.ok(!actions().includes('追踢时机结束'));

  const other = setup({ weakened: true });
  other.fire('legs');
  other.step(3000);
  assert.ok(other.actions().includes('追踢时机结束'));
  assert.ok(!other.actions().includes('追踢命中'));
});

test('夜班复盘 · 同室击落飞斧只算一发子弹，同一 HUD 重开清空首枪', () => {
  const { a, hud, step, actions } = setup({ pressure: true, rig: 'disrupt_core' });
  while (!a.incomingAxes.length && a.elapsedMs < 11000) step(10);
  const axe = a.incomingAxes[0];
  assert.ok(axe);
  const shot = a.commitUnifiedRangedFire(a.activeWeapon, [], { consumeResource: true, hitObject: true });
  assert.ok(shot.fired);
  const hit = a.interceptAxe(axe.id, 640, 360, false);
  assert.ok(hit);
  hud.observe!(a, [hit]);
  hud.observe!(a, shot.events);
  assert.deepEqual(actions().filter(s => s.includes('枪') || s.includes('射击')), ['首枪 · 击落飞斧']);
  assert.equal(nightReview(a).at(-2)?.mag, a.activeAmmo!.mag);
  const fresh = setup().a;
  const miss = fresh.commitUnifiedRangedFire(fresh.activeWeapon, [], { consumeResource: true });
  hud.observe!(fresh, miss.events);
  assert.deepEqual(nightReview(fresh).map(e => e.action), ['首枪 · 未命中', '当前']);
});

test('夜班复盘 · 前排存活时，手部截击与投掷手转近战分别记录，重绘不重复', () => {
  const { a, hud, step, frame, actions } = setup({ pressure: true });
  const [front, back] = a.enemies;
  assert.ok(a.requestReload());
  step(2200);
  assert.ok(a.activeAmmo!.mag >= 2);
  while (!back.chargeMs && a.elapsedMs < 9000) step(10);
  assert.ok(back.chargeMs > 0);
  const hitHand = () => {
    const shot = a.commitUnifiedRangedFire(a.activeWeapon, [{ enemyUid: back.uid, part: 'hand' }],
      { consumeResource: true, focused: true });
    assert.ok(shot.fired);
    hud.observe!(a, shot.events);
    frame();
  };
  hitHand();
  assert.ok(back.spec.ranged);
  assert.ok(!actions().includes('投掷手转近战'));
  assert.equal(back.chargeMs, 0);
  assert.equal(nightReview(a).find(row => row.action === '首枪 · 持械手')?.detail, back.spec.name + ' · 打断');
  step(600);
  hitHand();
  const transition = a.elapsedMs;
  assert.ok(!back.spec.ranged && front.hp === front.spec.maxHp);
  step(450);
  assert.deepEqual(nightReview(a).filter(row => row.action === '投掷手转近战').map(row => row.ms), [transition]);
});
