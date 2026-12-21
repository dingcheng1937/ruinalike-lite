import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readGame } from '../tools/release/sprint-kit.ts';
import { ActionFight } from '../packages/modules/depth-combat/engine/action.ts';
import { AttacheCaseBoard } from '../packages/shared/case/engine/case-board.ts';
import { DepthCombatCatalogSchema } from '../packages/schema/combat.ts';
import { GridCaseCatalogSchema } from '../packages/schema/grid-case.ts';
import {hudLimits,snapshot} from '../packages/modules/depth-combat/hud.ts';
import {settleTrack,trackLoad} from '../packages/modules/depth-combat/engine/track-result.ts';
import type {DepthCombatRequest} from '../packages/modules/depth-combat/hooks.ts';
const catalog = GridCaseCatalogSchema.parse(readGame('grid-case'));
const encounters = DepthCombatCatalogSchema.parse(readGame('combat')).encounters;
class FutureAutoFight extends ActionFight { protected override get allowAuto() { return true; } }
function fight(elite = false, Fight = ActionFight) {
  const board = new AttacheCaseBoard(catalog);
  assert.ok(board.placeFromTray(board.tray[0].uid, 2, 2, 1).ok);
  const f = new Fight(
    elite ? encounters.enc_store_guard : encounters.enc_office_guard,
    board,
    { hp: 100, maxHp: 100, knife: 100, ammo: { pistol: 18, shotgun: 3 }, bonus: 0 },
  );
  f.toggle();
  return f;
}
function incoming(f: ActionFight) {
  const e = f.foes[0];
  e.distance = e.spec.range;
  e.charge = e.spec.windup - 100;
  assert.ok(f.defend());
  assert.equal(f.defend(), false);
  f.advance(100);
  return f.strikes[0];
}
test('Single defense: perfect, post-pause downgrade and broken guard', () => {
  const normal = fight();
  assert.equal(incoming(normal).hp, 0);
  assert.equal(normal.foes[0].rest, normal.tuning.stagger);
  assert.equal(normal.foes[0].stance, 16);
  const f = fight();
  f.toggle();
  f.advance(10000);
  assert.equal(f.time, 0);
  assert.equal(f.defend(), false);
  f.toggle();
  assert.ok(incoming(f).effects.includes('普通格挡'));
  assert.equal(f.foes[0].rest, f.foes[0].spec.rest);
  assert.equal(f.foes[0].stance, f.foes[0].spec.stance);
  assert.equal(f.knife, 100 - f.tuning.guardCost);
  const broken = fight();
  broken.spend(broken.knife);
  assert.ok(incoming(broken).effects.includes('勉强招架'));
  assert.ok(broken.hp < 100 && broken.hp > 85);
  broken.foes[0].down = 500;
  assert.equal(broken.execute(broken.foes[0]), false);
});
test('blade swap blocks both actions, pauses cannot skip draw, execution lands at front', () => {
  const f = fight();
  f.toggle();
  f.swapBlade(f.blades[1].uid);
  const rear = f.foes[1];
  rear.down = 2200;
  f.advance(4000);
  f.toggle();
  assert.equal(f.defend(), false);
  assert.equal(f.execute(rear), false);
  f.advance(f.tuning.bladeDraw);
  const knife = f.knife;
  f.foes[0].down = 1000;
  assert.equal(f.executionTarget(), f.foes[0]);
  assert.equal(f.executionTarget(rear.uid), rear);
  assert.ok(snapshot(f, '', id => id).enemies.slice(0, 2).every(e => e.executable));
  assert.ok(f.execute(rear));
  assert.equal(f.foes[0].distance, f.tuning.contact);
  assert.equal(f.knife, knife - f.tuning.executeCost);
  assert.equal(f.used, 0);
});
test('holstered timers freeze and permanent orders survive draw and one shot override', () => {
  const f = fight(false, FutureAutoFight);
  const [gun, heavy] = f.guns;
  f.mode(gun);
  f.switchTo(gun.uid);
  f.target(gun.uid, 'E1', 'body');
  f.advance(900);
  const progress = gun.progress;
  f.switchTo(heavy.uid);
  f.advance(1000);
  assert.equal(heavy.auto, false);
  assert.equal(gun.progress, progress);
  f.switchTo(gun.uid);
  f.advance(f.tuning.draw);
  assert.equal(gun.progress, progress);
  assert.equal(gun.shots, 1);
  f.target(gun.uid, 'E2', 'legs', true);
  f.advance(gun.cooldown - progress);
  assert.equal(f.strikes[0].enemy, 'E2');
  assert.equal(gun.once, undefined);
  assert.deepEqual(gun.order, { enemy: 'E1', part: 'body' });
  f.foes[0].hp = 1;
  f.advance(gun.cooldown);
  assert.equal(gun.order, undefined);
  f.advance(gun.cooldown);
  assert.equal(gun.shots, 3);
});
test('manual draw buffers only the last target once, never during cooldown', () => {
  const f = fight(),
    [gun, heavy] = f.guns;
  f.switchTo(gun.uid);
  f.target(gun.uid, 'E1', 'body');
  f.switchTo(heavy.uid);
  f.target(heavy.uid, 'E1', 'legs');
  f.target(heavy.uid, 'E1', 'body');
  assert.equal(f.preselected?.part, 'body');
  f.advance(f.tuning.draw);
  assert.equal(heavy.shots, 1);
  assert.equal(f.preselected, undefined);
  f.target(heavy.uid, 'E1', 'body');
  f.target(heavy.uid, 'E1', 'body');
  assert.equal(heavy.shots, 1);
  assert.equal(f.ammo.shotgun, 2);
});
test('shared adjacent shield is one runtime instance even after rebind', () => {
  const board = new AttacheCaseBoard(catalog);
  board.moveToTray(board.placed[1].uid);
  const ward = board.placed.find((i) => board.getDef(i)?.shieldMs)!;
  board.moveOnBoard(ward.uid, 2, 0, 0);
  board.autoPlaceInBoard(board.placed[0].id);
  const f = new ActionFight(encounters.enc_office_guard, board, {
    hp: 100,
    maxHp: 100,
    knife: 100,
    ammo: { pistol: 8, shotgun: 0 },
    bonus: 0,
  });
  const [a, b] = f.guns;
  f.switchTo(a.uid);
  f.hold(b.uid);
  assert.ok(a.active && !b.active);
  f.switchTo(b.uid);
  assert.ok(!a.active && b.active);
  const layout = board.serialize();
  f.bind(b.uid, 0);
  assert.deepEqual(layout, board.serialize());
  assert.equal(f.neighbors(a.uid)[0], f.neighbors(b.uid)[0]);
  f.toggle();
  assert.equal(f.incoming(f.foes[0], 15, []), 0);
  assert.equal(f.incoming(f.foes[0], 15, []), 15);
  assert.equal(f.cores.size, 1);
  assert.ok(f.switchTo(a.uid));
  assert.equal(f.incoming(f.foes[0], 15, []), 15);
  assert.equal(f.cores.get(ward.uid)?.ready, board.getDef(ward)?.shieldMs);
});
test('shell hides anatomy and cannot stagger, consumes one intel and remaps only this enemy', () => {
  const f = fight(true, FutureAutoFight),
    g = f.guns[0],
    e = f.foes[1];
  f.mode(g);
  f.switchTo(g.uid);
  f.target(g.uid, e.uid, 'head');
  assert.equal(g.order, undefined);
  f.target(g.uid, e.uid, 'shell');
  f.advance(g.delay);
  assert.equal(e.stance, e.spec.stance);
  assert.ok(e.hp >= e.spec.hp - 1);
  f.toggle();
  f.unlock(e);
  f.unlock(e);
  assert.equal(f.consumed.length, 1);
  assert.deepEqual(f.current(g), { enemy: e.uid, part: 'body' });
  assert.ok(f.known(e).some((a) => a.part === 'weak'));
});
test('retreat interrupts fire, penalizes misses, release keeps distance and flash buys time', () => {
  const f = fight();
  f.readyWeapon();
  f.target(f.guns[0].uid, 'E1', 'body');
  f.withdraw();
  f.advance(1600);
  assert.equal(f.hp, 100);
  f.advance(1600);
  assert.ok(f.retreat < 3200 / f.tuning.pace);
  assert.ok(f.hp < 100);
  f.flash(f.bindable.find((i) => f.board.getDef(i)?.use === 'flash')!.uid);
  f.advance(1500);
  assert.equal(f.guns[0].shots, 0);
  const distance = f.living[0].distance;
  f.release();
  assert.equal(f.fleeing, 0);
  assert.equal(f.living[0].distance, distance);
  f.withdraw();
  while (!f.outcome && f.time < 12000) {
    if (f.living.some((e) => e.charge && f.windup(e) - e.charge < 150)) f.defend();
    f.advance(50);
  }
  assert.equal(f.outcome, 'evacuated');
});

