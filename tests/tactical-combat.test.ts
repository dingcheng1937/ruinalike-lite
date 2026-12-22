import assert from 'node:assert/strict';
import test from 'node:test';
import { TacticalPlayer } from '../packages/combat-core/tactical.ts';
import { projectTacticalEnemy, strikeDepth } from '../packages/combat-space/tactical-projection.ts';
import {
  ENEMY_SPECS,
  FpsArenaEngine,
} from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import { createFpsRunCatalog } from '../packages/modules/depth-combat/engine/fps-run-catalog.ts';
import {
  computeEffectiveSpread,
  createFpsAimState,
  stepFpsAim,
} from '../packages/modules/depth-combat/engine/fps-ballistics.ts';
import {
  FPS_JUICE_PRESETS,
  resolveRe4WeaponSpec,
} from '../packages/modules/depth-combat/engine/fps-weapons.ts';

test('a side step clears a wide swing only after the whole body crosses the edge', () => {
  const player = new TacticalPlayer();
  const single = player.lockAttack(.58, 'mid');
  const all = player.lockAttack(2.6, 'mid');
  assert.ok(player.shift(1));
  player.step(0.1);
  assert.ok(player.moving);
  assert.equal(player.avoid(single), 'hit');
  assert.equal(player.avoid(all), 'hit');
  player.step(0.15);
  assert.equal(player.position, .85);
  assert.equal(player.avoid(single), 'dodge');
  assert.equal(player.avoid(all), 'hit');
  assert.equal(player.shift(1), false);
  const safe = { ...single, center: -1 };
  assert.equal(player.avoid(safe), 'safe');
});

test('crouch has physical height and an effective window, with low attack vulnerability', () => {
  const player = new TacticalPlayer();
  const high = player.lockAttack(2.6, 'high');
  const low = player.lockAttack(2.6, 'low');
  player.toggleCrouch();
  player.step(0.07);
  assert.equal(player.avoid(high), 'hit');
  player.step(0.2);
  assert.equal(player.avoid(high), 'crouch');
  assert.equal(player.avoid(low), 'hit');
  assert.equal(player.damageMultiplier(low), 1.3);
  assert.equal(player.avoid(player.lockAttack(2.6, 'high')), 'safe');
  player.toggleCrouch();
  player.step(0.25);
  assert.equal(player.damageMultiplier(low), 1);
});

function createEncounter(attackIndex = 0) {
  const enemy = ENEMY_SPECS.infected;
  const combat = new FpsArenaEngine(createFpsRunCatalog(), {
    tacticalMovement: true,
    customWave: {
      key: 'test',
      label: 'tactical',
      desc: '',
      enemies: [{ spec: enemy, distance: enemy.range }],
    },
  });
  combat.enemies[0].restMs = 0;
  combat.enemies[0].attackIndex = attackIndex;
  combat.step(0.41);
  return combat;
}

test('actual arena attacks lock metres, report evasion and apply low-sweep damage', () => {
  const dodge = createEncounter();
  assert.deepEqual(dodge.enemies[0].tacticalAttack?.center, 0);
  assert.ok(dodge.shiftLane(1));
  const events = dodge.step(1.2);
  assert.ok(events.some((e) => e.kind === 'dodge'));
  assert.equal(dodge.hp, 100);
  assert.equal(dodge.buildBattleReport().reactionSide.dodges, 1);

  const crouch = createEncounter(2);
  assert.equal(crouch.enemies[0].tacticalAttack?.height, 'high');
  assert.ok(crouch.toggleCrouch());
  assert.ok(crouch.step(1.2).some((e) => e.kind === 'crouch_evade'));
  assert.equal(crouch.hp, 100);

  const low = createEncounter(3);
  low.toggleCrouch();
  low.step(1.2);
  assert.equal(low.hp, 100 - Math.ceil(ENEMY_SPECS.infected.damage * 1.3));
});

