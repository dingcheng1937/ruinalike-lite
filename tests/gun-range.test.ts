import test from 'node:test';
import assert from 'node:assert/strict';
import { GunRange, contact, targetPose, pelletDamage } from '../tools/combat-lab/gun-range.ts';
import { worldToScreen } from '../packages/modules/depth-combat/engine/fps-ballistics.ts';

function step(g: GunRange, seconds: number, fps = 60) {
  for (let i = 0; i < Math.round(seconds * fps); i++) g.step(1 / fps);
}

test('range keeps the trigger disarmed through raise, reload and switching', () => {
  const g = new GunRange();
  g.equip(1);
  g.press();
  g.aiming = true;
  g.press();
  step(g, 0.5);
  assert.ok(g.ready);
  assert.equal(g.stats.fired, 0);
  g.press();
  g.reload();
  g.press();
  step(g, 2);
  assert.equal(g.stats.fired, 1);
  assert.equal(g.count, 33);
  g.equip(0);
  assert.equal(g.ready, false);
  assert.equal(g.trigger, false);
});

test('Vector at 1100 RPM fires 19 rounds in its first second across refresh rates', () => {
  for (const hz of [30, 60, 120, 144, 240]) {
    const g = new GunRange();
    g.equip(1);
    g.feedback = false;
    g.pointer = { x: 410, y: 225 };
    g.aiming = true;
    step(g, 1, hz);
    g.press();
    step(g, 1, hz);
    assert.equal(g.stats.fired, 19, String(hz));
    g.release();
    step(g, 0.5, hz);
    assert.equal(g.stats.fired, 19);
  }
});

test('shot projection uses the pre-kick sight for both camera settings', () => {
  for (const index of [0, 1, 2, 3])
    for (const follow of [true, false]) {
      const g = new GunRange();
      g.equip(index);
      g.follow = follow;
      g.aiming = true;
      g.pointer = { x: 458, y: 409 };
      step(g, 0.8);
      const cam = g.cam,
        center = g.sight,
        spread = g.spread;
      assert.equal(cam.camX !== 640, follow);
      g.press();
      const shot = g.last!;
      assert.equal(shot.points.length, index === 2 ? 8 : 1);
      for (const p of shot.points) {
        const screen = worldToScreen(p.x, p.y, g.viewport, cam);
        const distance = Math.hypot(center.x - screen.x, center.y - screen.y);
        assert.ok(distance <= (index === 2 ? spread : 0) + 1e-6);
      }
      assert.equal(g.stats.fired, 1);
    }
});

test('target sway and decal position share the same pivot, fallen plates reject shots', () => {
  const g = new GunRange();
  const t = g.targets.find((t) => t.type === 'paper')!;
  t.swayAngle = 1.75;
  const { angle, sy } = targetPose(t);
  const hit = contact(t, { x: t.x + Math.sin(angle) * 142 * sy, y: t.y - Math.cos(angle) * 142 * sy });
  assert.ok(hit?.critical);
  assert.ok(Math.abs(hit.x) < 1e-6 && Math.abs(hit.y + 142) < 1e-6);
  const plate = g.targets.find((t) => t.type === 'popper')!;
  const p = { x: plate.x, y: plate.y - 76 };
  assert.ok(contact(plate, p));
  plate.down = true;
  assert.equal(contact(plate, p), null);
});

test('strafe shifts near targets more, keeps the sight on the barrel axis and resolves projected hits', () => {
  for (const side of [-1, 1]) {
    const g = new GunRange();
    g.motion = g.follow = false;
    g.aiming = true;
    g.left = side < 0;
    g.right = side > 0;
    step(g, 1.05);
    assert.equal(g.position, side);
    assert.deepEqual(
      [10, 25, 50].map((d) => g.offset(d)),
      [-240 * side, -96 * side, -48 * side],
    );
    g.release();
    g.aiming = true;
    step(g, 1.5);
    assert.equal(g.amplitude, 3);
    const target = g.snapshot().targets.find((t) => t.id === 'popper2')!;
    g.pointer = { x: target.x, y: target.y };
    const { x, y, angle } = g.gunPose;
    const dot = g.sight;
    assert.ok((x - dot.x) * side > 0 && y - dot.y > 60);
    assert.ok(Math.abs((x - dot.x) * Math.cos(angle) + (y - dot.y) * Math.sin(angle)) < 1e-6);
    g.press();
    assert.equal(g.last?.hits[0]?.id, 'popper2');
    assert.ok(g.amplitude > 3);
    g.reset();
    assert.equal(g.position, 0);
  }
});

