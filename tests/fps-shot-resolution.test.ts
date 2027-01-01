import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSeededRng } from '../packages/modules/depth-combat/engine/corridor-adapter.ts';
import { FpsArenaEngine } from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import { createFpsRunCatalog } from '../packages/modules/depth-combat/engine/fps-run-catalog.ts';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import { stepProjectiles as legacyStep } from '../packages/modules/depth-combat/engine/fps-ballistics.ts';
import {
  launchProjectile, resolveProjectileImpact, stepProjectiles, type ProjectileEntity,
} from '../packages/modules/depth-combat/engine/fps-projectiles.ts';
import {
  collectHitscan, impactMaterials, pelletHitsAt, type ShotTrace,
} from '../packages/modules/depth-combat/components/fps/ranged-hits.ts';

const viewport = { width: 960, height: 540, worldW: 1280, worldH: 720, baseScale: 0.75 };
const camera = { camX: 640, camY: 360, zoom: 2, shakeX: 3, shakeY: -6 };
const center = { sx: 483, sy: 264 };
const from = { x: 0, y: 0 };
const to = { x: 120, y: 60 };
const noSample = (): never => assert.fail('this impact must not query a new target');

function elementalArena() {
  const run = new FpsRunController(17);
  assert.ok(run.applyPreset('elemental_combo'));
  return run.startCombat();
}

test('即时射击 · 同一取点按穿透顺序保留部位、局部坐标和世界坐标', () => {
  const c = elementalArena();
  const [front, back] = c.livingEnemies;
  const weapon = { ...c.activeWeapon, pierce: true };
  const shot = collectHitscan(c, weapon, [center], viewport, camera, (x, y, penetrate) => {
    assert.deepEqual([x, y, penetrate], [640, 360, true]);
    return { hits: [
      { layout: { enemy: front }, part: 'shell', lx: 0.2, ly: 0.4 },
      { layout: { enemy: back }, part: 'head', lx: 0.5, ly: 0.1 },
    ] };
  });
  assert.deepEqual(shot.hits, [
    { enemyUid: front.uid, part: 'shell', lx: 0.2, ly: 0.4, wx: 640, wy: 360 },
    { enemyUid: back.uid, part: 'head', lx: 0.5, ly: 0.1, wx: 640, wy: 360 },
  ]);
  assert.deepEqual(shot.contacts.map(p => p.material), ['metal', 'head']);
  assert.equal(shot.hitObject, false);
  assert.equal(c.stats.shotsFired, 0);
});

test('散射 · 零号掩体逐弹累加，同一飞斧和道具只结算一次，接触反馈逐弹保留', () => {
  const c = elementalArena();
  const prop = { prop: { id: 'barrel' }, x: 51, y: 72, size: 45 };
  const traces: ShotTrace[] = [
    { bay: 0, hits: [] }, { bay: 0, hits: [] },
    { axe: { id: 'a' }, hits: [] }, { axe: { id: 'a' }, hits: [] },
    { prop, hits: [] }, { prop, hits: [] }, { hits: [] },
  ];
  const pellets = traces.map((_, i) => ({ ...center, sx: center.sx + i * 3 }));
  let index = 0;
  const shot = collectHitscan(c, c.activeWeapon, pellets, viewport, camera, () => traces[index++]);
  assert.deepEqual([...shot.crates], [[0, c.activeWeapon.damage * 2]]);
  assert.deepEqual([...shot.axes], [['a', { x: 646, y: 360 }]]);
  assert.deepEqual([...shot.props], [['barrel', prop]]);
  assert.deepEqual(shot.contacts.map(p => p.material), ['wood', 'wood', 'metal', 'metal', 'metal', 'metal', 'wall']);
  assert.ok(shot.hitObject);
  assert.deepEqual(shot.hits, []);
  assert.deepEqual(impactMaterials(c, { x: 640, y: 718 }, { hits: [] }, viewport), ['floor']);
});

for (const actionModel of ['legacy', 'unified'] as const) {
  test(`即时射击 · ${actionModel} 单次扣弹，拒绝开火不生效`, () => {
    const c = new FpsArenaEngine(createFpsRunCatalog(), { actionModel, rng: makeSeededRng(17) });
    const enemy = c.livingEnemies[0];
    const hp = enemy.hp;
    const mag = c.activeAmmo!.mag;
    const shot = collectHitscan(c, c.activeWeapon, [center], viewport, camera, (_, __, pierce) => {
      assert.equal(pierce, false);
      return { hits: [{ layout: { enemy }, part: 'body', lx: 0.45, ly: 0.6 }] };
    });
    const fire = () => c.commitUnifiedRangedFire(c.activeWeapon, shot.hits, { consumeResource: true, hitObject: shot.hitObject });
    assert.equal(c.activeAmmo!.mag, mag);
    assert.equal(fire().fired, true);
    assert.ok(enemy.hp < hp);
    const after = enemy.hp;
    c.paused = true;
    assert.deepEqual(fire(), { fired: false, buffered: false, events: [] });
    assert.equal(enemy.hp, after);
    assert.equal(c.activeAmmo!.mag, mag - 1);
    assert.equal(c.stats.shotsFired, 1);
  });
}

