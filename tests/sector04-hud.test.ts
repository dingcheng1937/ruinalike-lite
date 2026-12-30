import test from 'node:test';
import assert from 'node:assert/strict';
import { arena } from './sector04-fixture.ts';
import { distanceBand, hudState, SectorFeedback } from '../apps/spectrum-breach/sector04/hud-state.ts';
import { createFpsAimState } from '../packages/modules/depth-combat/engine/fps-ballistics.ts';
import { ImpactCamera } from '../packages/modules/depth-combat/components/fps/melee-feedback.ts';
import type { VisorHudRenderInput } from '../packages/modules/depth-combat/components/fps/visor-combat-hud.ts';
import type { ArenaEvent, FpsArenaEngine } from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';

function read(a: FpsArenaEngine, input: Partial<VisorHudRenderInput> = {}, signals = new SectorFeedback()) {
  const pos = { x: 640, y: 360 };
  const enemy = a.enemies[0];
  return hudState({
    engine: a, aim: createFpsAimState(1280, 720), screenAim: pos, weapon: a.activeWeapon,
    height: 720, width: 1280, hurtPulse: 0, now: a.elapsedMs, inScope: false,
    hoveredTarget: { enemy, part: 'body', partScreenPos: pos, headScreenPos: pos, executable: false },
    guarding: a.tactical?.guardHeld, melee: a.activeWeapon.paradigm === 'melee' ? a.meleePreview({}, true) : undefined,
    ...input,
  }, signals);
}

function advance(a: FpsArenaEngine, ms: number) {
  const events: ArenaEvent[] = [];
  for (let t = 0; t < ms; t += 10) events.push(...a.advanceFrame(10).events);
  return events;
}

test('双翼 · 站位分档用地面间距，钢管同档轻重击按各自范围，蓄力与触及分开', () => {
  assert.deepEqual([1.2, 1.9, 2.7, 3.8, 3.81].map(distanceBand), ['贴身', '短兵', '中距', '突进', '远程']);
  const a = arena('infected');
  const e = a.enemies[0];
  e.lanePosition = 1.3;
  e.distance = 1;
  assert.equal(read(a).target?.band, '短兵');
  e.lanePosition = 0;
  e.distance = 3.4;
  assert.equal(read(a).sight?.state, 'outside');
  a.beginMeleeCharge();
  assert.equal(read(a).sight?.state, 'inside');
  assert.equal(read(a).sight?.ready, false);
  advance(a, 800);
  e.distance = 4.1;
  assert.equal(read(a).action?.label, '满蓄 · 够不着');
  e.distance = 3.4;
  assert.equal(read(a).action?.label, '满蓄 · 松开右键');
  assert.equal(read(a).sight?.ready, true);
  const cost = a.meleeCharge!.cost;
  assert.ok(a.requestMeleeAttack('thrust').started);
  assert.equal(read(a).sight?.cost, cost);
  assert.equal(read(a).sight?.state, 'inside');
  assert.equal(read(a).sight?.ready, false);
  assert.equal(read(a).guard.label, '防御锁定');
});

test('双翼 · 战术刀无像素不命中，侧扫不能误报中心射程，体力不足保留触及', () => {
  const a = arena('mixed');
  a.selectSlot(4);
  const [front, left, right] = a.enemies;
  front.distance = 1.5;
  front.lanePosition = 0;
  assert.equal(read(a, { hoveredTarget: undefined }).sight?.state, 'empty');
  const aim = { hit: { enemyUid: front.uid, part: 'hand' as const, lx: 75, ly: 100, wx: 640, wy: 360 } };
  assert.equal(read(a, { melee: a.meleePreview(aim) }).sight?.state, 'inside');
  front.distance = 1.8;
  assert.equal(a.meleePreview(aim).justShort, true);
  assert.equal(a.meleePreview({}).justShort, false);
  a.selectSlot(3);
  front.distance = 5;
  right.distance = left.distance = 2;
  left.lanePosition = -.7;
  right.lanePosition = .7;
  const side = read(a).sight!;
  assert.equal(side.state, 'side');
  assert.ok(side.left && side.right);
  front.distance = 1;
  a.stamina = 1;
  const tired = read(a);
  assert.equal(tired.sight?.state, 'inside');
  assert.equal(tired.sight?.ready, false);
  assert.equal(tired.guard.label, '力竭');
  assert.match(tired.action!.label, /体力不足/);
});

