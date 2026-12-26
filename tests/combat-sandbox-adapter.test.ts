import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DRILL_MODES,
  SANDBOX_SCENARIOS,
  YARD_DRILL_INDEX,
  buildDrillArena,
  buildSandboxArena,
  cloneScenario,
  encodeScenarioJson,
  parseScenarioJson,
} from '../packages/modules/depth-combat/engine/combat-sandbox-adapter.ts';
import {
  ENEMY_SPECS,
  ROGUELITE_ENEMY_SPECS,
} from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';

test('all built-in sandbox scenarios build cleanly through startArena and step without error', () => {
  assert.ok(SANDBOX_SCENARIOS.length >= 6);
  for (const scenario of SANDBOX_SCENARIOS) {
    const built = buildSandboxArena(scenario);
    assert.equal(built.unplacedIds.length, 0, `Unplaced items in ${scenario.id}: ${built.unplacedIds}`);
    assert.ok(built.arena.slots.length > 0, `${scenario.id} should have active weapon slots`);
    assert.ok(built.arena.livingEnemies.length > 0, `${scenario.id} should spawn living enemies`);
    for (let i = 0; i < 10; i++) built.arena.step(0.05);
    assert.ok(built.arena.elapsedMs > 0);
  }
});

test('unarmed practice uses real punches, recovery and no phantom blade', () => {
  const scenario = cloneScenario(SANDBOX_SCENARIOS.find((s) => s.id === 'unarmed')!);
  scenario.loadout.knife = 60; // leftover slider value after deselecting the last weapon
  const { arena, board } = buildSandboxArena(parseScenarioJson(encodeScenarioJson(scenario)));
  assert.equal(board.placed.length, 0);
  assert.equal(arena.activeWeapon.id, 'unarmed');
  assert.equal(arena.unarmed, true);
  assert.equal(arena.canFinish, true);
  assert.equal(arena.proneFinish.kind, 'stomp');
  assert.equal(arena.triggerExecute(), null);
  assert.equal(arena.interaction, undefined, 'standing targets cannot be stomped');
  assert.equal(arena.triggerQuickKnife()[0].kind, 'safe');
  assert.equal(arena.stamina, 88);
  assert.deepEqual(arena.triggerQuickKnife(), []);
  for (let i = 0; i < 11; i++) arena.step(.05);
  const foe = arena.livingEnemies[0];
  foe.distance = 1.7;
  foe.lanePosition = arena.tactical!.position;
  const hp = foe.hp;
  const hit = arena.triggerQuickKnife()[0];
  assert.equal(hit.kind, 'hit');
  assert.equal(hp - foe.hp, hit.dmg);
  assert.equal(arena.knife, 0);
  assert.equal(foe.downMs, 0);
});

test('each melee finisher lands once at contact and keeps its tool through recovery', () => {
  for (const [id, kind, cost] of [
    ['unarmed', 'stomp', 0], ['combat_knife', 'knife', 18], ['simple_knife', 'knife', 4],
    ['hand_axe', 'axe', 6], ['steel_pipe', 'pipe', 4],
  ] as const) {
    const scenario = cloneScenario(SANDBOX_SCENARIOS.find(s => s.id === 'unarmed')!);
    if (id !== 'unarmed') scenario.loadout.weapons = [{ id, durability: cost }];
    scenario.loadout.knife = cost;
    const { arena } = buildSandboxArena(scenario);
    const foe = arena.livingEnemies[0];
    foe.proneMs = 2400;
    const initialHp = foe.hp;
    assert.equal(arena.triggerExecute(), null);
    assert.equal(arena.interaction, undefined, 'a distant prone target stays out of reach');
    foe.distance = 1.6;
    assert.equal(arena.getProneFinishTarget(), foe);
    assert.equal(arena.canFinish, true, id);
    arena.triggerExecute();
    const action = arena.interaction;
    assert.equal(action?.kind, 'finish');
    assert.equal(action.finish?.kind, kind);
    arena.step(.409);
    assert.equal(foe.hp, initialHp);
    assert.equal(arena.knife, cost);
    assert.equal(arena.triggerExecute(), null);
    const events = arena.step(.002);
    assert.equal(events.length, 1);
    assert.ok(events[0].isProneFinish);
    assert.ok(events[0].label.includes(action.finish.label));
    assert.equal(initialHp - foe.hp, 96, '120 base damage with the corridor multiplier');
    assert.equal(arena.knife, 0);
    assert.equal(arena.interaction?.finish?.kind, kind);
    arena.step(.45);
    assert.equal(arena.interaction, undefined);
    assert.equal(arena.stats.executions, 1);
    assert.equal(arena.getProneFinishTarget(), null);
    assert.equal(arena.proneFinish.kind, 'stomp');
  }
});