test('same blade as active attacker and guard spends one durability pool across encounters', () => {
  const f = fight(),
    blade = f.blades[0];
  f.foes[0].distance = 1.5;
  f.switchTo(blade.uid);
  f.target(blade.uid, 'E1', 'body');
  f.advance(blade.delay);
  assert.equal(blade.shots, 1);
  assert.equal(f.knife, 100 - f.tuning.bladeCost);
  assert.equal(f.used, blade.cost);
  f.toggle();
  const spare = f.blades[1];
  f.swapBlade(spare.uid);
  f.spend(7);
  f.bind(spare.uid, 0);
  f.mode(f.guns[0]);
  const saved = JSON.parse(JSON.stringify(f.memory()));
  assert.equal(f.guns[0].auto, false);
  saved.modes[f.guns[0].uid] = true;
  const restored = new ActionFight(encounters.enc_office_guard, f.board, {
    combat: saved,
    hp: 100,
    maxHp: 100,
    ammo: f.ammo,
    bonus: 0,
    knife: f.knife,
  });
  assert.equal(restored.blade, spare.uid);
  assert.equal(restored.knife, f.tuning.spare - 7);
  assert.equal(restored.slots[0], spare.uid);
  assert.equal(restored.guns[0].auto, false);
  restored.swapBlade(blade.uid);
  assert.equal(restored.knife, 100 - f.tuning.bladeCost);
});
test('leg injury and longer approach both defer the next leap; more enemies increase pressure', () => {
  function pursuit(distance: number, slow: number, count: number) {
    const f = fight();
    f.foes = f.foes.slice(0, count);
    for (const e of f.foes) {
      e.distance = distance;
      e.slow = slow;
    }
    f.withdraw();
    while(!f.strikes.length && !f.outcome) f.advance(10);
    assert.ok(f.strikes.length);
    const impact=f.time;
    const delay = f.foes[0].rest;
    f.advance(f.tuning.spacing);
    return { impact, delay, hits: f.strikes.length };
  }
  const close = pursuit(4, 0, 1);
  assert.ok(pursuit(10, 0, 1).impact > close.impact);
  assert.ok(pursuit(4, 4000, 1).impact > close.impact);
  assert.ok(pursuit(10, 0, 1).delay > close.delay);
  assert.ok(pursuit(4, 4000, 1).delay > close.delay);
  assert.ok(pursuit(4, 0, 3).hits > close.hits);
});
test('one defense resolves simultaneous attacks independently', () => {
  const f = fight();
  for (const e of f.foes.slice(0, 2)) {
    e.charge = e.spec.windup - 50;
    e.distance = e.spec.range;
  }
  f.defend();
  f.advance(50);
  assert.equal(f.stats.parries, 2);
  assert.equal(f.hp, 100);
});

