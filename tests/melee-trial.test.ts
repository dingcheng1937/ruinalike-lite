import assert from 'node:assert/strict';
import test from 'node:test';
import { CORRIDOR_ROOMS } from '../packages/combat-core/corridor-rooms.ts';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import type { PelletHitInput } from '../packages/modules/depth-combat/engine/fps-arena-types.ts';
import {
  meleeCrowdWave,
  meleeTrialWave,
  STARTER_CROWD_LOADOUT,
  TRIAL_LOADOUT,
} from '../packages/modules/depth-combat/engine/melee-trial.ts';
import { TRIAL_MELEE, chargedStrike } from '../packages/modules/depth-combat/engine/melee.ts';

function startEncounter(mixed: boolean, trial: boolean) {
  const run = new FpsRunController(42);
  run.board.placed = [];
  run.board.tray = [];
  run.board.rebuildOccupancy();
  for (const [id, x, y, count = 1] of TRIAL_LOADOUT) {
    const [item] = run.board.addItemToTray(id, count);
    run.board.placeFromTray(item.uid, x, y, 0);
    assert.ok(run.board.placed.includes(item) || run.board.placed.some(i => i.uid === item.uid), id);
  }
  run.nextWave = meleeTrialWave(mixed);
  const arena = run.startCombat(trial ? 'melee-trial' : 'practice', CORRIDOR_ROOMS.wide_hall);
  return { arena, foe: arena.enemies[0], room: arena.corridor! };
}

function fight(mixed = false, trial = true) {
  const scene = startEncounter(mixed, trial);
  scene.foe.distance = scene.foe.visualDistance = 1.6;
  scene.foe.lanePosition = 0;
  return scene;
}

const aim = (enemyUid: string, part: PelletHitInput['part'] = 'body') => ({
  hit: { enemyUid, part, lx: 79, ly: 93, wx: 640, wy: 360 },
});

test('trial kit fits the actual case, leaves original practice and enemy actions untouched', () => {
  const { arena: a, foe } = fight();
  assert.deepEqual(a.slots.map(s => s.key),
    ['simple_knife', 'steel_pipe', 'hand_axe', 'sls_pistol', 'crossbow', 'bow']);
  assert.equal(a.enemyMelee(foe)?.light.recoveryMs, 560);
  assert.equal(a.meleeSpec.light.recoveryMs, 400);
  const { arena: old } = fight(false, false);
  assert.equal(old.meleeTrial, false);
  assert.equal(old.holsterWeapon(), false);
  assert.equal(old.meleeSpec.light.recoveryMs, 300);
  old.selectSlot(3);
  assert.equal(old.triggerQuickKnife()[0].dmg, 14);
  assert.equal(old.knife, 34);
});

test('first visible pixel selects the knife part, including the edge of a limb', () => {
  for (const part of ['head', 'body', 'legs', 'hand'] as const) {
    for (const heavy of [false, true]) {
      const { arena: a, foe } = fight();
      const sample = aim(foe.uid, part);
      foe.distance = 1.48;
      foe.lanePosition = .56; // outside the old cone around the body's centre
      if (heavy) { a.beginMeleeCharge(); a.elapsedMs += 800; }
      const before = a.knife;
      const preview = a.meleePreview(sample);
      assert.equal(preview.part, part);
      assert.equal(preview.targets.length, 1);
      assert.equal(a.knife, before);
      const hits = heavy ? a.releaseMeleeCharge(sample) : a.triggerQuickKnife('light', sample);
      assert.equal(hits.length, 1);
      assert.equal(hits[0].part, part);
      assert.equal(hits[0].enemyUid, foe.uid);
      assert.equal(foe.recentHitPart, part);
      assert.deepEqual(foe.decals[0], { lx: 79, ly: 93, kind: 'blood' });
      assert.equal(a.knife, before - (heavy ? 4 : 2));
    }
  }
});

test('knife misses through transparent space, beyond reach, and behind solid cover', () => {
  const { arena: a, foe, room } = fight(true);
  const rear = a.enemies[1];
  assert.equal(a.meleePreview({}).targets.length, 0);
  assert.equal(a.meleePreview(aim(rear.uid)).targets.length, 0);
  const miss = a.triggerQuickKnife('light', {});
  assert.equal(miss[0].kind, 'safe');
  assert.equal(a.knife, 36);
  assert.equal(a.stamina, 86);
  const box = room.boxes[0];
  a.elapsedMs += 400;
  room.x = foe.lanePosition = box.x;
  room.z = box.z - .99;
  assert.equal(a.meleePreview(aim(foe.uid)).targets.length, 0);
  const before = foe.hp;
  const sample = { bay: box.bay };
  assert.equal(a.meleePreview(sample).box, box);
  const hit = a.triggerQuickKnife('light', sample);
  assert.equal(hit.length, 1);
  assert.equal(hit[0].hitSource, 'wood');
  assert.equal(foe.hp, before);
  assert.equal(room.integrity(box.bay), 60);
  assert.equal(a.knife, 34);
});