test('a timed parry and held guard are available with tactical movement', () => {
  const c = createEncounter();
  c.step(0.95);
  assert.ok(c.isEnemyInYellowWindow(c.enemies[0]));
  c.triggerGuard();
  c.releaseGuard();
  assert.ok(c.step(0.2).some((e) => e.kind === 'parry'));
  assert.equal(c.hp, 100);
  const early = createEncounter();
  early.triggerGuard();
  assert.ok(early.step(1.2).some((e) => e.kind === 'block'));
  assert.ok(early.hp > 100 - ENEMY_SPECS.infected.damage && early.hp < 100);
});

test('tactical ADS stays active while focus and charged attacks are suspended', () => {
  const state = createFpsAimState();
  state.adsProgress = 1;
  state.focusProgress = 1;
  state.railCharge = 0.9;
  const weapon = resolveRe4WeaponSpec('sls_pistol');
  const input = { mouseX: 640, mouseY: 360, mouseDown: false, rmbActive: false, shiftDown: false };
  const viewport = { width: 1280, height: 720, worldW: 1280, worldH: 720, baseScale: 1 };
  const focusedSpread = computeEffectiveSpread(weapon, state, FPS_JUICE_PRESETS.tactical);
  const result = stepFpsAim(state, weapon, FPS_JUICE_PRESETS.tactical, input, 0.1, viewport, {
    aimActive: true,
    suspendFocus: true,
  });
  assert.equal(state.adsProgress, 1);
  assert.equal(state.focusProgress, 0);
  assert.equal(state.railCharge, 0);
  assert.equal(result.firedRailCharge, 0);
  assert.ok(computeEffectiveSpread(weapon, state, FPS_JUICE_PRESETS.tactical) > focusedSpread);
  stepFpsAim(state, weapon, FPS_JUICE_PRESETS.tactical, input, 0.1, viewport, { aimActive: true });
  assert.equal(state.adsProgress, 1);
  assert.ok(state.focusProgress > 0);
});

test('stable tactical lanes project symmetrically and distant enemies shrink', () => {
  const left = projectTacticalEnemy(-1, 4, 1280, 720);
  const right = projectTacticalEnemy(1, 4, 1280, 720);
  const far = projectTacticalEnemy(-1, 10, 1280, 720);
  assert.equal(left.x + right.x, 1280);
  assert.ok(far.height < left.height);
  assert.ok(far.y < left.y);
  assert.ok(left.x < far.x && far.x < 640);
});

test('free movement is continuous, aim slows movement and walls stop a dash without immunity', () => {
  const p = new TacticalPlayer();
  p.direction = 1;
  p.step(.1);
  assert.equal(p.position, .19);
  p.aiming = true;
  p.step(.1);
  assert.ok(Math.abs(p.position-.284)<1e-6);
  p.step(2);
  assert.equal(p.position,1.2);
  const strike = p.lockAttack(.2,'mid');
  p.shift(1);
  p.step(.15);
  assert.equal(p.avoid(strike),'hit');
});

test('a hidden attack cancels and a crouching guard cannot block a low sweep', () => {
  const c = createEncounter();
  c.enemies[0].lanePosition = 5;
  c.step(.1);
  assert.equal(c.enemies[0].chargeMs,0);
  assert.equal(c.enemies[0].tacticalAttack, undefined);
  const low = createEncounter(3);
  low.toggleCrouch();
  low.triggerGuard();
  low.step(1.2);
  assert.equal(low.hp,100-Math.ceil(ENEMY_SPECS.infected.damage*1.3));
});