test('双翼 · 实际接触时才区分命中、撞物、差一点与挥空，重击挥空不占用盾牌', () => {
  for (const [metres, label] of [[3.2, '命中'], [3.5, '挥空 · 差一点'], [3.9, '挥空']] as const) {
    const a = arena('infected');
    const signals = new SectorFeedback();
    a.enemies[0].distance = metres;
    assert.ok(a.requestMeleeAttack('light').started);
    assert.equal(signals.current(a), undefined);
    const events = advance(a, 300);
    signals.observe(a, events);
    assert.equal(signals.current(a)?.label.split('  ')[0], label);
    assert.equal(Boolean(a.stats.damageDealt), label === '命中');
    advance(a, 600);
    assert.equal(signals.current(a), undefined);
  }
  const a = arena('infected');
  const f = new SectorFeedback();
  a.corridor!.x = 2.68;
  a.enemies[0].distance = 3.5;
  a.enemies[0].lanePosition = 2.68;
  assert.equal(read(a).sight?.state, 'solid');
  assert.equal(a.meleePreview().justShort, false);
  assert.ok(a.requestMeleeAttack('light').started);
  const impact = advance(a, 200);
  assert.ok(impact.some(e => e.meleeObstacle));
  f.observe(a, impact);
  assert.match(f.current(a)!.label, /木箱|触墙/);
  const b = arena('hunter');
  b.beginMeleeCharge();
  advance(b, 800);
  b.enemies[0].distance = 5;
  b.requestMeleeAttack('thrust');
  f.observe(b, advance(b, 420));
  const state = read(b, {}, f);
  assert.equal(state.result?.label, '挥空');
  assert.equal(state.guard.label, '格挡');
});

test('双翼 · 后撤 90 与 100 毫秒同显 1.1 米，只有撤出时提示扑空，两种情况都不能反踢', () => {
  for (const lead of [90, 100]) {
    const a = arena('infected');
    const f = new SectorFeedback();
    advance(a, 5690 - lead);
    a.corridor!.key('KeyS', true);
    f.observe(a, advance(a, lead));
    const state = read(a, {}, f);
    assert.equal(state.target?.metres.toFixed(1), '1.1');
    assert.equal(state.target?.band, '贴身');
    assert.equal(a.hp, lead === 90 ? 88 : 100);
    assert.equal(state.result?.label, lead === 90 ? '受伤  −12' : '敌人扑空');
    assert.equal(state.action?.key, undefined);
    if (lead === 100) {
      assert.equal(a.enemies[0].recoveryMs, 520);
      a.selectSlot(0);
      advance(a, 530);
      assert.equal(read(a, {}, f).result, undefined);
      assert.equal(read(a).sight?.state, 'outside');
    }
    assert.equal(f.current(arena('infected')), undefined);
  }
});

test('双翼 · 武器格挡后显示破防，徒手精防标出残伤并另给真实反踢机会', () => {
  for (const mode of ['guard', 'bare', 'parry']) {
    const a = arena('infected');
    const f = new SectorFeedback();
    const early = mode === 'guard';
    if (mode === 'bare') a.toggleHolster();
    advance(a, early ? 5100 : 5520);
    f.observe(a, [a.requestGuard()!]);
    assert.equal(f.current(a), undefined);
    f.observe(a, advance(a, early ? 650 : 230));
    const s = read(a, {}, f);
    assert.equal(s.result?.label, early ? '格挡' : mode === 'bare' ? '精防  −2' : '精防');
    assert.equal(a.hp, mode === 'bare' ? 98 : 100);
    if (early) assert.equal(s.guard.label, '破防');
    assert.equal(s.action?.key, early ? undefined : 'F');
    assert.equal(s.action?.label, early ? undefined : '反踢');
  }
});

