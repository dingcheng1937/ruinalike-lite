import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readGame } from '../tools/release/sprint-kit.ts';
import { DepthCombatCatalogSchema } from '../packages/schema/combat.ts';
import { GridCaseCatalogSchema } from '../packages/schema/grid-case.ts';
import { AttacheCaseBoard } from '../packages/shared/case/engine/case-board.ts';
import { ActionFight } from '../packages/modules/depth-combat/engine/action.ts';
import { trialLoad } from '../packages/modules/depth-combat/engine/belt.ts';
import type { Part } from '../packages/modules/depth-combat/engine/track.ts';

const catalog = GridCaseCatalogSchema.parse(readGame('grid-case'));
const { enc_office_guard: office, enc_store_guard: store } = DepthCombatCatalogSchema.parse(
  readGame('combat'),
).encounters;
const scenes = { solo: { ...office, wave: office.wave.slice(0, 1) }, mixed: office, elite: store };
const tactics = [
  'body',
  'head',
  'nearHead',
  'legs',
  'weak',
  'interrupt',
  'spread',
  'closeSpread',
  'switch',
  'precision',
  'knife',
  'exit',
  'slowExit',
  'kneeExit',
  'flashExit',
] as const;
type Tactic = (typeof tactics)[number];

// Same board, resources and decision interval for all runs. No direct damage or timer writes.
function run(
  scene: keyof typeof scenes,
  tactic: Tactic,
  guard: boolean,
  encounter = scenes[scene],
) {
  const board = new AttacheCaseBoard(catalog);
  const initial = trialLoad(catalog, 0);
  const f = new ActionFight(encounter, board, initial);
  for (const e of f.living) if (f.unknown(e)) f.unlock(e);
  f.toggle();
  const exit = ['exit', 'slowExit', 'kneeExit', 'flashExit'].includes(tactic);
  let gun = f.guns.find((g) =>
    tactic === 'knife'
      ? !g.ammo
      : g.ammo ===
        (tactic === 'spread' || tactic === 'switch' || tactic === 'closeSpread'
          ? 'shotgun'
          : 'pistol'),
  )!;
  assert.ok(f.switchTo(gun.uid));
  let low = f.stamina,
    firstDown = 0,
    firstExecution = 0;
  while (!f.outcome && f.time < 60000) {
    const front = f.living[0];
    if (guard && f.living.some((e) => e.charge && f.windup(e) - e.charge <= f.perfectWindow(e)))
      f.defend();
    if (tactic === 'precision' && gun.ammo === 'pistol' && !f.ammo.pistol) {
      gun = f.guns.find((g) => g.ammo === 'shotgun')!;
      assert.ok(f.switchTo(gun.uid));
    }
    if (
      tactic === 'switch' &&
      gun.ammo === 'shotgun' &&
      (!f.ammo.shotgun || front.distance > gun.range)
    ) {
      gun = f.guns.find((g) => g.ammo === 'pistol')!;
      assert.ok(f.switchTo(gun.uid));
    }
    if (
      exit &&
      !f.fleeing &&
      (tactic === 'kneeExit' ? firstDown : tactic !== 'slowExit' || gun.shots)
    ) {
      f.withdraw();
      if (tactic === 'flashExit')
        f.flash(f.bindable.find((i) => board.getDef(i)?.use === 'flash')!.uid);
    }
    const down = f.executionTarget();
    if (down && tactic === 'legs') {
      if (!firstExecution) firstExecution = gun.shots;
      f.execute(down);
    } else if (!f.fleeing && f.available(gun)) {
      const threat =
        tactic === 'interrupt' &&
        f.living.find(
          (e) => e.charge && e.distance <= gun.range && f.known(e).some((a) => a.part === 'hand'),
        );
      const target = threat || front;
      const part: Part = threat
        ? 'hand'
        : tactic === 'legs' || tactic === 'slowExit' || tactic === 'kneeExit'
          ? 'legs'
          : tactic === 'precision'
            ? f.known(target).some((a) => a.part === 'weak')
              ? 'weak'
              : target.distance <= f.rules.parts.headRange
                ? 'head'
                : 'body'
            : tactic === 'head' || tactic === 'nearHead'
              ? 'head'
              : tactic === 'weak' && f.known(target).some((a) => a.part === 'weak')
                ? 'weak'
                : 'body';
      if (
        (tactic !== 'closeSpread' || target.distance <= 2) &&
        target.distance <= gun.range &&
        (tactic !== 'nearHead' || target.distance <= f.rules.parts.headRange)
      ) {
        f.target(gun.uid, target.uid, part);
        if (target.down && !firstDown) firstDown = gun.shots;
      }
    }
    low = Math.min(low, f.stamina);
    const canSwap =
      (tactic === 'switch' && gun.ammo === 'shotgun') ||
      (tactic === 'precision' && gun.ammo === 'pistol');
    if (
      !canSwap &&
      !exit &&
      gun.ammo &&
      !f.ammo[gun.ammo] &&
      !f.outcome &&
      !(tactic === 'legs' && f.executionTarget())
    )
      break;
    if (tactic === 'precision' && gun.ammo === 'pistol' && !f.ammo.pistol) {
      gun = f.guns.find((g) => g.ammo === 'shotgun')!;
      assert.ok(f.switchTo(gun.uid));
    }

    if (!gun.ammo && !f.durability[gun.uid]) break;

    f.advance(50);
  }
  return {
    scene,
    tactic,
    guard,
    result: f.outcome ?? (f.time >= 60000 ? 'timeout' : 'empty'),
    seconds: f.time / 1000,
    shots: f.guns.reduce((n, g) => n + g.shots, 0),
    pistol: initial.ammo.pistol - f.ammo.pistol,
    shotgun: initial.ammo.shotgun - f.ammo.shotgun,
    hurt: f.damageTaken,
    knife: f.stats.knifeSpent,
    staminaMin: Math.round(low),
    staminaEnd: Math.round(f.stamina),
    exec: f.stats.executions,
    interrupts: f.interrupts,
    blocks: f.stats.blocks,
    firstDown,
    firstExecution,
    remaining: f.living.reduce((n, e) => n + e.hp, 0),
    items: f.consumed.length,
  };
}