test('trial light, heavy and fully charged strikes order damage, push and stance by weapon', () => {
  for (const mode of ['light', 'heavy', 'charged'] as const) {
    const attacks = Object.values(TRIAL_MELEE).map(s => mode === 'charged'
      ? chargedStrike(s.heavy, s.light.push, 1) : s[mode]);
    for (const prop of ['damage', 'push', 'stance', 'recoveryMs'] as const) {
      assert.ok(attacks[0][prop] < attacks[1][prop] && attacks[1][prop] < attacks[2][prop], prop);
    }
    assert.deepEqual(attacks.map(x => x.pierceFalloff.length + 1), [1, 2, 3]);
  }
});

test('trial sweep gives secondary victims a reaction and spends only once', () => {
  for (const [slot, count] of [[1,2],[2,3]]) {
    const { arena: a } = fight(true);
    a.selectSlot(slot);
    for (const [i, e] of a.enemies.entries()) {
      e.lanePosition = .46 * (i - 1);
      e.distance = e.visualDistance = 1.75;
    }
    const before = a.knife;
    const hits = a.triggerQuickKnife();
    assert.equal(hits.length, count);
    assert.equal(a.knife, before - a.meleeSpec.light.hitCost);
    for (const hit of hits) {
      const foe = a.enemies.find(e => e.uid === hit.enemyUid)!;
      assert.ok(foe.stance < foe.spec.maxStance);
      assert.ok(foe.distance > 1.75);
      assert.equal(foe.recentHitPart, 'body');
    }
  }
});

test('each trial tool lowers only below its own light threshold and preserves defensive inputs', () => {
  for (const [slot, cost, lock, cooldown] of [[0,14,100,400],[1,18,170,600],[2,24,200,740]]) {
    const { arena: a } = fight();
    a.selectSlot(slot);
    const before = a.knife;
    a.stamina = cost - 1;
    assert.ok(a.meleeExhausted);
    a.beginMeleeCharge();
    assert.equal(a.meleeCharge, undefined);
    assert.deepEqual(a.triggerQuickKnife(), []);
    assert.equal(a.knife, before);
    assert.equal(a.stamina, cost - 1);
    a.stamina = cost;
    assert.equal(a.meleeExhausted, false);
    a.beginMeleeCharge();
    assert.equal(a.meleeCharge, undefined);
    assert.equal(a.meleeExhausted, false);
    a.triggerQuickKnife();
    assert.equal(a.stamina, 0);
    assert.ok(a.defenseLocked);
    a.elapsedMs += lock;
    assert.equal(a.defenseLocked, false);
    assert.ok(a.recoveringMelee);
    a.elapsedMs += cooldown - lock;
    assert.equal(a.recoveringMelee, false);
    a.stamina = 5;
    assert.ok(a.triggerGuard());
  }
});

test('V holsters without changing ammo, slots, cooldown, or the selected blade', () => {
  const { arena: a, foe } = fight();
  a.selectSlot(1);
  const blade = a.blade;
  a.beginMeleeCharge();
  assert.ok(a.meleeCharge);
  assert.ok(a.holsterWeapon());
  assert.equal(a.meleeCharge, undefined);
  assert.equal(a.holsterWeapon(), false);
  assert.equal(a.activeWeapon.id, 'unarmed');
  assert.equal(a.knife, 60);
  const fist = a.triggerQuickKnife();
  assert.match(fist[0].label, /拳击/);
  assert.equal(a.stamina, 88);
  assert.equal(a.knife, 60);
  a.selectSlot(1);
  assert.equal(a.activeWeapon.id, 'steel_pipe');
  assert.equal(a.blade, blade);
  assert.deepEqual(a.triggerQuickKnife(), []);
  a.selectSlot(4);
  assert.equal(a.activeAmmo?.mag, 1);
  const ammo = { ...a.activeAmmo };
  const slots = a.slots.map(s => s.key);
  assert.ok(a.holsterWeapon());
  assert.equal(a.activeAmmo, null);
  foe.proneMs = 2000;
  assert.equal(a.canFinish, false);
  assert.equal(a.triggerExecute()?.kind, 'block');
  assert.equal(a.interaction, undefined);
  a.selectSlot(4);
  assert.deepEqual(a.activeAmmo, ammo);
  assert.deepEqual(a.slots.map(s => s.key), slots);
  assert.equal(a.blade, blade);
  a.holsterWeapon();
  a.selectSlot(5);
  assert.equal(a.activeWeapon.id, 'bow');
  assert.equal(a.holstered, false);
});

