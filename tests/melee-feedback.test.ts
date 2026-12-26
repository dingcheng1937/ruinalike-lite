import test from 'node:test';
import assert from 'node:assert/strict';
import { fistPose, meleeGripPose, type FistMotion } from '../packages/modules/depth-combat/components/fps/close-combat.ts';
import {
  ImpactCamera,
  MeleeFeedback,
} from '../packages/modules/depth-combat/components/fps/melee-feedback.ts';

test('either hand contacts on frame zero, follows through on a miss and returns to stance', () => {
  for (const hand of [-1, 1] as const) {
    const motion: FistMotion = { hand, remaining: 1, missed: false, guarding: false, reduced: false };
    const contact = fistPose(hand, motion);
    const rest = fistPose(hand, { ...motion, remaining: 0 });
    assert.ok(Math.abs(contact.x) < 70 && contact.y < 380);
    assert.ok(Math.abs(rest.x) > 200 && rest.y > 500);
    const follow = { ...motion, remaining: .72 };
    assert.ok(Math.abs(fistPose(hand, { ...follow, missed: true }).x) < Math.abs(fistPose(hand, follow).x));
    assert.deepEqual(fistPose(hand, { ...motion, remaining: 0, missed: true }), rest);
  }
});

test('fists deflect on parry, yield on block and suppress recoil with reduced motion', () => {
  const held: FistMotion = { hand: 1, remaining: 0, missed: false, guarding: true, reduced: false };
  const guard = fistPose(1, held);
  const impact = { kind: 'parry', timer: .24, side: 'right' };
  assert.ok(fistPose(1, { ...held, impact }).y < guard.y);
  assert.ok(fistPose(1, { ...held, impact: { ...impact, kind: 'block' } }).y > guard.y);
  assert.deepEqual(fistPose(1, { ...held, impact, reduced: true }), guard);
});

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

test('contact, solid recoil and a miss take distinct paths and recover together', () => {
  const motion = { guarding: false, charge: 0, heavy: false, reduced: false, remaining: .8, returnProgress: 0 };
  for (const kind of ['knife', 'axe', 'pipe'] as const) {
    const hit = meleeGripPose(kind, 640, { ...motion, contact: 'enemy' });
    assert.ok(meleeGripPose(kind, 640, { ...motion, contact: 'solid' }).x > hit.x);
    assert.ok(meleeGripPose(kind, 640, { ...motion, contact: 'miss' }).x < hit.x);
    assert.deepEqual(meleeGripPose(kind, 640, { ...motion, contact: 'solid', returnProgress: 1 }),
      meleeGripPose(kind, 640, { ...motion, contact: 'miss', returnProgress: 1 }));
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

test('trial knife tip stays on the sight during contact, standing or crouched', () => {
  for (const heavy of [false, true]) {
    for (const crouchY of [0, 25.2]) {
      const pose = meleeGripPose('knife', 640, {
        guarding: false, charge: 0, heavy, reduced: false, remaining: 1, returnProgress: 0,
        contact: 'enemy', trial: { fatigue: 0, crouchY },
      });
      // Apply the sheet's scale and the two pivots to its first opaque pixel.
      const { tilt, scale } = pose;
      const edge = tilt - .13;
      const px = 241 * 320 / 480 - 160;
      const py = 157 * 880 / 1320 - 348;
      const x = pose.x + scale * (-14 * Math.cos(tilt) + px * Math.cos(edge) - py * Math.sin(edge));
      const y = pose.y + scale * (-14 * Math.sin(tilt) + px * Math.sin(edge) + py * Math.cos(edge));
      assert.ok(Math.hypot(x, y + crouchY - 360) < 1);
    }
  }
});

test('fatigue lowers all three trial grips, with distinct static poses and an intact guard', () => {
  for (const kind of ['knife', 'pipe', 'axe'] as const) {
    const motion = { guarding: false, charge: 0, heavy: false, reduced: true, remaining: 0, returnProgress: 1 };
    const regular = meleeGripPose(kind, 640, motion);
    const low = { ...motion, trial: { fatigue: 1, crouchY: 0 } };
    const tired = meleeGripPose(kind, 640, low);
    assert.ok(tired.y > regular.y && tired.tilt < regular.tilt - .35);
    assert.deepEqual(meleeGripPose(kind, 640, { ...low, guarding: true }),
      meleeGripPose(kind, 640, { ...motion, guarding: true }));
    assert.deepEqual(meleeGripPose(kind, 640, { ...motion, trial: { fatigue: 0, crouchY: 0 } }), regular);
  }
});

test('trial holds the sampled pose, produces one mark per foe and one camera impulse per stroke', () => {
  const feedback = new MeleeFeedback();
  const frame = { enemy: { uid: 'a' }, pose: 5, swayAngle: 2, x: 425, y: 500, width: 170, height: 320 };
  const swing = { tool: 'axe' as const, heavy: true, frames: [frame] };
  const hits = ['a', 'b', 'c'].map(enemyUid => ({
    kind: 'hit' as const, isQuickKnife: true, enemyUid, label: '', color: '', meleeStopMs: 138,
  }));
  feedback.contact(hits, false, [], swing);
  assert.equal(feedback.reactions.get('a')?.frame?.pose, frame.pose);
  assert.equal(feedback.wounds.size, 3);
  assert.equal(feedback.advance(100), 0);
  assert.equal(feedback.advance(88), 50);
  assert.equal(feedback.reactions.size, 0);
  assert.equal(feedback.wounds.size, 3);
  feedback.advance(110);
  assert.equal(feedback.wounds.size, 0);
  const one = new ImpactCamera(), three = new ImpactCamera();
  one.contact(hits.slice(0, 1), swing);
  three.contact(hits, swing);
  assert.deepEqual(one.step(.016, 123, false), three.step(.016, 123, false));
  assert.deepEqual(one.step(.016, 139, true), { yaw: 0, pitch: 0, roll: 0 });
  feedback.contact(hits, true, [], swing);
  assert.equal(feedback.weaponMs, 0);
  assert.equal(feedback.reactions.size, 0);
  assert.equal(feedback.wounds.size, 3);
  feedback.reset();
  const wall = { ...hits[0], enemyUid: undefined, meleeObstacle: { angle: .2, material: 'wall' as const } };
  feedback.contact([wall], false, [], swing);
  assert.equal(feedback.fragments[0].tool, 'wall');
  assert.equal(feedback.wounds.size, 0);
  feedback.advance(200);
  assert.equal(feedback.fragments.length, 0);
});