test('movement destabilizes aim, cancelling or switching stops lateral travel', () => {
  const g = new GunRange();
  g.aiming = true;
  step(g, 1.4);
  assert.equal(g.amplitude, 3);
  g.right = true;
  step(g, 0.3);
  assert.equal(g.amplitude, 28);
  g.release();
  const x = g.position;
  step(g, 0.2);
  assert.equal(g.position, x);
  g.left = true;
  g.equip(2);
  step(g, 0.2);
  assert.equal(g.position, x);
});

test('fatigue survives quick lowering, weapon switches and breath hold, then recovers gradually', () => {
  for (const hz of [30, 60, 144]) {
    const g = new GunRange();
    g.aiming = true;
    step(g, 0.35, hz);
    assert.equal(g.amplitude, 28);
    step(g, 2, hz);
    assert.equal(g.amplitude, 3);
    step(g, 18, hz);
    assert.equal(g.amplitude, 44);
    g.lower();
    step(g, 0.05, hz);
    g.equip(3);
    g.aiming = g.breath = true;
    step(g, 1, hz);
    assert.ok(g.aim.holdingBreath && g.fatigue === 1);
    assert.ok(Math.hypot(g.sight.x - g.pointer.x, g.sight.y - g.pointer.y) > 10);
    g.lower();
    step(g, 0.8, hz);
    assert.ok(g.fatigue > 0 && g.fatigue < 1);
    step(g, 1.2, hz);
    assert.equal(g.fatigue, 0);
  }
});
test('reload transfers finite rounds only on completion and reset restores all guns', () => {
  const g = new GunRange();
  assert.deepEqual(g.reserves, [45, 99, 18, 15]);
  g.ammo[0] = 7;
  g.reserves[0] = 3;
  g.reload();
  step(g, 0.5);
  g.equip(2);
  g.equip(0);
  assert.equal(g.count, 7);
  assert.equal(g.reserve, 3);
  g.reload();
  step(g, 2);
  assert.equal(g.count, 10);
  assert.equal(g.reserve, 0);
  g.reload();
  assert.equal(g.aim.reloading, false);
  g.reset();
  assert.equal(g.count, 15);
  assert.equal(g.reserve, 45);
});

test('weapon fatigue onset and peak are timed from ready', () => {
  for (const [index, start, end] of [
    [0, 14, 20],
    [1, 11, 16],
    [2, 9, 13],
    [3, 7, 10],
  ]) {
    const g = new GunRange();
    g.equip(index);
    g.aiming = true;
    step(g, start);
    assert.equal(g.tired, 0);
    step(g, 0.7);
    assert.ok(g.tired > 0 && g.tired < 1);
    step(g, end - start);
    assert.equal(g.fatigue, 1);
  }
});
test('shotgun falloff decreases across range planes', () => {
  assert.deepEqual([1, 5, 10, 15, 25, 50, 60].map(pelletDamage), [35, 35, 30, 19, 8, 3, 3]);
  for (let i = 6; i <= 50; i++) assert.ok(pelletDamage(i) < pelletDamage(i - 1));
});
test('M870 three-plate rate uses real impacts under different projections', () => {
  let seed = 72431;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  for (const [position, scale, offset] of [
    [0, 1, 0],
    [-1, 0.75, 0],
    [1, 1.5, 0],
    [0, 1, 45],
  ]) {
    let triples = 0;
    const g = new GunRange(random);
    g.follow = g.feedback = g.motion = false;
    g.viewport = { ...g.viewport, width: 1280 * scale, height: 720 * scale, baseScale: scale };
    for (let n = 0; n < 2000; n++) {
      g.reset();
      g.equip(2);
      g.position = position;
      g.aiming = true;
      step(g, 2, 30);
      const mid = g.snapshot().targets.find((t) => t.id === 'popper2')!;
      g.pointer.x += mid.x - g.sight.x + offset * scale;
      g.pointer.y += mid.y - g.sight.y;
      const cam = g.cam,
        rx = g.spread,
        ry = g.spreadY;
      g.press();
      const shot = g.last!;
      for (const p of shot.points) {
        const screen = worldToScreen(p.x, p.y, g.viewport, cam);
        assert.ok(
          Math.hypot((screen.x - shot.center.x) / rx, (screen.y - shot.center.y) / ry) <= 1.00001,
        );
      }
      const hits = shot.hits.filter((h) => h.id.startsWith('popper'));
      assert.ok(hits.every((h) => h.damage === 30));
      if (new Set(hits.map((h) => h.id)).size === 3) triples++;
    }
    console.log({ position, scale, offset, triples });
    assert.ok(offset ? triples === 0 : triples >= 1400 && triples <= 1600);
  }
});
