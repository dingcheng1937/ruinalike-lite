import test from 'node:test';
import assert from 'node:assert/strict';
import { fieldState } from '../apps/spectrum-breach/sector04/hud-state.ts';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import { createFpsAimState } from '../packages/modules/depth-combat/engine/fps-ballistics.ts';
import { duelImpactFrame, extractionContacts, type DuelStrike } from '../packages/modules/depth-combat/components/fps/duel-impact.ts';
import { MeleeFeedback } from '../packages/modules/depth-combat/components/fps/melee-feedback.ts';

function room() {
  const run = new FpsRunController(17, undefined, undefined, { mode: 'extraction' });
  const [pipe] = run.board.addItemToTray('steel_pipe', 1);
  run.board.placeFromTray(pipe.uid, 0, 0, 0);
  return run.startCombat('run');
}

test('五房双翼按真实槽位、耐久与 V 收起状态显示，不改变背包或战斗时钟', () => {
  const a = room();
  const read = () => fieldState({
    engine: a, aim: createFpsAimState(1280, 720), screenAim: { x: 640, y: 360 },
    weapon: a.activeWeapon, height: 720, width: 1280, hurtPulse: 0, now: 0, inScope: false,
  });
  const before = JSON.stringify(a.board.placed);
  const first = read().gear;
  assert.equal(first.current.id, 'steel_pipe');
  assert.equal(first.current.text, '100%');
  assert.equal(first.current.key, '1');
  assert.ok(a.toggleHolster());
  const fists = read().gear;
  assert.equal(fists.current.key, 'V');
  assert.equal(fists.spare[0].id, 'steel_pipe');
  assert.ok(a.toggleHolster());
  assert.deepEqual(read().gear, first);
  assert.equal(a.elapsedMs, 0);
  assert.equal(JSON.stringify(a.board.placed), before);
});

test('五房未携带武器时只列真实徒手槽，不重复提示 V 收起', () => {
  const run = new FpsRunController(17, undefined, undefined, { mode: 'extraction' });
  const a = run.startCombat('run');
  assert.equal(a.activeSlot.key, 'unarmed');
  const { gear } = fieldState({
    engine: a, aim: createFpsAimState(1280, 720), screenAim: { x: 640, y: 360 },
    weapon: a.activeWeapon, height: 720, width: 1280, hurtPulse: 0, now: 0, inScope: false,
  });
  assert.equal(gear.current.key, '1');
  assert.equal(gear.current.id, 'unarmed');
  assert.deepEqual(gear.spare, []);
  assert.equal(a.toggleHolster(), false);
});

function play(withFeedback: boolean, inRange: boolean) {
  const a = room();
  const feedback = new MeleeFeedback();
  const strikes: DuelStrike[] = [];
  const samples = [];
  const before = a.enemies.map(e => e.hp);
  const durability = a.knife;
  for (const [i, e] of a.enemies.entries()) {
    e.lanePosition = .5 * (i - .5);
    e.distance = e.visualDistance = inRange ? 1.55 : 5;
  }
  assert.ok(a.requestMeleeAttack('light').started);
  for (let i = 0; i < 75; i++) {
    a.advanceFrame(10, {
      onMeleeStrikeSettled(action, events) {
        if (!withFeedback) return;
        strikes.push(...extractionContacts(a, action, events, ev => ({
          x: a.enemies.find(e => e.uid === ev.enemyUid)!.lanePosition!, y: 1, z: 2, labelSide: 1,
        }), 1));
        feedback.contact(events, false, a.enemies);
      },
    });
    for (const hit of strikes) duelImpactFrame(hit, a, false);
    samples.push([a.elapsedMs, a.hp, a.stamina, a.knife, a.defenseLocked, a.recoveringMelee,
      ...a.enemies.map(e => [e.hp, e.distance, e.chargeMs, e.stance])]);
  }
  return { a, feedback, before, durability, strikes, samples };
}

test('正式钢管一挥两人逐目标显示真实扣血，短停不累加，防御恢复和敌人时序不变', () => {
  const { a, before, feedback, durability, strikes, samples } = play(true, true);
  assert.deepEqual(samples, play(false, true).samples);
  assert.equal(strikes.length, 2);
  assert.deepEqual(strikes.map(h => h.uid), a.enemies.map(e => e.uid));
  assert.deepEqual(strikes.map(h => h.damage), a.enemies.map((e, i) => before[i] - e.hp));
  assert.notEqual(strikes[0].point.x, strikes[1].point.x);
  assert.notEqual(strikes[0].point.labelSide, strikes[1].point.labelSide);
  assert.equal(a.knife, durability - a.meleeSpec.light.hitCost);
  assert.equal(feedback.weaponMs, Math.max(...strikes.map(h => h.stop)));
  for (const hit of strikes) {
    assert.equal(hit.guarded, false);
    assert.equal(duelImpactFrame(hit, a, false), undefined);
  }
});

test('正式挥空和障碍碰撞不产生敌人扣血反馈', () => {
  const miss = play(true, false);
  assert.deepEqual(miss.strikes, []);
  assert.deepEqual(miss.samples, play(false, false).samples);
});
