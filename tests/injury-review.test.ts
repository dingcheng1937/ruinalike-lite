import assert from 'node:assert/strict';
import test from 'node:test';
import { lastInjuryReview } from '../packages/modules/depth-combat/components/fps/injury-review.ts';
import type { ArenaInjuryEntry } from '../packages/modules/depth-combat/engine/fps-arena-types.ts';

const grab: ArenaInjuryEntry = {
  timeSec: 18.3, source: 'E12 感染者', dmg: 4, note: '抓抱', laneSide: 'center',
};

test('injury review uses the latest hit even if a larger hit has the same time', () => {
  const hit = lastInjuryReview([{ ...grab, dmg: 20, note: '未防御近战命中' }, grab])!;
  assert.equal(hit.timeSec, 18.3);
  assert.equal(hit.source, '感染者');
  assert.equal(hit.dmg, 4);
  assert.match(hit.tip, /E 蹲避.*连按 F/);
  assert.equal(grab.source, 'E12 感染者');
});

test('review matches the recorded hazard and does not invent advice for an unknown injury', () => {
  const review = (note: string, source = 'E1 飞斧') => lastInjuryReview([{ ...grab, note, source }])!;
  assert.match(review('未格挡或未击落').tip, /飞斧/);
  assert.match(review('贴近引爆波及', '燃爆油桶').tip, /拉开距离/);
  assert.match(review('徒手精防残伤').tip, /徒手精防/);
  assert.match(review('普通格挡残伤').tip, /精防/);
  assert.match(review('未防御近战命中').tip, /空格/);
  assert.equal(review('其他').tip, undefined);
  assert.equal(lastInjuryReview([]), undefined);
});