test('first shot waits only for draw, even after selecting another unused gun', () => {
  const f = fight(),
    [gun, heavy] = f.guns;
  f.switchTo(gun.uid);
  f.target(gun.uid, 'E1', 'body');
  f.advance(f.tuning.draw - 10);
  assert.equal(gun.shots, 0);
  f.advance(10);
  assert.equal(gun.shots, 1);
  f.switchTo(heavy.uid);
  f.target(heavy.uid, 'E1', 'body');
  f.advance(f.tuning.draw);
  assert.equal(heavy.progress, 0);
  assert.equal(heavy.shots, 1);
  f.target(heavy.uid, 'E1', 'body');
  assert.equal(heavy.shots, 1);
});
test('one press marks all current windups with independent grades', () => {
  const f = fight(),
    [a, b] = f.foes;
  for (const e of [a, b]) e.distance = e.spec.range;
  a.charge = a.spec.windup - 100;
  b.charge = b.spec.windup - 600;
  assert.ok(f.defend());
  f.advance(100);
  assert.ok(f.strikes[0].effects.includes('完美弹反'));
  f.advance(500);
  assert.ok(f.strikes[0].effects.includes('普通格挡'));
  assert.equal(f.defended.size, 0);
  a.rest = 0;
  a.charge = a.spec.windup - 100;
  f.advance(100);
  assert.equal(f.strikes[0].hp, a.spec.damage);
});
test('real-time withdrawal holds for three seconds, freezes on pause, then decays', () => {
  const f = fight();
  f.blindUntil = 20000;
  const wall = (ms: number) => f.advance(ms * f.tuning.pace);
  f.withdraw();
  wall(2000);
  f.release();
  wall(3000);
  assert.ok(Math.abs(f.retreat - 2000) < 1);
  f.toggle();
  wall(5000);
  f.toggle();
  wall(1000);
  assert.ok(Math.abs(f.retreat - 1000) < 1);
  f.withdraw();
  wall(4000);
  assert.equal(f.outcome, 'evacuated');
});