test('the same sidestep buys a safe shot only after contact, not a missed stab', () => {
  for (const input of ['wait', 'miss', 'stab']) {
    const { arena, foe, room } = startEncounter(true, true);
    const advance = (frames: number) => {
      for (let i = 0; i < frames; i++) arena.step(1 / 60);
    };
    // Approach from the unmodified spawn. Decide while the front enemy winds up.
    room.key('KeyW', true);
    advance(56);
    room.key('KeyW', false);
    advance(2);
    assert.ok(foe.chargeMs > 0);
    if (input !== 'wait') arena.triggerQuickKnife('light', input === 'stab' ? aim(foe.uid) : {});
    advance(24); // 400 ms light recovery, including the empty swing.
    room.key('KeyA', true);
    advance(36);
    room.key('KeyA', false);
    assert.ok(room.x < -1.2);
    const contact = input === 'stab';
    assert.equal(arena.hp, contact ? 100 : 88, input);
    assert.equal(arena.stats.interrupts, contact ? 1 : 0, input);
    const flank = arena.enemies.find(e => !e.spec.ranged && e !== foe)!;
    assert.equal(Math.abs(flank.lanePosition! - room.x) > .8, contact, input);
  }
});

test('sidestep keeps a real lane briefly, then enemies re-form even after another light hit', () => {
  for (const side of [-1, 1]) {
    const { arena: a, foe, room } = fight(true);
    const ally = a.enemies[2];
    ally.distance = 3;
    ally.lanePosition = -.66;
    a.triggerQuickKnife('light', aim(foe.uid));
    const code = side < 0 ? 'KeyA' : 'KeyD';
    room.key(code, true);
    for (let i = 0; i < 80; i++) a.step(.01);
    room.key(code, false);
    for (let i = 0; i < 20; i++) a.step(.01);
    assert.ok(room.x * side > 1.5);
    assert.ok(Math.abs(foe.lanePosition!) < .55);
    assert.ok(Math.abs(ally.lanePosition!) < .55);
    room.openFiringLane('light', 400);
    for (let i = 0; i < 100; i++) a.step(.01);
    assert.ok(foe.lanePosition! * side > .65);
  }
});

test('bare-hand parry keeps the stored knife intact, takes chip damage, and allows a counter kick', () => {
  for (const holster of [false, true]) {
    const { arena: a, foe, room } = fight(true);
    if (holster) assert.ok(a.holsterWeapon());
    const knife = a.knife;
    for (let i = 0; i < 200 && !a.isEnemyInYellowWindow(foe); i++) a.step(.01);
    assert.ok(a.isEnemyInYellowWindow(foe));
    a.triggerGuard();
    a.releaseGuard();
    for (let i = 0; i < 36 && !a.stats.parries; i++) a.step(.01);
    assert.equal(a.stats.parries, 1);
    assert.equal(a.hp < 100, holster);
    assert.equal(a.knife, knife - (holster ? 0 : 1));
    assert.equal(a.getExecutionTarget(), foe);
    a.triggerExecute();
    assert.equal(a.interaction?.kind, 'kick');
    assert.equal(a.holsterWeapon(), false);
    for (let i = 0; i < 65; i++) a.step(.01);
    assert.ok(foe.proneMs);
    room.key('KeyA', true);
    for (let i = 0; i < 72; i++) a.step(.01);
    room.key('KeyA', false);
    for (let i = 0; i < 95; i++) a.step(.01);
    assert.ok(room.x < -1.5);
    // The ally can step further away to avoid the downed body. What matters
    // is whether it has filled the player's new firing lane.
    assert.ok(a.enemies[2].lanePosition! - room.x > 1.2, 'enough room to aim after a full bow draw');
  }
});

