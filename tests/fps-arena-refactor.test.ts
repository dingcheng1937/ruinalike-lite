import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ARENA_WAVES,
  CORRIDOR_MUTATORS,
  ENEMY_SPECS,
  FpsArenaEngine,
  Re4ArenaEngine,
  buildArenaBattleReport,
  createEmptyArenaStats,
  resolveEnemyLaneSide,
} from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import * as arenaTypes from '../packages/modules/depth-combat/engine/fps-arena-types.ts';
import * as arenaReport from '../packages/modules/depth-combat/engine/fps-arena-report.ts';
import { createFpsRunCatalog } from '../packages/modules/depth-combat/engine/fps-run-catalog.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function listFilesRecursive(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRecursive(full));
    else out.push(full);
  }
  return out;
}

test('fps-arena-engine re-exports split type/config and report helpers cleanly', () => {
  assert.equal(ENEMY_SPECS, arenaTypes.ENEMY_SPECS);
  assert.equal(ARENA_WAVES, arenaTypes.ARENA_WAVES);
  assert.equal(CORRIDOR_MUTATORS, arenaTypes.CORRIDOR_MUTATORS);
  assert.equal(buildArenaBattleReport, arenaReport.buildArenaBattleReport);
  assert.equal(createEmptyArenaStats, arenaReport.createEmptyArenaStats);
  assert.equal(resolveEnemyLaneSide, arenaReport.resolveEnemyLaneSide);
});

test('arena report and lane helpers work deterministically as pure functions', () => {
  const stats = createEmptyArenaStats();
  stats.shotsFired = 10;
  stats.shotsHit = 7;
  stats.misses = 3;
  stats.modTriggers = 2;
  stats.modBreakdown['激光瞄具'] = 2;
  stats.propsTriggered = 1;
  stats.elementalCombos = 1;
  stats.axesShotDown = 1;
  stats.injuries.push({
    timeSec: 4.2,
    source: 'E1 感染者',
    dmg: 15,
    note: '未防御近战命中',
    laneSide: 'left',
  });

  const rep = buildArenaBattleReport({
    outcome: 'victory',
    elapsedMs: 12500,
    mutator: CORRIDOR_MUTATORS.blackout,
    slots: [
      { key: 'sls_pistol', label: '银鹰手枪', kind: 'weapon', weaponId: 'pistol' },
      { key: 'flare', label: '闪光弹', kind: 'flash' },
    ],
    activeModLinks: ['激光瞄具 → 银鹰手枪'],
    stats,
    remainingAmmo: { '9mm': 14 },
    hp: 85,
    knife: 52,
    shieldConsumed: false,
  });

  assert.equal(rep.outcome, 'victory');
  assert.equal(rep.durationSec, 12.5);
  assert.equal(rep.reactionSide.accuracyPct, 70);
  assert.deepEqual(rep.buildSide.activeWeapons, ['银鹰手枪']);
  assert.equal(rep.buildSide.modTriggers, 2);
  assert.ok(rep.tacticalNotes.length >= 3);

  const engine = new Re4ArenaEngine(createFpsRunCatalog(), 'gauntlet', 'rpd_case');
  assert.ok(engine instanceof FpsArenaEngine);
  assert.equal(resolveEnemyLaneSide(engine.livingEnemies, engine.livingEnemies[0].uid), 'left');
  assert.equal(resolveEnemyLaneSide(engine.livingEnemies, engine.livingEnemies[1].uid), 'center');
  assert.equal(resolveEnemyLaneSide(engine.livingEnemies, engine.livingEnemies[2].uid), 'right');
  assert.equal(resolveEnemyLaneSide(engine.livingEnemies, undefined), 'center');
});

test('CombatStageView stays decoupled from roguelite, FieldKit, and exploration core', () => {
  const stageSrc = fs.readFileSync(
    path.join(root, 'packages/modules/depth-combat/components/fps/CombatStageView.vue'),
    'utf8',
  );
  for (const forbidden of ['FpsRunController', 'FieldKit', 'spectrum-profile', '@core/', 'games/']) {
    assert.ok(!stageSrc.includes(forbidden), `CombatStageView.vue must not depend on ${forbidden}`);
  }
});

test('zero-audio redline allows only default-muted procedural placeholder SFX', () => {
  const sfxRel = 'packages/modules/depth-combat/components/fps/fps-placeholder-sfx.ts';
  const sfxSrc = fs.readFileSync(path.join(root, sfxRel), 'utf8');
  assert.ok(/enabled\s*=\s*false/.test(sfxSrc), 'placeholder SFX must default to muted');
  assert.ok(!/\.(mp3|wav|ogg)\b/i.test(sfxSrc) && !/<audio\b/i.test(sfxSrc), 'no static audio files allowed');

  const targets = [
    ...listFilesRecursive(path.join(root, 'apps/combat-sandbox')),
    ...listFilesRecursive(path.join(root, 'packages/modules/depth-combat/components/fps')),
    ...listFilesRecursive(path.join(root, 'packages/modules/depth-combat/engine')),
  ].filter(
    (f) =>
      /\.(ts|vue|js|mjs|html|css)$/.test(f) &&
      path.basename(f) !== 'fps-placeholder-sfx.ts',
  );

  const forbidden = [/AudioContext/, /webkitAudioContext/, /new\s+Audio\s*\(/, /<audio\b/i];
  for (const file of targets) {
    const content = fs.readFileSync(file, 'utf8');
    for (const pat of forbidden) {
      assert.ok(!pat.test(content), `Audio API violation (${pat}) in ${path.relative(root, file)}`);
    }
  }
});