test('manual draw cancellation, switching and target death discard the shot', () => {
  for (const reason of ['cancel', 'switch', 'dead', 'withdraw']) {
    const f = fight(),
      [gun, heavy] = f.guns;
    f.switchTo(heavy.uid);
    f.target(heavy.uid, 'E1', 'body');
    assert.ok(f.preselected);
    if (reason === 'cancel') f.target(heavy.uid, 'E1', 'body', true);
    if (reason === 'switch') f.switchTo(gun.uid, heavy.uid);
    if (reason === 'dead') {
      f.foes[0].hp = 0;
      f.removeDead();
    }
    if (reason === 'withdraw') {
      f.withdraw();
      f.release();
    }
    assert.equal(f.preselected, undefined);
    f.advance(3000);
    assert.equal(heavy.shots, 0);
  }
});
test('short retreats retain preparation independently of exit progress', () => {
  const f = fight();
  f.withdraw();
  f.advance(1000 * f.tuning.pace);
  f.release();
  assert.ok(Math.abs(f.backing - 1000) < 1);
  f.advance(500 * f.tuning.pace);
  assert.ok(Math.abs(f.backing - 750) < 1);
  assert.ok(f.retreat > 990);
  f.withdraw();
  f.advance(1240 * f.tuning.pace);
  assert.equal(f.pursuit.size, 0);
  f.toggle();
  f.advance(5000);
  f.toggle();
  assert.ok(f.backing < 2000);
  f.advance(20);
  assert.equal(f.pursuit.size, 1);
  f.release();
  assert.equal(f.pursuit.size, 1);
});
test('perfect parry removes stance, enables execution and leaves front kill position', () => {
  const f = fight(),
    e = f.living[0];
  e.stance = 1;
  incoming(f);
  assert.ok(e.down);
  assert.equal(f.executionTarget(), e);
  assert.ok(f.execute(e));
  assert.equal(e.distance, f.tuning.contact);
  assert.equal(f.execute(e), false);
});

test('rage continues after release, re-press cancels recovery and pause freezes it', () => {
  const f = fight();
  f.withdraw();
  f.advance(1440);
  f.release();
  assert.equal(f.enraged, true);
  f.advance(300);
  assert.ok(f.pursuit.size);
  const remaining = f.rageRecovery;
  f.release();
  f.toggle();
  f.advance(5000);
  f.toggle();
  assert.equal(f.rageRecovery, remaining);
  f.advance(1130);
  assert.ok(f.rageRecovery > 0);
  f.withdraw();
  assert.equal(f.rageRecovery, 0);
  f.release();
  assert.equal(f.rageRecovery, 2000);
  f.advance(1440);
  assert.equal(f.enraged, false);
  assert.equal(f.backing, 0);
});
test('parrying a projectile spares its thrower, parrying a contact leap breaks stance', () => {
  for (const leap of [false, true]) {
    const f = fight(),
      e = f.foes.find((x) => x.spec.ranged)!;
    e.stance = 1;
    if (leap) f.pursuit.set(e.uid, e.distance);
    e.charge = f.windup(e) - 50;
    const melee = f.foes[0];
    melee.charge = f.windup(melee) - 50;
    f.defend();
    f.advance(50);
    assert.equal(f.stats.parries, 2);
    assert.equal(f.hp, 100);
    assert.equal(melee.stance, 16);
    assert.equal(e.stance, leap ? 0 : 1);
    assert.equal(!!e.down, leap);
    if (!leap) assert.equal(e.rest, e.spec.rest);
  }
});