test('switching, holstering, and punching cannot turn a gun into a free quick strike', () => {
  const { arena: a, foe } = fight();
  a.selectSlot(3);
  assert.deepEqual(a.triggerQuickKnife(), []);
  assert.equal(a.knife, 36);
  assert.equal(a.stamina, 100);
  a.holsterWeapon();
  const hp = foe.hp;
  assert.deepEqual(a.triggerQuickKnife('thrust'), []);
  assert.equal(foe.hp, hp);
  a.triggerQuickKnife();
  a.selectSlot(0);
  a.holsterWeapon();
  assert.deepEqual(a.triggerQuickKnife(), []);
  assert.equal(a.stamina, 88);
  assert.equal(a.knife, 36);
  a.selectSlot(0);
  a.elapsedMs += 500;
  assert.equal(a.triggerQuickKnife('light', aim(foe.uid))[0].part, 'body');
  assert.equal(a.knife, 34);
});

test('a turning player sees the hit from the attacker’s screen side without changing damage', () => {
  for (const yaw of [-50, 0, 50]) {
    const { arena: a, room } = fight();
    room.yaw = yaw;
    let hit;
    for (let i = 0; i < 250 && !hit; i++) hit = a.step(.01).find(e => e.kind === 'hurt');
    assert.ok(hit);
    assert.equal(hit.laneSide, yaw === 0 ? 'center' : yaw < 0 ? 'right' : 'left');
    assert.equal(a.hp, 88);
  }
});

test('an empty stab checks a single line and cannot clip a wall beside it', () => {
  const { room, arena: a } = fight();
  room.x = room.room!.halfWidth - .25;
  room.yaw = 6;
  assert.deepEqual(a.meleePreview({}).obstacles, []);
  room.yaw = 20;
  assert.equal(a.meleePreview({}).obstacles[0].key, 'right');
  const hit = a.triggerQuickKnife('light', {});
  assert.deepEqual(hit[0].meleeObstacle, { angle: 0, material: 'wall' });
  assert.equal(a.knife, 36);
});

