import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Run, seeds } from '../games/rpd-last-roll/sprint/run.ts';
import { catalog as kit, readGame, waves } from '../tools/release/sprint-kit.ts';
import { DepthCombatCatalogSchema } from '../packages/schema/combat.ts';
import { GridCaseCatalogSchema } from '../packages/schema/grid-case.ts';
import { AttacheCaseBoard } from '../packages/shared/case/engine/case-board.ts';
import type { DepthCombatRequest } from '../packages/modules/depth-combat/hooks.ts';
import { settleTrack, trackLoad } from '../packages/modules/depth-combat/engine/track-result.ts';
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
  board = new AttacheCaseBoard(catalog),
) {
  return simulate(scene, tactic, guard, new ActionFight(encounter, board, trialLoad(catalog, 0)));
}
function simulate(
  scene: keyof typeof scenes,
  tactic: Tactic,
  guard: boolean,
  f: ActionFight,
  fallback = false,
  onStart?: (fight: ActionFight) => void,
) {
  const board = f.board;
  const initial = { ammo: { ...f.ammo } };
  for (const e of f.living) if (f.unknown(e)) f.unlock(e);
  f.toggle();
  onStart?.(f);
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
    firstExecution = 0,
    exhaustedMs = 0;
  while (!f.outcome && f.time < 60000) {
    const front = f.living[0];
    if (guard && f.living.some((e) => e.charge && f.windup(e) - e.charge <= f.perfectWindow(e)))
      f.defend();
    if ((tactic === 'precision' || fallback) && gun.ammo === 'pistol' && !f.ammo.pistol) {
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
    if (
      !gun.ammo &&
      front.distance <= gun.range &&
      !gun.delay &&
      gun.progress >= gun.cooldown &&
      f.stamina < gun.stamina &&
      !f.outcome
    )
      exhaustedMs += 50;
    low = Math.min(low, f.stamina);
    const canSwap =
      (tactic === 'switch' && gun.ammo === 'shotgun') ||
      ((tactic === 'precision' || fallback) && gun.ammo === 'pistol');
    if (
      !canSwap &&
      !exit &&
      gun.ammo &&
      !f.ammo[gun.ammo] &&
      !f.outcome &&
      !(tactic === 'legs' && f.executionTarget())
    )
      break;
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
    exhaustedMs,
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

const builds = [
  'stock',
  'speed_loader',
  'precision_core',
  'disrupt_core',
  'ward',
  'guard_grip',
  'training_bracer',
  'training_drink',
] as const;
type Build = (typeof builds)[number];

// One shared inventory. Only the fitted item changes; the rest stay in the tray.
function buildBoard(build: Build) {
  const board = new AttacheCaseBoard({
    ...kit,
    initialLoadout: {
      placed: [...kit.initialLoadout.placed, { id: 'field_notes', x: 4, y: 2, rotation: 0 }],
      tray: [...kit.initialLoadout.tray, 'speed_loader'],
    },
  });
  fit(board, build);
  return board;
}
function fit(board: AttacheCaseBoard, build: Build) {
  if (build !== 'stock') {
    const knife = build === 'guard_grip' || build === 'training_bracer';
    const item = board.tray.find((i) => i.id === build)!;
    assert.ok(board.placeFromTray(item.uid, knife ? 6 : 0, knife ? 2 : 0, knife ? 3 : 0).ok);
    if (build !== 'training_drink')
      assert.ok(
        board.beltLinks().some((l) => l.sourceUid === item.uid),
        build,
      );
  }
}

test('same inventory, different placements change different combat costs', () => {
  const rows: (ReturnType<typeof run> & { build: Build })[] = [];
  for (const scene of ['solo', 'mixed', 'elite'] as const)
    for (const tactic of ['precision', 'nearHead', 'interrupt', 'legs', 'knife'] as const)
      for (const guard of [false, true])
        for (const build of builds) {
          const row = run(scene, tactic, guard, scenes[scene], buildBoard(build));
          rows.push({ build, ...row });
        }
  if (!process.env.NODE_TEST_CONTEXT)
    console.table(
      rows.map(
        ({
          build,
          scene,
          tactic,
          guard,
          result,
          seconds,
          pistol,
          shotgun,
          hurt,
          knife,
          staminaMin,
          exhaustedMs,
          remaining,
        }) => ({
          build,
          scene,
          tactic,
          guard,
          result,
          seconds,
          pistol,
          shotgun,
          hurt,
          knife,
          staminaMin,
          exhaustedMs,
          remaining,
        }),
      ),
    );
  assert.equal(rows.length, 240);
  function compare(scene: keyof typeof scenes, tactic: Tactic, guard: boolean, build: Build) {
    const match = rows.filter((r) => r.scene === scene && r.tactic === tactic && r.guard === guard);
    return [
      match.find((r) => r.build === 'stock')!,
      match.find((r) => r.build === build)!,
    ] as const;
  }
  const [base, precise] = compare('elite', 'precision', true, 'precision_core');
  assert.equal(precise.result, 'victory');
  assert.ok(precise.pistol < base.pistol && precise.seconds < base.seconds);
  const [stock, fitted] = compare('mixed', 'interrupt', true, 'disrupt_core');
  assert.equal(fitted.interrupts, stock.interrupts);
  assert.ok(fitted.remaining < stock.remaining);
  const [unshielded, shielded] = compare('mixed', 'legs', false, 'ward');
  assert.ok(shielded.hurt < unshielded.hurt);
  const [regular, durable] = compare('mixed', 'legs', true, 'guard_grip');
  assert.equal(durable.exec, regular.exec);
  assert.equal(durable.knife, regular.knife - regular.blocks);
  assert.ok(compare('mixed', 'legs', true, 'speed_loader')[1].seconds < regular.seconds);
  for (const build of ['training_bracer', 'training_drink'] as const) {
    const [bare, assisted] = compare('mixed', 'knife', true, build);
    assert.ok(assisted.exhaustedMs < bare.exhaustedMs && assisted.staminaMin > bare.staminaMin);
  }
  // No precision or interrupt bonus on a plain leg shot.
  for (const build of ['precision_core', 'disrupt_core'] as const)
    assert.deepEqual(compare('mixed', 'legs', true, build)[1], { ...regular, build });
});

test('matching stars take the strongest bonus once and rebuild from positions after storage', () => {
  const board = buildBoard('precision_core');
  const pistol = board.placed.find((i) => i.id === 'sls_pistol')!;
  const core = board.placed.find((i) => i.id === 'precision_core')!;
  const add = (id: string, x: number, y: number, r: number) => {
    const i = board.tray.find((t) => t.id === id)!;
    assert.ok(board.placeFromTray(i.uid, x, y, r).ok);
  };
  add('disrupt_core', 0, 1, 0);
  add('speed_loader', 1, 2, 3);
  const stock = board.serialize();
  const copy = structuredClone(kit);
  copy.items.weaker = {
    ...kit.items.precision_core,
    id: 'weaker',
    beltEffect: { precisionBonus: 0.15 },
  };
  const second = new AttacheCaseBoard({
    ...copy,
    initialLoadout: {
      placed: [
        { id: 'sls_pistol', x: 1, y: 0, rotation: 0 },
        { id: 'weaker', x: 0, y: 0, rotation: 0 },
        { id: 'precision_core', x: 0, y: 1, rotation: 0 },
      ],
      tray: [],
    },
  });
  const gun = second.placed.find((i) => i.id === 'sls_pistol')!;
  assert.equal(second.resolveGrip(gun)?.precisionBonus, 0.35);
  assert.ok(second.moveToTray(second.placed.find((i) => i.id === 'precision_core')!.uid).ok);
  assert.equal(second.resolveGrip(gun)?.precisionBonus, 0.15);
  const f = new ActionFight(office, board, trialLoad(catalog, 0));
  const g = f.guns.find((t) => t.uid === pistol.uid)!;
  assert.equal(g.cooldown, 1200);
  assert.equal(g.precisionBonus, 0.35);
  assert.equal(g.interruptDamage, 20);
  assert.ok(board.moveToTray(core.uid).ok);
  assert.equal(board.resolveGrip(pistol)?.precisionBonus, 0);
  const restored = AttacheCaseBoard.deserialize(stock, kit);
  assert.equal(
    restored.resolveGrip(restored.placed.find((i) => i.uid === pistol.uid)!)?.precisionBonus,
    0.35,
  );
});

test('campaign kit fits around a packed loadout without sacrificing the shield or moving weapons', () => {
  const b = new AttacheCaseBoard(catalog);
  b.addItemToTray('first_aid_spray');
  assert.ok(b.stowTray());
  b.addItemToTray('field_strip');
  const [cut] = b.addItemToTray('disrupt_core');
  const [aim] = b.addItemToTray('precision_core');
  const [handle] = b.addItemToTray('guard_grip');
  const [pistol, shotgun, blade] = b.placed;
  const before = b.snapshotLayout();
  assert.ok(!b.fitAttachment(handle.uid, pistol.uid));
  assert.deepEqual(b.snapshotLayout(), before);
  assert.ok(b.fitAttachment(cut.uid, pistol.uid));
  assert.ok(b.undo());
  assert.deepEqual(b.snapshotLayout(), before);
  assert.ok(b.fitAttachment(cut.uid, pistol.uid));
  assert.ok(b.fitAttachment(aim.uid, shotgun.uid));
  assert.ok(b.fitAttachment(handle.uid, blade.uid));
  assert.ok(b.stowTray());
  assert.deepEqual(b.placed.slice(0, 3), before.placed.slice(0, 3));
  assert.ok(b.beltLinks().some(l => l.label === '护盾'));
  assert.equal(b.resolveGrip(pistol)?.interruptDamage, 20);
  assert.equal(b.resolveGrip(shotgun)?.precisionBonus, 0.35);
  assert.equal(b.resolveGrip(blade)?.guardSaving, 1);
});

test('precision respects distance and hidden parts; hand damage requires a real interrupt', () => {
  const damage = (build: Build, part: Part, distance: number, charge = 0) => {
    const f = new ActionFight(office, buildBoard(build), trialLoad(catalog, 0));
    const e = f.foes[2];
    e.distance = distance;
    e.charge = charge;
    f.hit(f.guns[0], e, part);
    assert.equal(f.activations.interrupt, Number(part === 'hand' && charge > 0));
    assert.equal(f.activations.precision, Number(build === 'precision_core' && distance <= 5));
    return [e.spec.hp - e.hp, f.interrupts];
  };
  assert.deepEqual(damage('precision_core', 'head', 5), [40, 0]);
  assert.deepEqual(damage('precision_core', 'head', 5.01), damage('stock', 'head', 5.01));
  assert.deepEqual(damage('disrupt_core', 'hand', 6), [5, 0]);
  assert.deepEqual(damage('disrupt_core', 'hand', 6, 100), [25, 1]);
  const f = new ActionFight(store, buildBoard('precision_core'), trialLoad(catalog, 0));
  const e = f.foes[1];
  e.distance = 5;
  f.hit(f.guns[0], e, 'weak');
  assert.equal(e.hp, e.spec.hp);
  f.hit(f.guns[0], e, 'shell');
  assert.equal(e.hp, e.spec.hp - 1);
  f.unlock(e);
  f.hit(f.guns[0], e, 'weak');
  assert.equal(e.hp, e.spec.hp - 1 - 64);
});

test('guard saving follows the defensive knife, including the last point and changing blades', () => {
  const board = buildBoard('guard_grip');
  assert.ok(board.autoPlaceInBoard('combat_knife').ok);
  const f = new ActionFight(office, board, trialLoad(catalog, 0));
  const linked = f.blades.find((g) => g.guardSaving)!;
  const spare = f.blades.find((g) => !g.guardSaving)!;
  f.swapBlade(spare.uid);
  assert.equal(f.tuning.guardCost, 2);
  f.swapBlade(linked.uid);
  assert.equal(f.tuning.guardCost, 1);
  f.spend(f.knife - 1);
  f.readyWeapon();
  f.toggle();
  const e = f.foes[0];
  e.charge = f.windup(e) - 50;
  assert.ok(f.defend());
  assert.equal(f.incoming(e, 15, []), 0);
  assert.equal(f.knife, 0);
  assert.equal(f.activations.guard, 1);
  assert.equal(f.yellow(e), false);
  assert.equal(f.tuning.executeCost, 8);
});

test('all sprint practice seeds allow fitting the new cores and conserve the expected resources', () => {
  const reports = [];
  for (const seed of seeds) {
    for (const [build, tactic] of [
      ['precision_core', 'precision'],
      ['guard_grip', 'legs'],
      ['disrupt_core', 'interrupt'],
    ] as const) {
      function play(equipped: boolean) {
        const r = new Run(kit, waves, seed, true);
        const material = r.board.placed.find((i) => i.id === 'core')!;
        assert.ok(r.board.moveToTray(material.uid).ok);
        if (equipped) fit(r.board, build);
        r.start();
        const row = simulate('mixed', tactic, true, r.fight);
        if (!r.fight.outcome) return row;
        r.finish(r.fight);
        assert.equal(r.load.knife, 30 - row.knife);
        assert.equal(r.load.ammo.pistol, 16 - row.pistol);
        return row;
      }
      const base = play(false),
        linked = play(true);
      if (build === 'guard_grip') {
        assert.equal(linked.result, 'victory');
        assert.equal(linked.knife, base.knife - base.blocks);
      } else if (build === 'precision_core') {
        assert.equal(linked.result, 'victory');
        assert.ok(linked.pistol <= base.pistol);
      } else {
        assert.ok(linked.interrupts > 0);
        assert.ok(linked.remaining < base.remaining);
      }
      reports.push({
        seed,
        build,
        before: base.result,
        after: linked.result,
        baseShots: base.pistol,
        shots: linked.pistol,
        baseKnife: base.knife,
        knife: linked.knife,
        baseSeconds: base.seconds,
        seconds: linked.seconds,
        hurt: linked.hurt,
        interrupts: linked.interrupts,
      });
    }
  }
  assert.ok(
    reports.some(
      (r) => r.build === 'disrupt_core' && r.before === 'empty' && r.after === 'victory',
    ),
  );
  assert.ok(reports.some((r) => r.build === 'precision_core' && r.shots < r.baseShots));
  if (!process.env.NODE_TEST_CONTEXT) console.table(reports);
});

test('consuming the stamina drink removes the passive recovery exactly once', () => {
  const f = new ActionFight(office, buildBoard('training_drink'), trialLoad(catalog, 0));
  f.toggle();
  const drink = f.supplies.find((i) => i.id === 'training_drink')!;
  assert.equal(f.regen, f.rules.regen + 4);
  f.stamina = 0;
  f.orderAction(drink.uid);
  f.advance(10);
  assert.ok(f.stamina >= 35 && f.stamina < 36);
  assert.equal(f.regen, f.rules.regen);
  f.orderAction(drink.uid);
  f.advance(10);
  assert.equal(f.consumed.filter((id) => id === drink.uid).length, 1);
  assert.ok(f.stamina < 36);
});

test('D1: a held knife gets a real contact window on all five non-evacuable practice seeds', () => {
  const rows = [];
  for (const seed of seeds) {
    const r = new Run(kit, waves, seed, true);
    r.load.ammo = { pistol: 0, shotgun: 0 };
    r.start();
    const f = r.fight;
    assert.ok(!f.canLeave);
    const ranged = f.foes.find((e) => e.spec.ranged)!;
    const row = simulate('mixed', 'knife', true, f);
    rows.push({ seed, result: row.result, time: row.seconds, hp: ranged.hp, knife: row.knife });
    assert.equal(row.result, 'victory');
    assert.equal(ranged.hp, 0);
    assert.equal(row.pistol + row.shotgun, 0);
  }
  if (!process.env.NODE_TEST_CONTEXT) console.table(rows);
});

test('D1: after exhausting pistol ammunition, swap to shotgun on the two incomplete interrupt runs', () => {
  for (const seed of [17, 42]) {
    const r = new Run(kit, waves, seed, true);
    r.board.moveToTray(r.board.placed.find((i) => i.id === 'core')!.uid);
    fit(r.board, 'disrupt_core');
    r.start();
    const row = simulate('mixed', 'interrupt', true, r.fight, true);
    if (!process.env.NODE_TEST_CONTEXT)
      console.log('fallback', seed, row.result, row.shotgun, row.seconds);
    assert.equal(row.pistol, 16);
    assert.ok(row.shotgun > 0);
    assert.equal(row.result, 'victory');
  }
});

type RetreatPlan = 'direct' | 'nearest' | 'second' | 'kneel' | 'flash';
function chase(plan: RetreatPlan, reverse = false, guard = false) {
  const wave = office.wave.slice();
  if (reverse) [wave[0], wave[1]] = [wave[1], wave[0]];
  const board = new AttacheCaseBoard(catalog);
  board.moveToTray(board.placed.find((i) => i.id === 'ward')!.uid);
  const f = new ActionFight({ ...office, wave }, board, trialLoad(catalog, 0));
  f.readyWeapon();
  f.toggle();
  const target = f.living[plan === 'second' ? 1 : 0];
  const gun = f.guns[0];
  const shots = plan === 'kneel' ? 2 : plan === 'nearest' || plan === 'second' ? 1 : 0;
  for (let i = 0; i < shots; i++) {
    if (i) f.advance(gun.cooldown);
    f.target(gun.uid, target.uid, 'legs');
    if (!i) f.advance(f.tuning.draw);
  }
  assert.equal(gun.shots, shots);
  const start = f.time;
  f.withdraw();
  if (plan === 'flash') f.flash(f.bindable.find((i) => f.board.getDef(i)?.use === 'flash')!.uid);
  let first = 0,
    leader = 0,
    leaps = 0;
  const launching = new Set<string>();
  while (!f.outcome && f.time < 15000) {
    if (guard && f.living.some((e) => e.charge && f.windup(e) - e.charge <= f.perfectWindow(e)))
      f.defend();
    f.advance(10);
    for (const e of f.foes) {
      if (!f.pursuit.has(e.uid)) launching.delete(e.uid);
      else if (!launching.has(e.uid)) {
        launching.add(e.uid);
        leaps++;
        if (!first) {
          first = f.time - start;
          leader = e.unit.distance ?? 0;
        }
      }
    }
  }
  assert.equal(f.outcome, 'evacuated');
  return {
    plan,
    guard,
    first,
    leader,
    leaps,
    hurt: f.damageTaken,
    knife: f.stats.knifeSpent,
    exit: f.time - start,
    total: f.time,
  };
}
test('D2: retreat pressure follows distance and leg injury, not wave ordering', () => {
  const rows = [];
  for (const guard of [false, true])
    for (const plan of ['direct', 'nearest', 'second', 'kneel', 'flash'] as const) {
      const row = chase(plan, false, guard);
      rows.push(row);
      assert.deepEqual(chase(plan, true, guard), row);
    }
  if (!process.env.NODE_TEST_CONTEXT) console.table(rows);
  assert.ok(chase('nearest').first > chase('direct').first);
  assert.ok(chase('nearest').hurt < chase('direct').hurt);
  assert.equal(chase('second').first, chase('direct').first);
  assert.ok(chase('flash').hurt < chase('direct').hurt);
});

function lowBoard(build: Build | 'combined') {
  const board = buildBoard(build === 'combined' ? 'precision_core' : build);
  if (build === 'combined') fit(board, 'guard_grip');
  return board;
}

test('D3: 30 durability threshold, with and without the defensive grip', () => {
  const rows = [];
  for (const build of [
    'stock',
    'guard_grip',
    'speed_loader',
    'precision_core',
    'combined',
  ] as const) {
    const f = new ActionFight(office, lowBoard(build), { ...trialLoad(catalog, 0), knife: 30 });
    const row = simulate('mixed', 'legs', true, f);
    rows.push({
      build,
      result: row.result,
      knifeLeft: f.knife,
      exec: row.exec,
      hurt: row.hurt,
      shots: row.pistol,
      remaining: row.remaining,
    });
    if (build === 'guard_grip' || build === 'combined') {
      assert.equal(row.result, 'victory');
      assert.equal(row.exec, 3);
      assert.equal(f.knife, 2);
    }
  }
  if (!process.env.NODE_TEST_CONTEXT) console.table(rows);
});

function chain(build: Build | 'combined', early: boolean, rounds: number) {
  let board = lowBoard(build);
  assert.ok(board.autoPlaceInBoard('flare').ok);
  let req: DepthCombatRequest = {
    encounterId: office.id,
    encounter: scenes.solo,
    playerHp: 100,
    maxHp: 100,
    knifeDurability: 30,
    ammo: { pistol: { mag: 8, reserve: rounds - 8 }, shotgun: { mag: 3, reserve: 0 } },
    availableWeapons: ['pistol', 'shotgun'],
    enemiesSnapshot: null,
    medicalItems: [],
  };
  const spent = new Set<string>();
  const outcomes: string[] = [];
  let totalShots = 0,
    totalKnife = 0;
  function start(encounter: typeof office) {
    req = { ...req, encounterId: encounter.id, encounter };
    return new ActionFight(encounter, board, trackLoad(req));
  }
  function finish(f: ActionFight) {
    if (!f.outcome) {
      f.withdraw();
      for (let i = 0; !f.outcome && i < 300; i++) f.advance(50);
    }
    const result = settleTrack(f, req);
    assert.deepEqual(settleTrack(f, req), result);
    outcomes.push(result.outcome);
    totalShots += result.stats.shotsFired;
    totalKnife += f.stats.knifeSpent;
    for (const uid of f.consumed) {
      assert.ok(!spent.has(uid));
      spent.add(uid);
    }
    board = AttacheCaseBoard.deserialize(JSON.parse(JSON.stringify(result.layout)), kit);
    assert.ok(!board.placed.some((i) => spent.has(i.uid)));
    req = {
      ...req,
      playerHp: result.nextHp,
      ammo: result.nextAmmo,
      knifeDurability: result.nextKnifeDurability,
      combat: JSON.parse(JSON.stringify(result.combat)),
      enemiesSnapshot: result.outcome === 'evacuated' ? result.remainingEnemies : null,
    };
    assert.equal(totalShots + f.ammo.pistol + f.ammo.shotgun, rounds + 3);
    assert.equal(totalKnife + f.knife, 30);
  }
  function flash(f: ActionFight) {
    const id = f.bindable.find((i) => board.getDef(i)?.use === 'flash')!.uid;
    f.flash(id);
    f.flash(id);
  }
  const first = start(scenes.solo);
  simulate('solo', 'precision', true, first);
  finish(first);
  assert.equal(first.outcome, 'victory');
  const mixed = start(office);
  mixed.readyWeapon();
  mixed.toggle();
  const [front, second] = mixed.living;
  const gun = mixed.guns[0];
  mixed.target(gun.uid, front.uid, 'legs');
  mixed.advance(gun.delay + gun.cooldown);
  mixed.target(gun.uid, front.uid, 'legs');
  assert.ok(mixed.execute(front));
  mixed.advance(gun.cooldown);
  mixed.target(gun.uid, second.uid, 'body');
  assert.ok(second.hp < second.spec.hp);
  mixed.withdraw();
  if (early) flash(mixed);
  finish(mixed);
  assert.equal(mixed.outcome, 'evacuated');
  const resumed = start(office);
  assert.deepEqual(
    resumed.foes.map((e) => [e.uid, e.hp]),
    mixed.foes.filter((e) => e.hp).map((e) => [e.uid, e.hp]),
  );
  assert.ok(!resumed.slots.some((id) => spent.has(id)));
  simulate('mixed', 'legs', true, resumed, true, early ? undefined : flash);
  finish(resumed);
  assert.equal(resumed.outcome, 'victory');
  {
    const elite = start(store);
    simulate('elite', 'precision', true, elite);
    finish(elite);
    assert.equal(spent.size, 2);
    assert.ok(req.combat?.known.includes('brute'));
    if (elite.outcome === 'evacuated') {
      const retry = start(store);
      assert.ok(retry.living.every((e) => !retry.unknown(e)));
      assert.equal(retry.consumed.length, 0);
    }
  }
  return {
    build,
    early,
    rounds,
    path: outcomes.join('/'),
    hp: req.playerHp,
    knife: req.knifeDurability,
    shots: totalShots,
    spent: spent.size,
  };
}
test('D3: continuous encounters, early vs saved flash and persisted enemy identity', () => {
  const rows: ReturnType<typeof chain>[] = [];
  for (const rounds of [16, 24])
    for (const build of ['stock', 'precision_core', 'guard_grip', 'combined'] as const)
      for (const early of [false, true]) rows.push(chain(build, early, rounds));
  for (const row of rows) {
    assert.equal(row.spent, 2);
    assert.equal(
      row.path,
      'victory/evacuated/victory/' + (row.rounds === 16 ? 'evacuated' : 'victory'),
    );
  }
  for (const early of [false, true]) {
    const full = rows.filter((r) => r.early === early && r.rounds === 24);
    const stock = full.find((r) => r.build === 'stock')!;
    const combo = full.find((r) => r.build === 'combined')!;
    assert.ok(combo.shots < stock.shots && combo.knife > stock.knife);
  }
  if (!process.env.NODE_TEST_CONTEXT) console.table(rows);
});

test('D3: broken blade and no ammunition still permit withdrawal without flash', () => {
  const f = new ActionFight(office, buildBoard('stock'), {
    ...trialLoad(catalog, 0),
    knife: 0,
    ammo: { pistol: 0, shotgun: 0 },
  });
  f.toggle();
  f.withdraw();
  while (!f.outcome && f.time < 15000) {
    if (f.living.some((e) => e.charge && f.windup(e) - e.charge < 150)) f.defend();
    f.advance(50);
  }
  assert.equal(f.outcome, 'evacuated');
  assert.equal(f.stats.parries, 0);
  assert.ok(f.hp > 0 && f.hp < 100);
});
