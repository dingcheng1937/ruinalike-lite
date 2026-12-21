import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import yaml from 'yaml';
import { DepthCombatCatalogSchema } from '../packages/schema/combat.ts';
import type { HeadlessModuleContext } from '../packages/core/engine/module-hooks.ts';
import type { GameBundle } from '../packages/core/engine/types.ts';
import {
  DEPTH_COMBAT_MODULE_ID,
  depthCombatHooks,
  getCombatPersistentState,
  type DepthCombatRequest,
} from '../packages/modules/depth-combat/hooks.ts';

test('campaign uses track rules exclusively and rejects encounters without track', () => {
  const src = yaml.parse(
    fs.readFileSync(new URL('../games/rpd-last-roll/combat.yaml', import.meta.url), 'utf8'),
  );
  for (const enc of Object.values(DepthCombatCatalogSchema.parse(src).encounters)) {
    assert.ok(enc.track);
  }
  delete src.encounters.enc_power.track;
  assert.equal(DepthCombatCatalogSchema.safeParse(src).success, false);
});

test('headless combat hydrates legacy saves and writes resources once per encounter', async () => {
  const catalog = DepthCombatCatalogSchema.parse(
    yaml.parse(
      fs.readFileSync(new URL('../games/rpd-last-roll/combat.yaml', import.meta.url), 'utf8'),
    ),
  );
  const bundle = {
    manifest: { id: 'rpd-last-roll' },
    region: { flags: { 'status.hp': 100 }, locations: [], roads: [] },
    items: { items: {} },
    quests: { quests: {} },
    files: { files: {} },
    combat: catalog,
    gridCase: yaml.parse(
      fs.readFileSync(new URL('../games/rpd-last-roll/grid-case.yaml', import.meta.url), 'utf8'),
    ),
  } as unknown as GameBundle;

  const initial = getCombatPersistentState({
    getBundle: () => bundle,
    getModuleState: () => undefined,
  });
  assert.deepEqual(Object.keys(initial).sort(), ['ammo', 'encounters', 'knifeDurability', 'version']);
  assert.equal(initial.version, 1);
  assert.equal(initial.knifeDurability, 100);
  assert.deepEqual(initial.ammo, {
    pistol: { mag: 8, reserve: 2 },
    shotgun: { mag: 1, reserve: 0 },
  });
  assert.deepEqual(initial.encounters, {});

  const legacy = getCombatPersistentState({
    getBundle: () => bundle,
    getModuleState: () => ({
      version: 1,
      knifeDurability: 73,
      ammo: { pistol: { mag: 5, reserve: 2 } },
    }),
  });
  assert.equal(legacy.knifeDurability, 73);
  assert.deepEqual(legacy.ammo, {
    pistol: { mag: 5, reserve: 2 },
    shotgun: { mag: 1, reserve: 0 },
  });
  assert.deepEqual(legacy.encounters, {});

  const flags: Record<string, string | number | boolean | null> = { 'status.hp': 100 };
  const inventory: Record<string, number> = {};
  const logs: string[] = [];
  const requests: DepthCombatRequest[] = [];
  let moduleState: unknown;
  let jumpedTo = '';
  const responses = ['evacuated', 'victory', 'victory'].map((combatOutcome) => ({
    headless: true,
    stepOptions: { combatOutcome },
  }));
  const ctx: HeadlessModuleContext = {
    hasFlag: (path) => Boolean(flags[path]),
    getFlagNumber: (path) => Number(flags[path] ?? 0),
    setFlag: (path, val) => {
      flags[path] = val;
    },
    addFlag: (path, delta) => {
      flags[path] = Number(flags[path] ?? 0) + delta;
    },
    hasItem: (id, count = 1) => (inventory[id] ?? 0) >= count,
    addItem: (id, count = 1) => {
      inventory[id] = (inventory[id] ?? 0) + count;
    },
    removeItem: (id, count = 1) => {
      inventory[id] = Math.max(0, (inventory[id] ?? 0) - count);
    },
    openPuzzle: async () => false,
    jumpToKnot: (knotName) => {
      jumpedTo = knotName;
    },
    getBundle: () => bundle,
    getInventory: () => inventory,
    openInteraction: async <TResult,>(_channel: string, payload: unknown): Promise<TResult> => {
      requests.push(payload as DepthCombatRequest);
      return responses.shift() as TResult;
    },
    getModuleState: (id) => (id === DEPTH_COMBAT_MODULE_ID ? moduleState : undefined),
    setModuleState: (id, state) => {
      if (id === DEPTH_COMBAT_MODULE_ID) moduleState = state;
    },
    appendSystemLog: (text) => {
      logs.push(text);
    },
  };
  const reachable = () => getCombatPersistentState(ctx);

  const combatTag = depthCombatHooks.inkTags!.combat!;
  await assert.rejects(
    async () =>
      combatTag('preset:enc_power', {
        ...ctx,
        getBundle: () => ({ ...bundle, gridCase: undefined }),
      }),
    /缺少手提箱/,
  );
  assert.equal(requests.length, 0);
  await combatTag('preset:enc_power', ctx);
  assert.equal(requests[0].encounterId, 'enc_power');
  assert.ok(requests[0].encounter.track);
  assert.equal(requests[0].playerHp, 100);
  assert.equal(flags['status.hp'], 100);
  let persisted = reachable();
  assert.equal(persisted.knifeDurability, 98);
  assert.deepEqual(persisted.ammo, {
    pistol: { mag: 7, reserve: 2 },
    shotgun: { mag: 1, reserve: 0 },
  });
  assert.equal(persisted.encounters.enc_power.cleared, false);
  assert.equal(persisted.encounters.enc_power.remainingEnemies?.[0].hp, 130);
  assert.equal(jumpedTo, 'lr_power_flee');
  assert.match(logs.at(-1) ?? '', /成功撤离/);

  await combatTag('preset:enc_power', ctx);
  assert.equal(requests[1].playerHp, 100, 're-entry must carry persisted hp');
  assert.equal(requests[1].enemiesSnapshot?.[0].hp, 130, 're-entry must carry persisted enemy hp');
  assert.equal(flags['status.hp'], 100);
  persisted = reachable();
  // One guard plus an execution after leg shots break stance.
  assert.equal(persisted.knifeDurability, 88);
  assert.deepEqual(persisted.ammo, {
    pistol: { mag: 3, reserve: 2 },
    shotgun: { mag: 1, reserve: 0 },
  });
  assert.equal(persisted.encounters.enc_power.cleared, true);
  assert.equal(persisted.encounters.enc_power.remainingEnemies, null);
  assert.equal(jumpedTo, 'lr_power_win');
  assert.equal(
    depthCombatHooks.externalFunctions!.combat_is_cleared.handler(ctx, 'enc_power'),
    true,
  );
  assert.equal(
    depthCombatHooks.externalFunctions!.combat_remaining_enemies.handler(ctx, 'enc_power'),
    0,
  );

  await combatTag('preset:enc_entry_guard', ctx);
  assert.equal(requests[2].encounterId, 'enc_entry_guard');
  assert.ok(requests[2].encounter.track);
  persisted = reachable();
  assert.equal(jumpedTo, 'lr_entry_combat_win');
  assert.equal(persisted.encounters.enc_entry_guard.cleared, true);
  assert.ok(
    Number(depthCombatHooks.externalFunctions!.combat_get_ammo.handler(ctx, 'pistol')) < 7,
  );
  for (const name of ['combat_add_ammo', 'combat_repair_knife', 'combat_reset_run']) {
    assert.equal(
      depthCombatHooks.externalFunctions![name].lookaheadSafe,
      false,
      `${name} must stay non-lookahead-safe`,
    );
  }
});