test('finishing uses the selected field tool, and a broken tool falls back to a stomp', () => {
  const scenario = cloneScenario(SANDBOX_SCENARIOS.find(s => s.id === 'p2r_opening')!);
  scenario.loadout.weapons.push({ id: 'steel_pipe', durability: 1 });
  const { arena } = buildSandboxArena(scenario);
  const pipe = arena.slots.findIndex(s => s.weaponId === 'steel_pipe');
  const knife = arena.slots.findIndex(s => s.weaponId === 'simple_knife');
  arena.selectSlot(pipe);
  const foe = arena.livingEnemies[0];
  foe.distance = 1.6;
  foe.lanePosition = arena.tactical!.position;
  foe.hp = 300;
  foe.proneMs = 2400;
  arena.triggerExecute();
  assert.equal(arena.interaction?.finish?.kind, 'pipe');
  assert.equal(arena.selectSlot(knife), null);
  arena.step(.85);
  assert.equal(arena.knife, 0);
  foe.proneMs = 2400;
  arena.triggerExecute();
  assert.equal(arena.interaction?.finish?.kind, 'stomp');
  assert.match(arena.step(.85)[0].label, /踩踏/);
  assert.equal(arena.knife, 0);
  arena.selectSlot(knife);
  assert.equal(arena.knife, 16);
});

test('low knife durability still blocks the stab without spending resources', () => {
  const scenario = cloneScenario(SANDBOX_SCENARIOS.find(s => s.id === 'unarmed')!);
  scenario.loadout.weapons = [{ id: 'simple_knife', durability: 3 }];
  const { arena } = buildSandboxArena(scenario);
  arena.livingEnemies[0].proneMs = 2400;
  arena.livingEnemies[0].distance = 1.6;
  assert.equal(arena.canFinish, false);
  assert.match(arena.triggerExecute()!.label, /4 耐久/);
  assert.equal(arena.interaction, undefined);
  assert.equal(arena.knife, 3);
  assert.equal(arena.stats.executions, 0);
});

test('field melee switches retain each tool and its remaining durability', () => {
  const scenario = cloneScenario(SANDBOX_SCENARIOS.find(s => s.id === 'p2r_opening')!);
  scenario.loadout.weapons.push({ id: 'hand_axe', durability: 23 }, { id: 'steel_pipe', durability: 31 });
  const { arena } = buildSandboxArena(scenario);
  for (const [id, kind, durability] of [
    ['hand_axe', 'axe', 23], ['steel_pipe', 'pipe', 31], ['simple_knife', 'knife', 16], ['hand_axe', 'axe', 22],
  ] as const) {
    arena.selectSlot(arena.slots.findIndex(slot => slot.weaponId === id));
    assert.equal(arena.meleeSpec.kind, kind);
    assert.equal(arena.knife, durability);
    arena.knife--;
  }
});

test('last armour-piercing bolt leaves an empty chamber and R loads standard bolts', () => {
  for (const fieldEquipment of [true, false]) {
    const scenario = cloneScenario(SANDBOX_SCENARIOS.find(s => s.id === 'p2r_crossbow_pistol')!);
    scenario.loadout.fieldEquipment = fieldEquipment;
    scenario.loadout.ammo = { piercer: 1, bolt: 3 };
    const { arena } = buildSandboxArena(scenario);
    arena.completeReload();
    assert.equal(arena.activeWeapon.ap, true);
    assert.equal(arena.activeAmmo?.mag, 1);
    arena.fireWeapon(arena.activeWeapon, []);
    assert.equal(arena.countGridAmmo('piercer'), 0);
    assert.equal(arena.activeWeapon.caseAmmoId, 'bolt');
    assert.equal(arena.activeAmmo?.mag, 0);
    assert.equal(arena.completeReload(), 1);
    assert.equal(arena.countGridAmmo('bolt'), 3);
    arena.fireWeapon(arena.activeWeapon, []);
    assert.equal(arena.countGridAmmo('bolt'), 2);
  }
});

test('refill restores spent grid stacks exactly once and preserves the encounter', () => {
  const scenario = cloneScenario(SANDBOX_SCENARIOS.find(s => s.id === 'firearms_parts')!);
  const { arena, refill } = buildSandboxArena(scenario);
  const original = arena.countGridAmmo('pistol_round');
  const target = arena.frontEnemy;
  for (const index of [0, 1]) {
    arena.selectSlot(index);
    while (arena.activeAmmo?.mag) arena.fireWeapon(arena.activeWeapon, []);
  }
  assert.equal(arena.countGridAmmo('pistol_round'), 0);
  refill();
  refill();
  assert.equal(arena.frontEnemy, target);
  assert.equal(arena.countGridAmmo('pistol_round'), original);
  assert.equal(arena.ammoPools.sls_pistol.mag + arena.ammoPools.vector_smg.mag, original);
  assert.equal(arena.activeAmmo?.reserve, 0);
  const empty = buildSandboxArena(SANDBOX_SCENARIOS.find(s => s.id === 'unarmed')!);
  empty.refill();
  assert.equal(empty.arena.unarmed, true);
  assert.equal(empty.arena.board.placed.length, 0);
});