test('fixed strategy matrix records resource tradeoffs and retreat outcomes', () => {
  const rows = [];
  for (const scene of ['solo', 'mixed', 'elite'] as const)
    for (const guard of [false, true])
      for (const tactic of tactics) {
        const row = run(scene, tactic, guard);
        rows.push(row);
        assert.deepEqual(run(scene, tactic, guard), row);
        assert.ok(row.staminaMin >= 0 && row.knife <= 100 && row.hurt <= 100);
        if (tactic === 'exit' || tactic === 'flashExit') assert.equal(row.shots, 0);
        if (tactic === 'slowExit') assert.equal(row.shots, 1);
        if (tactic === 'kneeExit') assert.equal(row.shots, row.firstDown);
      }
  if (!process.env.NODE_TEST_CONTEXT) console.table(rows);
  const solo = run('solo', 'legs', false);
  assert.equal(solo.result, 'victory');
  assert.equal(solo.firstDown, 2);
  assert.equal(solo.firstExecution, 2);
  assert.equal(solo.exec, 1);
  assert.ok(solo.shots < run('solo', 'body', false).shots);
  const previous = structuredClone(office);
  previous.track!.enemies.thrower.interruptRest = 3000;
  const old = run('mixed', 'interrupt', true, previous);
  const tuned = run('mixed', 'interrupt', true);
  assert.ok(tuned.interrupts > 0 && tuned.interrupts < old.interrupts);
  assert.ok(tuned.remaining < old.remaining && tuned.hurt <= old.hurt);
  assert.ok(run('mixed', 'flashExit', false).hurt < run('mixed', 'exit', false).hurt);
  if (!process.env.NODE_TEST_CONTEXT) console.table({ old, tuned });
  assert.ok(run('elite', 'weak', false).remaining < run('elite', 'body', false).remaining);
});