test('4-6 enemy crowd and extraction main run preserve formal V quick-melee while opening backline firing lanes and conserving starter 36-durability knife', () => {
  function startCrowd(count: 4 | 6) {
    const run = new FpsRunController(42);
    run.board.placed = [];
    run.board.tray = [];
    run.board.rebuildOccupancy();
    for (const [id, x, y, qty = 1] of STARTER_CROWD_LOADOUT) {
      const [item] = run.board.addItemToTray(id, qty);
      run.board.placeFromTray(item.uid, x, y, 0);
    }
    run.nextWave = meleeCrowdWave(count);
    const arena = run.startCombat(
      'melee-crowd',
      count === 6 ? CORRIDOR_ROOMS.junction : CORRIDOR_ROOMS.wide_hall,
    );
    return { run, arena, room: arena.corridor! };
  }

  for (const count of [4, 6] as const) {
    const { arena, room } = startCrowd(count);
    assert.equal(arena.enemies.length, count);
    assert.equal(arena.meleeFeatures.staggerFiringLane, true);
    assert.equal(arena.meleeFeatures.manualHolsterOnly, true);
    assert.equal(arena.meleeFeatures.rangedCoverPeek, true);

    // Select pistol (slot 1), then verify V toggles empty hands (unarmed) instead of quick-knife
    const pistolSlot = arena.slots.findIndex((s) => s.key === 'sls_pistol');
    const knifeSlot = arena.slots.findIndex((s) => s.key === 'simple_knife');
    arena.selectSlot(pistolSlot);
    assert.equal(arena.activeWeapon.id, 'sls_pistol');
    assert.equal(arena.toggleHolster(), true, 'V toggles weapon to empty hands');
    assert.equal(arena.holstered, true);
    assert.equal(arena.activeWeapon.id, 'unarmed');
    assert.equal(arena.toggleHolster(), true, 'pressing V again restores weapon');
    assert.equal(arena.holstered, false);
    assert.equal(arena.activeWeapon.id, 'sls_pistol');

    // Switch to knife (slot 0) to open the firing lane against front melee enemies
    arena.selectSlot(knifeSlot);
    assert.equal(arena.knife, 36);

    // Advance until a front melee enemy is within Euclidean knife reach and face them
    for (let i = 0; i < 160; i++) {
      const target = arena.livingEnemies.find((e) => !e.spec.ranged && room.reachable(e));
      if (!target) break;
      const dx = (target.lanePosition ?? 0) - room.x;
      if (Math.hypot(dx, target.distance) <= 1.56) break;
      room.key('KeyW', target.distance > 1.56);
      room.key('KeyA', dx < -0.18);
      room.key('KeyD', dx > 0.18);
      arena.step(1 / 60);
    }
    room.key('KeyW', false);
    room.key('KeyA', false);
    room.key('KeyD', false);
    const front = arena.livingEnemies
      .filter((e) => !e.spec.ranged && room.reachable(e))
      .sort(
        (l, r) =>
          Math.hypot((l.lanePosition ?? 0) - room.x, l.distance) -
          Math.hypot((r.lanePosition ?? 0) - room.x, r.distance),
      )[0];
    room.yaw = (Math.atan2((front.lanePosition ?? 0) - room.x, front.distance) * 180) / Math.PI;

    // Strike with equipped knife to open the firing lane, then switch back to pistol for backline pick
    const slash = arena.triggerQuickKnife('light');
    assert.ok(slash.some((ev) => ev.enemyUid), `knife strike must connect in ${count}-enemy crowd`);
    assert.equal(arena.knife, 34);
    arena.selectSlot(pistolSlot);

    // Sidestep to the unobstructed left flank (wide_hall right flank has a cover crate at seed 42)
    room.key('KeyA', true);
    for (let i = 0; i < 54; i++) arena.step(1 / 60);
    room.key('KeyA', false);
    assert.ok(room.x < -1.1);
    const backline = arena.livingEnemies.find((e) => e.spec.ranged && room.reachable(e))
      ?? arena.livingEnemies.find((e) => e.spec.ranged)!;
    assert.ok(room.reachable(backline), `opened unobstructed sightline to ${backline.spec.id} in ${count}-enemy crowd`);
    room.yaw = (Math.atan2((backline.lanePosition ?? 0) - room.x, backline.distance) * 180) / Math.PI;
    assert.ok(
      arena.livingEnemies
        .filter((e) => !e.spec.ranged)
        .every((e) => Math.abs((e.lanePosition ?? 0) - room.x) > 0.5),
      `melee crowd stayed anchored away from sidestep lane in ${count}-enemy fight`,
    );
    const beforeRearHp = backline.hp;
    arena.fireWeapon(arena.activeWeapon, [{ enemyUid: backline.uid, part: 'head' }], { focused: true });
    assert.ok(backline.hp < beforeRearHp, `backline ${backline.spec.id} hit after V lane-open in ${count}-enemy crowd`);
  }

  // Compare starter 36-durability knife wear: pure knife attrition vs V lane-open + scarce ranged picks
  const pureMelee = startCrowd(4).arena;
  pureMelee.selectSlot(0);
  let pureSwings = 0;
  while (pureMelee.livingEnemies.length > 0 && pureMelee.knife >= 2 && pureSwings < 40) {
    if (pureMelee.stamina < pureMelee.attackCost.light) {
      pureMelee.stamina = pureMelee.attackCost.light;
    }
    const first = pureMelee.livingEnemies[0];
    first.distance = 1.4;
    first.lanePosition = pureMelee.corridor!.x;
    pureMelee.corridor!.yaw = 0;
    pureMelee.triggerQuickKnife('light');
    pureMelee.elapsedMs += 350;
    pureSwings++;
  }
  assert.equal(pureMelee.knife, 0, 'pure 36-durability knife spam breaks against 4-enemy crowd (595 total HP)');
  assert.ok(pureMelee.livingEnemies.length > 0, 'broken knife forces unarmed fallback if player never uses ranged tools');

  // Extraction main run activates lane-opening & blade-eye while classic 3-stage stays isolated
  const extRun = new FpsRunController(17, undefined, undefined, { mode: 'extraction' });
  extRun.quickCraftStarterGear();
  const extCombat = extRun.startCombat('run');
  assert.equal(extCombat.meleeFeatures.staggerFiringLane, true);
  assert.equal(extCombat.meleeFeatures.preciseKnifeAim, true);
  assert.equal(extCombat.meleeFeatures.manualHolsterOnly, true);
  assert.equal(extCombat.meleeFeatures.rangedCoverPeek, true);
  assert.equal(extCombat.meleeTrial, false);

  const classicRun = new FpsRunController(17, undefined, undefined, { mode: 'classic' });
  const classicCombat = classicRun.startCombat('run');
  assert.equal(classicCombat.meleeFeatures.staggerFiringLane, undefined);
  assert.equal(classicCombat.meleeFeatures.preciseKnifeAim, undefined);
});
