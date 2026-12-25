import test from 'node:test';
import assert from 'node:assert/strict';
import { meleeGripPose } from '../packages/modules/depth-combat/components/fps/close-combat.ts';
import {
  ImpactCamera,
  MeleeFeedback,
} from '../packages/modules/depth-combat/components/fps/melee-feedback.ts';

test('contact leads into a thrust, low chop or cross-body sweep and returns on arena time', () => {
  const motion = { guarding: false, charge: 0, heavy: true, reduced: false, remaining: 1, returnProgress: 0 };
  for (const kind of ['knife', 'axe', 'pipe'] as const) {
    const contact = meleeGripPose(kind, 640, motion);
    const follow = meleeGripPose(kind, 640, { ...motion, remaining: .8 });
    const reduced = meleeGripPose(kind, 640, { ...motion, remaining: .8, reduced: true });
    assert.ok(Math.abs(reduced.x - contact.x) < Math.abs(follow.x - contact.x));
    if (kind === 'knife') assert.ok(Math.abs(follow.x - contact.x) < 15 && follow.scale < contact.scale);
    if (kind === 'axe') assert.ok(follow.y > contact.y + 80);
    if (kind === 'pipe') assert.ok(follow.x < 0 && Math.abs(follow.y - contact.y) < 50);
    const returning = meleeGripPose(kind, 640, { ...motion, remaining: .55, returnProgress: .1 });
    assert.ok(returning.x > follow.x);
    const ready = meleeGripPose(kind, 640, { ...motion, remaining: 0 });
    assert.deepEqual(meleeGripPose(kind, 640, { ...motion, remaining: .1, returnProgress: 1 }), ready);
  }
});

test('block drops the grip, parry lifts it, reduced motion suppresses the impulse', () => {
  const held = { guarding: true, charge: 0, heavy: false, reduced: false, remaining: 0, returnProgress: 1 };
  const guard = meleeGripPose('axe', 640, held);
  const impact = { kind: 'parry', timer: .23 };
  assert.ok(meleeGripPose('axe', 640, { ...held, impact }).y < guard.y);
  assert.deepEqual(meleeGripPose('axe', 640, { ...held, impact, reduced: true }), guard);
  const block = { ...held, guarding: false, impact: { kind: 'block', timer: .23 } };
  assert.ok(meleeGripPose('axe', 640, block).y > guard.y);
});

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
