import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { scaffoldGame } from '../tools/create-game/create-game.ts';
import { validateSingleGame } from '../tools/validator/core.ts';
import { runGameWalkthrough } from '../tools/walkthrough/run-walkthrough.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const modulesRoot = path.join(root, 'packages', 'modules');

test('create-game scaffolds a valid self-contained 2-room game passing strict validation', () => {
  const tmpGamesRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ruinalike-scaffold-'));
  try {
    const res = scaffoldGame({
      gameId: 'smoke-two',
      title: '双室测试',
      theme: 'noir',
      rooms: 2,
      gamesRoot: tmpGamesRoot,
      modulesRoot,
    });

    assert.equal(res.validation.errors.length, 0);
    assert.equal(res.validation.warnings.length, 0);
    assert.equal(res.validation.locationsCount, 2);
    assert.equal(res.validation.roadsCount, 1);
    assert.ok(fs.existsSync(path.join(res.gameDir, 'theme.css')));
    assert.ok(fs.existsSync(path.join(res.gameDir, 'public/img/map.svg')));
  } finally {
    fs.rmSync(tmpGamesRoot, { recursive: true, force: true });
  }
});

test('create-game scaffolds a 5-room game with optional modules and rejects duplicate without --force', async () => {
  const tmpGamesRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ruinalike-scaffold5-'));
  try {
    const res = scaffoldGame({
      gameId: 'five_test',
      theme: 'sci-fi',
      modules: ['item-combine', 'puzzle-lock'],
      rooms: 5,
      gamesRoot: tmpGamesRoot,
      modulesRoot,
    });

    assert.equal(res.validation.locationsCount, 5);
    assert.equal(res.validation.roadsCount, 4);
    const check = validateSingleGame(tmpGamesRoot, modulesRoot, 'five_test');
    assert.deepEqual(check.errors, []);
    assert.deepEqual(check.warnings, []);

    const wt = await runGameWalkthrough(tmpGamesRoot, 'five_test');
    assert.equal(wt.ok, true, wt.failure?.message ?? 'walkthrough failed');
    assert.equal(wt.state.quests.five_test_main?.completed, true);

    assert.throws(
      () =>
        scaffoldGame({
          gameId: 'five_test',
          gamesRoot: tmpGamesRoot,
          modulesRoot,
        }),
      /已存在/,
    );
  } finally {
    fs.rmSync(tmpGamesRoot, { recursive: true, force: true });
  }
});
