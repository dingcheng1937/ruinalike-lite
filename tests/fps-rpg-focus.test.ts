import test from 'node:test';
import assert from 'node:assert/strict';
import { CORRIDOR_ROOMS } from '../packages/combat-core/corridor-rooms.ts';
import { createFpsRunCatalog } from '../packages/modules/depth-combat/engine/fps-run-catalog.ts';
import { startArena } from '../packages/modules/depth-combat/engine/corridor-adapter.ts';
import { EXTRACTION_MELEE_FLAGS } from '../packages/modules/depth-combat/engine/drill-corridor.ts';
import {
  ACTION_MIXED_LOADOUT,
  ACTION_MIXED_TRIO_WAVE,
} from '../packages/modules/depth-combat/engine/demo-presets.ts';
import { AttacheCaseBoard } from '../packages/shared/case/engine/case-board.ts';
import {
  RPG_COMBAT_PACING,
  TACTICAL_FOCUS_SPEC,
  inspectPartRpgIntel,
  type ArenaEvent,
  type FpsArenaEngine,
} from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';

function buildMixedArena(seed = 17): FpsArenaEngine {
  const catalog = createFpsRunCatalog();
  const board = new AttacheCaseBoard(catalog);
  board.placed = [];
  board.tray = [];
  board.rebuildOccupancy();
  for (const [id, x, y, count = 1] of ACTION_MIXED_LOADOUT) {
    const added = board.addItemToTray(id, count);
    const inst = added[0] ?? board.tray.find((t) => t.id === id);
    if (inst) board.placeFromTray(inst.uid, x, y, 0);
  }
  board.rebuildOccupancy();
  return startArena({
    grid: catalog,
    board,
    wave: ACTION_MIXED_TRIO_WAVE,
    room: { ...CORRIDOR_ROOMS.junction, canEvacuate: false },
    seed,
    corridorSeed: seed,
    practice: true,
    meleeFeatures: EXTRACTION_MELEE_FLAGS,
    actionModel: 'unified',
    hp: 100,
    maxHp: 100,
    knife: 100,
  });
}

test('TacticalFocus: remains 1.0x inert by default and dilates world clock to 0.30x when toggled', () => {
  const baseline = buildMixedArena(17);
  const focused = buildMixedArena(17);

  assert.equal(baseline.rpgFocus.active, false);
  assert.equal(baseline.rpgFocus.worldScale, 1);

  const rBase = baseline.advanceFrame(100);
  assert.equal(rBase.steps, 10);
  assert.equal(baseline.elapsedMs, 100);

  const activated = focused.toggleTacticalFocus();
  assert.equal(activated, true);
  assert.equal(focused.rpgFocus.active, true);
  assert.equal(focused.rpgFocus.worldScale, TACTICAL_FOCUS_SPEC.worldTimeScale);

  const rSlow = focused.advanceFrame(100);
  assert.equal(rSlow.steps, 3);
  assert.equal(focused.elapsedMs, 30);
  assert.ok(focused.rpgFocus.value < TACTICAL_FOCUS_SPEC.max);

  // Draining completely auto-deactivates bullet-time and passive frames regenerate focus
  let guardSteps = 0;
  while (focused.rpgFocus.active && guardSteps < 60) {
    focused.advanceFrame(100);
    guardSteps++;
  }
  assert.equal(focused.rpgFocus.active, false);
  assert.equal(focused.rpgFocus.value, 0);

  // Cannot re-activate while below minToActivate (15)
  assert.equal(focused.toggleTacticalFocus(), false);

  // Passive regeneration restores focus over wall-clock time
  for (let i = 0; i < 20; i++) {
    focused.advanceFrame(100);
  }
  assert.ok(focused.rpgFocus.value >= TACTICAL_FOCUS_SPEC.minToActivate);
  assert.equal(focused.toggleTacticalFocus(), true);
});

test('RPG Callout Feed: aggregates multi-pellet hits, rewards focus, and prevents duplicate ingestion', () => {
  const arena = buildMixedArena(23);
  arena.rpgFocus.value = 50;

  const pelletEvents: ArenaEvent[] = [
    { kind: 'hit', part: 'head', dmg: 18, isCrit: true, label: '-18', color: '#facc15' },
    { kind: 'hit', part: 'body', dmg: 12, label: '-12', color: '#ffffff' },
    {
      kind: 'hit',
      part: 'hand',
      dmg: 14,
      label: '-14',
      color: '#ffffff',
      resourceRefund: { kind: 'ammo', amount: 1 },
    },
  ];

  const first = arena.recordRpgEvents(pelletEvents);
  assert.equal(first.length, 1);
  assert.equal(first[0].category, 'crit');
  assert.match(first[0].title, /要害暴击 ×3/);
  assert.match(first[0].detail, /星标联动/);
  assert.equal(arena.rpgFocus.value, 50 + TACTICAL_FOCUS_SPEC.gainOnCrit);

  // Re-ingesting the exact same ArenaEvent objects must be a no-op
  const duplicate = arena.recordRpgEvents(pelletEvents);
  assert.equal(duplicate.length, 0);
  assert.equal(arena.rpgFocus.value, 50 + TACTICAL_FOCUS_SPEC.gainOnCrit);

  // Parry and Execute reward focus and push distinct categories
  const parryEv: ArenaEvent = {
    kind: 'parry',
    label: '完美弹反',
    color: '#38bdf8',
  };
  const execEv: ArenaEvent = {
    kind: 'execute',
    isProneFinish: true,
    dmg: 105,
    label: '刀刺处决',
    color: '#ef4444',
  };
  arena.recordRpgEvents([parryEv, execEv]);
  assert.equal(arena.rpgFocus.callouts[0].category, 'execute');
  assert.equal(arena.rpgFocus.callouts[1].category, 'parry');
  assert.equal(arena.rpgFocus.value, 100);
});