test('star attachments auto-align to target weapons and activate real beltLinks', () => {
  const scenario = cloneScenario(SANDBOX_SCENARIOS.find((s) => s.id === 'firearms_parts')!);
  scenario.loadout.presetId = undefined;
  scenario.loadout.weapons = [{ id: 'sls_pistol' }, { id: 'm870_shotgun' }, { id: 'combat_knife' }];
  scenario.loadout.attachments = [
    { modId: 'laser_sight', targetWeaponId: 'sls_pistol' },
    { modId: 'stagger_muzzle', targetWeaponId: 'm870_shotgun' },
    { modId: 'durable_grip', targetWeaponId: 'combat_knife' },
  ];
  const built = buildSandboxArena(scenario);
  assert.equal(built.unplacedIds.length, 0, `Unexpected unplaced: ${built.unplacedIds.join(', ')}`);
  assert.ok(built.board.beltLinks().length >= 3, 'all 3 star attachments must link in AttacheCaseBoard');
  assert.ok(built.activeModLinks.length >= 3, 'FpsArenaEngine must resolve all active mod links');
  assert.equal(built.arena.activeSpecs.sls_pistol.hasLaser, true);
});

test('sandbox ammo accounting strictly obeys single-source board conservation', () => {
  const scenario = cloneScenario(SANDBOX_SCENARIOS.find((s) => s.id === 'p2r_crossbow_pistol')!);
  scenario.loadout.weapons = [{ id: 'sls_pistol' }, { id: 'combat_knife' }];
  scenario.loadout.ammo = { pistol_round: 4 };
  scenario.loadout.fieldEquipment = false;
  const built = buildSandboxArena(scenario);
  const { arena } = built;

  assert.equal(arena.activeWeapon.id, 'sls_pistol');
  assert.equal(arena.activeAmmo?.mag, 4);
  assert.equal(arena.activeAmmo?.reserve, 0);

  arena.fireWeapon(arena.activeWeapon, [], { consumeResource: true });
  const boardRounds = arena.board.placed
    .filter((i) => i.id === 'pistol_round')
    .reduce((sum, i) => sum + (i.count ?? 1), 0);
  assert.equal(arena.activeAmmo?.mag, 3);
  assert.equal(boardRounds, 3);
});

test('enemy multiplier overrides only affect the spawned instance and never mutate global specs', () => {
  const origClassicHp = ENEMY_SPECS.infected.maxHp;
  const origRogueSpeed = ROGUELITE_ENEMY_SPECS.infected.speed;
  const origRogueWindup = ROGUELITE_ENEMY_SPECS.infected.windupMs;

  const scenario = cloneScenario(SANDBOX_SCENARIOS[0]);
  scenario.enemies = [
    {
      specId: 'infected',
      source: 'roguelite',
      distance: 6,
      hpMult: 2,
      speedMult: 1.5,
      windupMult: 0.75,
      stanceMult: 1.5,
    },
  ];
  const built = buildSandboxArena(scenario);
  const spawned = built.arena.enemies[0];
  assert.equal(spawned.spec.maxHp, Math.round(ROGUELITE_ENEMY_SPECS.infected.maxHp * 2));
  assert.equal(ENEMY_SPECS.infected.maxHp, origClassicHp);
  assert.equal(ROGUELITE_ENEMY_SPECS.infected.speed, origRogueSpeed);
  assert.equal(ROGUELITE_ENEMY_SPECS.infected.windupMs, origRogueWindup);
});

test('all 10 drill modes including 5-station MeleeYard build cleanly', () => {
  assert.equal(DRILL_MODES.length, 10);
  for (let mode = 0; mode < DRILL_MODES.length; mode++) {
    const built = buildDrillArena(mode);
    assert.equal(built.arena.corridor?.seed, 42);
    assert.ok(built.arena.slots.length > 0);
    assert.ok(built.arena.livingEnemies.length > 0);
    if (mode === YARD_DRILL_INDEX) {
      assert.ok(built.yard);
      assert.ok(built.arena.corridor?.yard);
    }
    built.arena.step(0.05);
  }
});

test('a link seed overrides the default for both regular and yard drills', () => {
  for (const mode of [0, YARD_DRILL_INDEX]) {
    const { arena } = buildDrillArena(mode, { seed: 73 });
    assert.equal(arena.corridor?.seed, 73);
  }
});

test('scenario JSON serialization round-trips cleanly', () => {
  const original = cloneScenario(SANDBOX_SCENARIOS[1]);
  original.seed = 999;
  original.restrainedTorsoPush = true;
  const encoded = encodeScenarioJson(original);
  const decoded = parseScenarioJson(encoded);
  assert.equal(decoded.id, original.id);
  assert.equal(decoded.seed, 999);
  assert.equal(decoded.roomId, original.roomId);
  assert.equal(decoded.restrainedTorsoPush, true);
  assert.equal(decoded.enemies.length, original.enemies.length);
  assert.deepEqual(decoded.loadout.ammo, original.loadout.ammo);
});