test('投射物 · 保持原有弹道、重力、顺序与旧导入入口，跨步仅触发一次', () => {
  assert.equal(legacyStep, stepProjectiles);
  const queue = [
    launchProjectile(from, to, { type: 'grenade', damage: 73 }),
    launchProjectile(from, to, { type: 'flashbang' }),
    launchProjectile(from, to, { type: 'fireball', damage: 41 }),
    launchProjectile(from, to, { type: 'meteor' }),
    launchProjectile(from, to, { type: 'icelance' }),
  ];
  assert.deepEqual(queue.map(p => [p.type, p.life, p.vy, p.g, p.damage, p.radius, p.aoeRadius]), [
    ['grenade', 0.4, -10, 780, 73, 10, 175],
    ['flashbang', 0.36, 60 / 0.36 - 140, 760, 12, 8, 210],
    ['fireball', 0.3, 160, 160, 41, 13, 110],
    ['fireball', 0.42, 60 / 0.42, 0, 145, 26, 210],
    ['icelance', 0.2, 300, 0, 55, 6, 0],
  ]);
  assert.deepEqual(stepProjectiles(queue, 0.1), []);
  assert.equal(queue[0].x, 30);
  assert.ok(Math.abs(queue[0].y - 6.8) < 1e-8);
  assert.deepEqual(stepProjectiles(queue, 0.1).map(e => [e.x, e.y]), [[120, 60]]);
  assert.deepEqual(stepProjectiles(queue, 0.35).map(e => e.projectile.damage), [145, 41, 12, 73]);
  assert.deepEqual(stepProjectiles(queue, 1), []);
});

test('投射物 · 闪光、爆破、燃烧各走原结算，只有冰枪在落点重新取样', () => {
  // Seed 17, elemental preset, two enemies in the first corridor.
  for (const [type, damage, kinds] of [
    ['grenade', 14, ['aoe', 'aoe']],
    ['flashbang', 10, ['flash']],
    ['fireball', 14, ['aoe', 'aoe']],
    ['icelance', 43, ['hit']],
  ] as const) {
    const c = elementalArena();
    const enemy = c.livingEnemies[0];
    const hp = 500;
    enemy.hp = hp;
    const shot = type === 'grenade' || type === 'fireball' ? { type, damage: 24 } : { type };
    const queue = [launchProjectile(from, to, shot)];
    assert.deepEqual(stepProjectiles(queue, 0.1), []);
    assert.equal(enemy.hp, hp);
    const [impact] = stepProjectiles(queue, type === 'icelance' ? 0.1 : 0.4);
    let samples = 0;
    const events = resolveProjectileImpact(c, impact, point => {
      samples++;
      assert.deepEqual([point.x, point.y], [120, 60]);
      return pelletHitsAt({ hits: [{ layout: { enemy }, part: 'body', lx: 0.5, ly: 0.6 }] }, point);
    });
    assert.equal(samples, type === 'icelance' ? 1 : 0);
    assert.deepEqual(events?.map(event => event.kind), kinds, type);
    assert.equal(hp - enemy.hp, damage, type);
    assert.equal(c.stats.shotsFired, type === 'icelance' ? 1 : 0);
    assert.equal(c.blindMs, type === 'flashbang' ? 3500 : 0);
    assert.equal(enemy.burnTimer, type === 'fireball' ? 3.5 : 0);
    assert.equal(enemy.chill, type === 'icelance' ? 56 : 0);
    assert.deepEqual(stepProjectiles(queue, 1), []);
  }
});

test('追踪弹 · 只对原目标结算，失去锁定时不转击其他敌人', () => {
  const c = elementalArena();
  const [front, target] = c.livingEnemies;
  const original = [front.hp, target.hp];
  const missile: ProjectileEntity = {
    type: 'missile', ...from, vx: 0, vy: 0, g: 0, life: 0.45, maxLife: 0.45,
    damage: 42, radius: 6, aoeRadius: 0, targetId: target.uid,
  };
  const queue = [missile];
  assert.deepEqual(stepProjectiles(queue, 0.2, id => id === target.uid ? to : null), []);
  const [impact] = stepProjectiles(queue, 0.3, () => null);
  assert.deepEqual([impact.x, impact.y], [120, 60]);
  assert.deepEqual(resolveProjectileImpact(c, impact, noSample)?.map(e => e.enemyUid), [target.uid]);
  assert.equal(original[1] - target.hp, 34);
  missile.targetId = null;
  assert.equal(resolveProjectileImpact(c, impact, noSample), undefined);
  assert.equal(front.hp, original[0]);
  assert.equal(c.stats.shotsFired, 1);
});