test('manual defaults and proportional displacement are independent of mode', () => {
  const f = fight(),
    [g] = f.guns,
    e = f.foes[0];
  assert.ok(f.guns.every((x) => !x.auto));
  f.switchTo(g.uid);
  f.target(g.uid, e.uid, 'body');
  f.advance(g.delay);
  assert.equal(f.knockback.get(e.uid)?.meters, 1);
  f.advance(2 * g.cooldown);
  assert.equal(g.shots, 1);
  assert.ok(f.readyAt.has(g.uid));
});
test('ordinary hits preserve windup, only late hits cause a miss without guard costs', () => {
  for (const left of [185, 186]) {
    const f = fight(),
      e = f.foes[0];
    e.distance = e.spec.range;
    e.charge = e.spec.windup - left;
    f.hit(f.guns[0], e, 'body');
    assert.equal(e.charge, e.spec.windup - left);
    assert.ok(e.distance > e.spec.range);
    f.advance(190);
    assert.equal(f.strikes[0].effects.includes('挥空'), left === 185);
    assert.equal(f.knife, 100);
    assert.ok(e.rest);
    if (left === 186) assert.equal(e.distance, e.spec.range);
  }
});
test('close spread launches normal foes but not elites or distant targets', () => {
  for (const elite of [false, true]) {
    const f = fight(elite),
      e = f.foes[elite ? 1 : 0];
    e.distance = 2;
    e.charge = 100;
    f.hit(f.guns[1], e, elite ? 'shell' : 'body');
    if (!elite) {
      assert.ok(e.distance >= 6);
      assert.equal(e.charge, 0);
    } else {
      assert.ok(e.distance < 6);
      assert.equal(e.charge, 100);
    }
    const far = f.foes[0];
    far.distance = 5;
    f.hit(f.guns[1], far, 'body');
    assert.equal(f.knockback.get(far.uid)?.launch, false);
  }
});
test('extended projectile window excludes pursuit', () => {
  const f = fight(),
    e = f.foes[2];
  e.charge = e.spec.windup - 350;
  assert.ok(f.yellow(e));
  const before = snapshot(f, '', id => id);
  assert.equal(before.enemies[2].perfectMs, f.tuning.projectilePerfect);
  assert.ok(before.enemies[2].yellow);
  f.pursuit.set(e.uid, e.distance);
  e.charge = f.windup(e) - 350;
  assert.ok(!f.yellow(e));
  const after = snapshot(f, '', id => id);
  assert.equal(after.enemies[2].perfectMs, f.tuning.perfect);
  assert.ok(!after.enemies[2].yellow);
});

test('HUD reflects current guard cost, retreat and recovery without replaying time', () => {
  const f = fight();
  f.tuning.guardCost = 1;
  f.withdraw();
  f.advance(f.chaseDelay * f.tuning.pace + 10);
  f.release();
  const frame = snapshot(f, '', id => id);
  assert.equal(frame.guardCost, 1);
  assert.ok(frame.enraged);
  assert.equal(frame.backing, f.chaseDelay);
  assert.equal(frame.rageRecovery, f.recoveryDuration);
});

test('MVP HUD capacity, detached frames and hidden anatomy', () => {
  const f=fight(true);
  const frame=snapshot(f,'',id=>id);
  assert.deepEqual(frame.enemies[1].parts.map(p=>p.part),['shell']);
  f.foes[1].hp=0;
  assert.ok(frame.enemies[1].hp>0);
  assert.ok(frame.board.cols<=hudLimits.cols && frame.board.rows<=hudLimits.rows);
  for(const enc of Object.values(encounters)){
    if(!enc.track) continue;
    assert.ok(enc.wave.length<=hudLimits.enemies);
    assert.ok((enc.track.action?.slots??f.tuning.slots)<=hudLimits.slots);
    for(const spec of Object.values(enc.track.enemies))
      assert.ok((spec.anatomy?.length??4)<=hudLimits.parts);
  }
});

