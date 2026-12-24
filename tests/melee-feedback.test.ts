import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ImpactCamera,
  MeleeFeedback,
} from '../packages/modules/depth-combat/components/fps/melee-feedback.ts';

test('one sweep holds all contacts concurrently, not the world clock', () => {
  const feedback = new MeleeFeedback();
  const hit = { kind: 'hit' as const, label: '', color: '', meleeStopMs: 50 };
  feedback.contact(
    ['a', 'b', 'c'].map((enemyUid) => ({ ...hit, enemyUid })),
    false,
  );
  assert.equal(feedback.reactions.size, 3);
  assert.equal(feedback.advance(40), 0);
  assert.equal(feedback.weaponMs, 10);
  assert.equal(feedback.advance(15), 5);
  assert.equal(feedback.reactions.size, 0);
  feedback.contact([{ ...hit, meleeStopMs: 100 }], false);
  assert.equal(feedback.weaponMs, 100);
  feedback.queued = 'thrust';
  feedback.cancel();
  assert.equal(feedback.queued, undefined);
  assert.equal(feedback.weaponMs, 0);
});
test('parry leaves hands free and reduced motion skips holds', () => {
  const feedback = new MeleeFeedback();
  const parry = { kind: 'parry' as const, label: '', color: '', enemyUid: 'enemy' };
  feedback.contact([parry], false);
  assert.equal(feedback.weaponMs, 0);
  assert.equal(feedback.reactions.get('enemy')?.ms, 110);
  feedback.reset();
  feedback.contact([parry, { ...parry, kind: 'hit', meleeStopMs: 100 }], true);
  assert.equal(feedback.weaponMs, 0);
  assert.equal(feedback.reactions.size, 0);
});

test('camera uses one impulse per swing, caps roll, decays and clears for reduced motion', () => {
  const camera = new ImpactCamera();
  const hit = { kind: 'hit' as const, label: '', color: '', meleeStopMs: 50 };
  camera.contact([hit, hit, hit]);
  assert.equal(camera.trauma, 0.2);
  const heavy = { ...hit, meleeStopMs: 100 };
  camera.contact([heavy]);
  camera.contact([heavy]);
  assert.equal(camera.trauma, 1);
  for (let t = 0; t < 2000; t += 10) assert.ok(Math.abs(camera.step(0, t, false).roll) <= 4.5);
  camera.step(1 / 3, 1000, false);
  assert.equal(camera.trauma, 0.5);
  camera.step(1 / 3, 1333, false);
  assert.equal(camera.trauma, 0);
  camera.contact([heavy]);
  assert.equal(camera.step(0, 1000, true).roll, 0);
  assert.equal(camera.trauma, 0);
});