test('inspectPartRpgIntel: provides distinct RPG tactical roles per body part and shield/freeze state', () => {
  const arena = buildMixedArena(17);
  const foe = arena.livingEnemies[0];
  const rangedFoe = arena.livingEnemies.find((e) => e.spec.ranged) ?? foe;
  const pistol = arena.activeSpecs.sls_pistol ?? arena.activeWeapon;

  const headIntel = inspectPartRpgIntel(foe, 'head', pistol);
  assert.equal(headIntel.roleTag, 'WEAKPOINT CRIT');

  const handIntel = inspectPartRpgIntel(rangedFoe, 'hand', pistol);
  assert.equal(handIntel.roleTag, 'DISARM THROW');

  const legIntel = inspectPartRpgIntel(foe, 'legs', pistol);
  assert.equal(legIntel.roleTag, 'STAGGER → [F]');

  foe.frozenTimer = 2.0;
  const frozenBody = inspectPartRpgIntel(foe, 'body', pistol);
  assert.equal(frozenBody.roleTag, 'FROZEN ×2.2+');

  foe.shieldHp = 45;
  const shielded = inspectPartRpgIntel(foe, 'head', { ...pistol, ap: false });
  assert.match(shielded.roleTag, /^SHIELD 45$/);
});

test('RPG Combat Pacing: halves enemy move/attack speed, doubles max HP, and makes finishers heavy non-lethal damage', () => {
  const legacy = buildMixedArena(17);
  const rpg = buildMixedArena(17);
  const baseHp = legacy.enemies[0].spec.maxHp;

  rpg.setRpgCombatMode(true);
  assert.equal(rpg.rpgCombatMode, true);
  assert.equal(rpg.enemies[0].spec.maxHp, Math.round(baseHp * RPG_COMBAT_PACING.enemyHpMult));
  assert.equal(rpg.enemies[0].hp, rpg.enemies[0].spec.maxHp);
  // Must never mutate shared ENEMY_SPECS on legacy instances
  assert.equal(legacy.enemies[0].spec.maxHp, baseHp);

  // Advance both arenas 1200ms: RPG enemies advance strictly slower than legacy
  const startDistLegacy = legacy.enemies[0].distance;
  const startDistRpg = rpg.enemies[0].distance;
  for (let i = 0; i < 60; i++) {
    legacy.advanceFrame(20);
    rpg.advanceFrame(20);
  }
  const movedLegacy = startDistLegacy - legacy.enemies[0].distance;
  const movedRpg = startDistRpg - rpg.enemies[0].distance;
  assert.ok(movedLegacy > 0.2, 'legacy enemy should advance');
  assert.ok(
    movedRpg < movedLegacy * 0.72,
    `RPG enemy should move ~half as fast (legacy=${movedLegacy.toFixed(2)}, rpg=${movedRpg.toFixed(2)})`,
  );

  // Non-lethal heavy finisher: deals large damage chunk (> 60) yet NEVER directly kills enemy
  const foe = rpg.enemies[0];
  foe.distance = 1.25;
  foe.visualDistance = 1.25;
  foe.lanePosition = rpg.corridor?.x ?? 0;
  foe.proneMs = 3000;
  foe.aiState = 'prone';
  const hpBeforeFinish = foe.hp;
  rpg.triggerExecute();
  assert.equal(rpg.interaction?.kind, 'finish');
  for (let i = 0; i < 50; i++) {
    rpg.advanceFrame(20);
  }
  const dealt = hpBeforeFinish - foe.hp;
  assert.ok(dealt >= 60, `RPG finisher should deal heavy damage (dealt=${dealt})`);
  assert.ok(foe.hp >= 1, `RPG finisher must NOT directly kill enemy (remaining hp=${foe.hp})`);

  // Even on a low-HP enemy, finisher leaves at least 1 HP (non-lethal)
  foe.hp = 20;
  foe.distance = 1.25;
  foe.visualDistance = 1.25;
  foe.lanePosition = rpg.corridor?.x ?? 0;
  foe.proneMs = 3000;
  foe.aiState = 'prone';
  rpg.triggerExecute();
  for (let i = 0; i < 50; i++) {
    rpg.advanceFrame(20);
  }
  assert.equal(foe.hp, 1, 'RPG finisher must leave low-HP enemy at 1 HP instead of instant-killing');
});