test('unknown shells take chip only, even at the end of a windup; intel restores control', () => {
  const f=fight(true), e=f.foes[1], gun=f.guns[1];
  e.distance=2;
  e.charge=f.windup(e)-50;
  f.hit(gun,e,'shell');
  assert.ok(e.hp<e.spec.hp);
  assert.equal(e.distance,2);
  assert.equal(e.stance,e.spec.stance);
  assert.equal(e.charge,f.windup(e)-50);
  assert.ok(!f.whiffs.has(e.uid) && !f.stepIn.has(e.uid) && !f.knockback.has(e.uid));
  f.advance(50);
  assert.ok(f.hp<100);
  f.toggle();
  f.unlock(e);
  f.toggle();
  f.hit(gun,e,'weak');
  assert.ok(e.distance>2 && e.stance<e.spec.stance);
});

test('combat pause locks grips and preserves the single buffered shot',()=>{
  const f=fight(), [a,b]=f.guns;
  f.switchTo(a.uid);
  f.target(a.uid,'E1','legs');
  f.toggle();
  assert.equal(f.switchTo(b.uid),false);
  f.hold(a.uid);
  f.advance(3000);
  assert.ok(a.active && !b.active);
  assert.equal(a.delay,f.tuning.draw);
  f.toggle();
  f.advance(4000);
  assert.equal(a.shots,1);
  assert.equal(b.shots,0);
});

test('empty gun and broken blade cannot spend resources or leave a delayed attack',()=>{
  const f=fight(),g=f.guns[0];
  f.ammo.pistol=0;
  f.switchTo(g.uid);
  f.target(g.uid,'E1','legs');
  f.advance(f.tuning.draw);
  f.ammo.pistol=1;
  g.order={enemy:'E1',part:'body'};
  g.once={enemy:'E2',part:'head'};
  f.advance(g.cooldown);
  assert.equal(g.shots,0);
  f.spend(f.knife);
  assert.equal(f.switchTo(f.blade),false);
  assert.ok(g.active);
  assert.equal(f.executionTarget(),undefined);
  assert.ok(f.defend());
});

test('evacuation and re-entry preserve costs, surviving enemies, intel and individual knives',()=>{
  const f=fight(true), e=f.foes[1];
  f.toggle();
  f.unlock(e);
  const original=f.blade;
  const spare=f.blades[1].uid;
  f.swapBlade(spare);
  f.toggle();
  f.spend(3);
  f.readyWeapon();
  f.target(f.guns[0].uid,e.uid,'weak');
  f.advance(f.tuning.draw);
  assert.ok(e.hp<e.spec.hp);
  f.withdraw();
  f.flash(f.bindable.find(i=>f.board.getDef(i)?.use==='flash')!.uid);
  for(let i=0;i<200 && !f.outcome;i++) f.advance(50);
  assert.equal(f.outcome,'evacuated');
  const req:DepthCombatRequest={encounterId:'enc_store_guard',encounter:encounters.enc_store_guard,
    playerHp:100,maxHp:100,knifeDurability:100,availableWeapons:['pistol','shotgun'],
    ammo:{pistol:{mag:6,reserve:12},shotgun:{mag:3,reserve:0}},medicalItems:[],enemiesSnapshot:null};
  const result=settleTrack(f,req);
  assert.equal(result.stats.pistolShots,1);
  assert.equal(f.consumed.length,2);
  const board=AttacheCaseBoard.deserialize(result.layout,catalog);
  const next=new ActionFight(req.encounter,board,trackLoad({...req,combat:result.combat,
    ammo:result.nextAmmo,playerHp:result.nextHp,knifeDurability:result.nextKnifeDurability,enemiesSnapshot:result.remainingEnemies}));
  assert.deepEqual(next.ammo,f.ammo);
  assert.deepEqual(next.durability,f.durability);
  assert.equal(next.blade,spare);
  assert.equal(next.durability[original],100);
  assert.equal(next.foes.find(x=>x.uid===e.uid)?.hp,e.hp);
  assert.ok(!next.unknown(next.foes[1]));
  for(const id of f.consumed) assert.ok(!board.placed.some(i=>i.uid===id)&&!next.slots.includes(id));
  const archived=new ActionFight(req.encounter,board,trackLoad({...req,archive:[e.unit.archetypeId]}));
  assert.ok(!archived.unknown(archived.foes[1]));
});
