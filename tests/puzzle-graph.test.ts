import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { analyzePuzzleGraph, renderGraphMermaid } from '../tools/puzzle-graph/analyze-graph.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gamesRoot = path.join(root, 'games');

test('puzzle-graph confirms rpd-demo has zero deadlocks and valid Mermaid output', () => {
  const report = analyzePuzzleGraph(gamesRoot, 'rpd-demo');
  assert.deepEqual(report.issues, []);
  assert.equal(report.summary.roomsReachable, 5);
  assert.equal(report.summary.roomsTotal, 5);
  assert.equal(report.summary.itemsObtainable, 8);
  assert.equal(report.summary.questsCompletable, 1);

  const mermaid = renderGraphMermaid(report);
  assert.match(mermaid, /^flowchart TD\b/);
  assert.match(mermaid, /room_rpd_d_main_hall/);
  assert.match(mermaid, /item_re2_lion_medallion/);
});

test('puzzle-graph detects deadlock cycle when key is locked behind the door it opens', () => {
  const tmpGamesRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ruinalike-deadlock-'));
  try {
    const gameDir = path.join(tmpGamesRoot, 'deadlock-case');
    fs.mkdirSync(path.join(gameDir, 'public/img'), { recursive: true });
    fs.writeFileSync(
      path.join(gameDir, 'items.yaml'),
      [
        'items:',
        '  key_a:',
        '    name: 钥匙 A',
        '    description: 测试钥匙',
        '    icon: img/k.svg',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(gameDir, 'quests.yaml'),
      [
        'quests:',
        '  main_q:',
        '    title: 测试',
        '    description: 测试',
        '    objectives:',
        '      obj_1:',
        '        description: 目标',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(gameDir, 'region.yaml'),
      [
        'startLocation: room_1',
        'map:',
        '  size: [800, 600]',
        '  image: img/map.svg',
        'flags:',
        '  unlock.door_2: false',
        'locations:',
        '  - id: room_1',
        '    name: 房间 1',
        '    sceneImage: img/r1.svg',
        '    pos: [100, 300]',
        '    hotspots:',
        '      - id: spot_door',
        '        text: 锁住的门',
        '        action: act_door',
        '        pin: [50, 50]',
        '  - id: room_2',
        '    name: 房间 2',
        '    sceneImage: img/r2.svg',
        '    pos: [500, 300]',
        '    hotspots:',
        '      - id: spot_key',
        '        text: 钥匙 A',
        '        action: act_key',
        '        pin: [50, 50]',
        'roads:',
        '  - id: r_1_2',
        '    from: room_1',
        '    to: room_2',
        '    default: locked',
        '    when:',
        '      flag: unlock.door_2',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(gameDir, 'story.ink'),
      [
        'EXTERNAL has_item(id, count)',
        'EXTERNAL set_flag(path, val)',
        'EXTERNAL add_item(id, count)',
        '=== act_door ===',
        '{ has_item("key_a", 1):',
        '    ~ set_flag("unlock.door_2", true)',
        '}',
        '-> DONE',
        '=== act_key ===',
        '~ add_item("key_a", 1)',
        '-> DONE',
      ].join('\n'),
      'utf8',
    );

    const report = analyzePuzzleGraph(tmpGamesRoot, 'deadlock-case');
    assert.ok(report.issues.some((i) => i.code === 'UNREACHABLE_ROOM_BY_LOGIC'));
    assert.ok(report.issues.some((i) => i.code === 'UNOBTAINABLE_ITEM'));
    assert.ok(report.issues.some((i) => i.code === 'DEPENDENCY_CYCLE'));
  } finally {
    fs.rmSync(tmpGamesRoot, { recursive: true, force: true });
  }
});