test('双翼 · 在途飞斧优先于追击，未举稳、空弹匣、射击间隔、弓箭不提示左键截击', () => {
  const a = arena('thrower');
  advance(a, 2920);
  assert.equal(a.incomingAxes.length, 1);
  const axe = a.incomingAxes[0];
  const hoveredAxe = { axe, screenPos: { x: 640, y: 360 }, inYellow: false };
  const input = { hoveredAxe, weaponRaised: true };
  assert.match(read(a, input).action!.label, /截击/);
  assert.equal(read(a, { hoveredAxe }).action?.key, 'E');
  assert.equal(read(a, { weaponRaised: true }).action?.key, 'E');
  const pool = a.activeAmmo!;
  pool.mag = 0;
  assert.equal(read(a, input).action?.key, 'E');
  pool.mag = 2;
  a.commitUnifiedRangedFire(a.activeWeapon, []);
  assert.equal(read(a, input).action?.key, 'E');
  advance(a, a.playerAction.fireCooldownMs);
  a.selectSlot(2);
  assert.equal(read(a, input).action?.key, 'E');
  a.drawTime = .45;
  assert.match(read(a, input).action!.label, /松开左键截击/);
  a.toggleCrouch();
  assert.equal(read(a, input).action?.key, undefined);
  assert.match(read(a, input).action!.label, /保持蹲伏/);
});

test('双翼 · 数字键、V、草药、换装中断都显示实际槽位，读数不改变结算', () => {
  const a = arena('mixed');
  const snapshot = () => JSON.stringify([a.actionSnapshot(), a.stats, a.hp, a.knife, a.stamina, a.board.placed, a.ammoPools]);
  const before = snapshot();
  const { current, spare } = read(a).gear;
  assert.equal(current.text, '10/8');
  assert.deepEqual(spare.map(i => i.key), ['2', '3', '4', '5', '6', 'V']);
  assert.equal(spare[0].id, 'crossbow');
  assert.equal(read(arena('infected')).gear.current.key, '2');
  assert.equal(snapshot(), before);
  assert.ok(a.requestSlotSwitch(1));
  assert.equal(read(a).gear.current.key, '1');
  a.requestGuard();
  advance(a, 180);
  assert.equal(read(a).gear.current.key, '1');
  a.releaseGuard();
  a.toggleHolster();
  assert.equal(read(a).gear.current.key, 'V');
  assert.equal(read(a).gear.spare[0].id, 'sls_pistol');
  a.toggleHolster();
  a.selectSlot(5);
  assert.equal(read(a).gear.current.text, '×1');
  assert.equal(read(a).action?.label, '生命已满');
  a.hp = 50;
  assert.equal(read(a).action?.key, '左键');
  assert.equal(a.useHeal()?.kind, 'heal');
  assert.equal(a.healCount, 0);
  // Consuming the last herb rebuilds the actual belt and returns to the first slot.
  assert.equal(read(a).gear.current.id, 'sls_pistol');
  assert.ok(!read(a).gear.spare.some(item => item.id === 'heal'));
});

test('双翼 · 老练斧手反劈时按真实体力、举防和精防冷却提示，空格只在可操作时出现', () => {
  const a = arena('veteran');
  a.corridor!.key('KeyW', true);
  advance(a, 300);
  a.requestMeleeAttack('light');
  advance(a, 480);
  a.corridor!.key('KeyW', false);
  assert.equal(read(a).sight?.defense, 'parry');
  a.requestMeleeAttack('light');
  advance(a, 260);
  assert.equal(read(a).action?.key, '空格');
  a.stamina = 10;
  assert.equal(read(a).action?.label, '反劈 · 等闪光');
  advance(a, 250);
  assert.equal(read(a).action?.label, '反劈 · 精防');
  a.stamina = 0;
  assert.equal(read(a).action?.key, undefined);
  assert.equal(read(a).action?.label, '反劈 · 拉开距离');
  a.stamina = 40;
  a.guardRecoveryMs = 100;
  assert.equal(read(a).action?.label, '反劈 · 格挡');
  a.requestGuard();
  assert.equal(read(a).action?.label, '反劈 · 保持格挡');
  assert.equal(read(a).action?.key, undefined);
});

test('双翼 · 镜头按真实方向回弹，格挡不滚转，低动态完全复位', () => {
  const camera = new ImpactCamera();
  const punch = (laneSide: 'left' | 'right', kind: 'block' | 'hurt', now: number) => {
    camera.reset();
    camera.contact([{ kind, laneSide, enemyUid: 'E1', label: '', color: '' }], undefined, true);
    return camera.step(.016, now, false);
  };
  const left = punch('left', 'hurt', 10);
  const right = punch('right', 'hurt', 300);
  assert.ok(left.yaw > 0 && left.roll > 0);
  assert.equal(right.yaw, -left.yaw);
  assert.equal(right.roll, -left.roll);
  assert.equal(punch('left', 'block', 90).roll, 0);
  assert.deepEqual(camera.step(.01, 100, true), { yaw: 0, pitch: 0, roll: 0 });
});
