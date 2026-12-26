import test from 'node:test';
import assert from 'node:assert/strict';
import { lightIndustrialSprite } from '../packages/modules/depth-combat/components/hud/industrial-sprite.ts';
import { contactStroke } from '../packages/modules/depth-combat/components/fps/contact-ink.ts';
import { MeleeFeedback } from '../packages/modules/depth-combat/components/fps/melee-feedback.ts';
import { EXECUTION_CONTACT_MS } from '../packages/modules/depth-combat/engine/melee.ts';

test('overhead light stays inside the silhouette and preserves partial coverage', () => {
  const pixels = new Uint8ClampedArray(6 * 5 * 4);
  for (let y = 1; y < 4; y++) {
    for (let x = 1; x < 5; x++) pixels.set([90, 90, 90, 255], 4 * (y * 6 + x));
  }
  pixels[4 * 7 + 3] = 105;
  const before = pixels.slice();
  lightIndustrialSprite(pixels, 6, 5);
  for (let i = 0; i < pixels.length; i += 4) {
    assert.equal(pixels[i + 3], before[i + 3]);
    if (!before[i + 3]) assert.deepEqual(pixels.slice(i, i + 4), before.slice(i, i + 4));
  }
  const blue = (x: number, y: number) => pixels[4 * (y * 6 + x) + 2];
  assert.ok(blue(2, 1) > blue(2, 2));
  assert.ok(blue(2, 2) > blue(2, 3));
  assert.ok(blue(2, 1) > pixels[4 * 8]);
});

test('ink follows each confirmed melee target and never marks a miss, wall or parry as a wound', () => {
  const fx = new MeleeFeedback();
  const hit = { kind: 'hit' as const, label: '', color: '', isQuickKnife: true, meleeStopMs: 50 };
  const stroke = (id: string) => contactStroke(fx.reactions.get(id), undefined, 1);
  fx.contact([{ ...hit, enemyUid: 'front' }, { ...hit, enemyUid: 'left' },
    { ...hit, hitSource: 'wood' }, { ...hit, kind: 'safe', meleeStopMs: undefined },
    { ...hit, kind: 'parry', enemyUid: 'right' }], false,
    [{uid: 'front', recentHitPart: 'head'}, {uid: 'left', recentHitPart: 'head'}]);
  assert.equal(fx.reactions.size, 3);
  assert.equal(stroke('front')?.kind, 'strike');
  assert.equal(fx.reactions.get('front')?.headStrike, true);
  assert.equal(fx.reactions.get('left')?.headStrike, false);
  assert.equal(stroke('right'), undefined);
  fx.advance(25);
  assert.equal(stroke('left')?.life, .5);
  fx.advance(25);
  assert.equal(stroke('front'), undefined);
  fx.contact([{ ...hit, enemyUid: 'front' }], true);
  assert.equal(stroke('front'), undefined);
});

test('kick and finish require a registered hit at or after the existing contact frame', () => {
  for (const kind of ['kick', 'finish'] as const) {
    const ms = EXECUTION_CONTACT_MS[kind];
    assert.equal(contactStroke(undefined, { kind, ms: ms - 1 }, 1), undefined);
    assert.equal(contactStroke(undefined, { kind, ms }, 0), undefined);
    assert.deepEqual(contactStroke(undefined, { kind, ms }, 1), { kind, life: 1 });
    assert.equal(contactStroke(undefined, { kind, ms: ms + 120 }, 1), undefined);
  }
  assert.equal(contactStroke(undefined, { kind: 'grab', ms: 220 }, 1), undefined);
});