test('three enemies rotate at both edges and a released axe keeps its exact destination', () => {
  for (const edge of [-1.2, 0, 1.2]) {
    const c = new FpsArenaEngine(createFpsRunCatalog(), {
      tacticalMovement: true, customWave: {
        key: 'rotation', label: 'rotation', desc: '',
        enemies: [ENEMY_SPECS.infected,ENEMY_SPECS.infected,ENEMY_SPECS.thrower].map(spec=>({spec,distance:spec.range})),
      }
    });
    const player = c.tactical!;
    player.position = edge;
    let flight = false;
    for(let i=0;i<1200;i++){
      c.step(.02);
      const attackers=c.livingEnemies.filter(e=>e.chargeMs>0);
      assert.ok(attackers.length+c.incomingAxes.length<=1);
      for(const e of attackers)assert.ok(e.visibleMs!>=400);
      const axe=c.incomingAxes[0];
      if(axe){
        assert.equal(axe.tacticalAttack?.center,edge);
        player.position=edge>0?-.8:.8;
        flight=true;
       }else if(flight){
        player.position=edge;
        if(c.enemies.every(e=>e.attackIndex!>0))break;
      }
    }
    assert.ok(flight && c.stats.dodges>=1,JSON.stringify([edge,flight,c.stats.dodges,c.enemies.map(e=>[e.uid,e.visibleMs,e.lanePosition,e.distance,e.attackIndex,e.waiting])]));
    assert.ok(c.enemies.every(e=>e.attackIndex!>0),JSON.stringify([edge,c.enemies.map(e=>[e.visibleMs,e.distance,e.waiting,e.attackIndex,e.lanePosition])]));
  }
});

test('execution requires both horizontal reach and depth', () => {
  const c = createEncounter();
  const enemy = c.enemies[0];
  enemy.downMs = 2000;
  enemy.chargeMs = 0;
  c.tactical!.position = 1.2;
  assert.equal(c.triggerExecute(), null);
  c.tactical!.position = .5;
  enemy.distance = 4;
  assert.equal(c.triggerExecute(), null);
  enemy.distance = 3;
  assert.ok(c.triggerExecute());
  assert.equal(enemy.downMs, 0);
});

test('close-range perspective keeps growing and the attack reaches peak size on contact', () => {
  const views = [4,3,2,1.6,strikeDepth(1.6,1)].map(z=>projectTacticalEnemy(0,z,1280,720));
  for (let i=1;i<views.length;i++){
    assert.ok(views[i].height>views[i-1].height);
    assert.ok(views[i].y>views[i-1].y);
  }
  assert.ok(views[3].y>720 && views[3].height>720);
  assert.equal(strikeDepth(1.6,.6),1.6);
  assert.equal(strikeDepth(1.6,0,1),strikeDepth(1.6,1));
});

test('incoming direction follows the player, including guarded damage and airborne axes', () => {
  for (const guard of [false,true]){
    const c=createEncounter(1);
    c.tactical!.position=.6;
    c.enemies[0].lanePosition=.32;
    if(guard)c.triggerGuard();
    const ev=c.step(1.2).find(e=>e.kind===(guard?'block':'hurt'));
    assert.equal(ev?.laneSide,'left');
    assert.equal(ev?.strikeHeight,'mid');
    assert.ok(ev?.dmg && ev.dmg>0);
  }
  const c=createEncounter();
  c.tactical!.position=.8;
  c.incomingAxes.push({enemyUid:'E1',id:'axe',startDist:8,progress:.99,durationMs:950,
    damage:12,xOffset:0,defended:null,sourceLane:.25,tacticalAttack:c.tactical!.lockAttack(.22,'mid')});
  assert.equal(c.step(.03).find(e=>e.kind==='hurt')?.laneSide,'left');
});

test('knockback during windup only connects if the attacker closes the gap in time', () => {
  const late=createEncounter();
  late.step(.96);
  late.enemies[0].distance += .45;
  const events=late.step(.3);
  assert.ok(events.some(e=>e.kind==='safe' && e.label.includes('挥空')));
  assert.equal(late.hp,100);
  const early=createEncounter();
  early.enemies[0].distance += .45;
  early.step(1.2);
  assert.equal(early.hp,100-ENEMY_SPECS.infected.damage);
});
