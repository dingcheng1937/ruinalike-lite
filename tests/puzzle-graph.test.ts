import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { analyzePuzzleGraph, renderGraphMermaid } from '../tools/puzzle-graph/analyze-graph.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gamesRoot = path.join(root, 'tests', 'fixtures');

test('puzzle-graph confirms rpd-demo has zero deadlocks and valid Mermaid output', () => {
  const report = analyzePuzzleGraph(gamesRoot, 'rpd-demo');
  assert.deepEqual(report.issues, []);
  assert.equal(report.summary.roomsReachable, 7);
  assert.equal(report.summary.roomsTotal, 7);
  assert.equal(report.summary.itemsObtainable, 7);
  assert.equal(report.summary.questsCompletable, 1);

  const mermaid = renderGraphMermaid(report);
  assert.match(mermaid, /^flowchart TD\b/);
  assert.match(mermaid, /room_rpd_d_main_hall/);
  assert.match(mermaid, /item_re2_hip_pouch/);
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

test('puzzle-graph tracks items and flags produced by location.onEnter and ambient hotspots', () => {
  const tmpGamesRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ruinalike-onenter-'));
  try {
    const gameDir = path.join(tmpGamesRoot, 'onenter-case');
    fs.mkdirSync(path.join(gameDir, 'public/img'), { recursive: true });
    fs.writeFileSync(
      path.join(gameDir, 'items.yaml'),
      [
        'items:',
        '  key_enter:',
        '    name: 进房钥匙',
        '    description: 由 onEnter 触发获得',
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
        '  unlock.room_3: false',
        'locations:',
        '  - id: room_1',
        '    name: 房间 1',
        '    sceneImage: img/r1.svg',
        '    pos: [100, 300]',
        '    hotspots:',
        '      - id: spot_amb',
        '        text: 墙面线索',
        '        kind: ambient',
        '        action: act_amb',
        '        pin: [40, 50]',
        '  - id: room_2',
        '    name: 房间 2',
        '    sceneImage: img/r2.svg',
        '    pos: [300, 300]',
        '    onEnter: enter_r2',
        '    hotspots: []',
        '  - id: room_3',
        '    name: 房间 3',
        '    sceneImage: img/r3.svg',
        '    pos: [500, 300]',
        '    hotspots:',
        '      - id: spot_fin',
        '        text: 终点',
        '        action: act_fin',
        '        pin: [50, 50]',
        'roads:',
        '  - id: r_1_2',
        '    from: room_1',
        '    to: room_2',
        '    default: open',
        '  - id: r_2_3',
        '    from: room_2',
        '    to: room_3',
        '    default: locked',
        '    when:',
        '      flag: unlock.room_3',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(gameDir, 'story.ink'),
      [
        'EXTERNAL set_flag(path, val)',
        'EXTERNAL add_item(id, count)',
        'EXTERNAL complete_quest(id)',
        '=== act_amb ===',
        '~ add_item("key_enter", 1)',
        '-> DONE',
        '=== enter_r2 ===',
        '~ set_flag("unlock.room_3", true)',
        '-> DONE',
        '=== act_fin ===',
        '~ complete_quest("main_q")',
        '-> DONE',
      ].join('\n'),
      'utf8',
    );

    const report = analyzePuzzleGraph(tmpGamesRoot, 'onenter-case');
    assert.deepEqual(report.issues, []);
    assert.equal(report.summary.roomsReachable, 3);
    assert.equal(report.summary.itemsObtainable, 1);
    assert.equal(report.summary.questsCompletable, 1);
  } finally {
    fs.rmSync(tmpGamesRoot, { recursive: true, force: true });
  }
});

test('puzzle-graph collects items from multiple # puzzle branches inside a single Ink knot', () => {
  const tmpGamesRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ruinalike-multipuzzle-'));
  try {
    const gameDir = path.join(tmpGamesRoot, 'multipuzzle-case');
    fs.mkdirSync(path.join(gameDir, 'public/img'), { recursive: true });
    fs.writeFileSync(
      path.join(gameDir, 'items.yaml'),
      [
        'items:',
        '  item_a:',
        '    name: 物品 A',
        '    description: 第一分支产物',
        '    icon: img/a.svg',
        '  item_b:',
        '    name: 物品 B',
        '    description: 第二分支产物',
        '    icon: img/b.svg',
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
        'puzzles:',
        '  pad_a:',
        '    mode: keypad',
        '    answer: "106"',
        '    title: A 柜',
        '    okKnot: act_a_ok',
        '    failKnot: act_fail',
        '  pad_b:',
        '    mode: keypad',
        '    answer: "109"',
        '    title: B 柜',
        '    okKnot: act_b_ok',
        '    failKnot: act_fail',
        'locations:',
        '  - id: room_1',
        '    name: 保管室',
        '    sceneImage: img/r1.svg',
        '    pos: [200, 200]',
        '    hotspots:',
        '      - id: spot_terminal',
        '        text: 终端',
        '        action: act_terminal',
        '        pin: [50, 50]',
        'roads: []',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(gameDir, 'story.ink'),
      [
        'EXTERNAL add_item(id, count)',
        'EXTERNAL complete_quest(id)',
        '=== act_terminal ===',
        '* [开启 106]',
        '    # puzzle: preset:pad_a',
        '    [PUZZLE]',
        '    -> DONE',
        '* [开启 109]',
        '    # puzzle: preset:pad_b',
        '    [PUZZLE]',
        '    -> DONE',
        '=== act_a_ok ===',
        '~ add_item("item_a", 1)',
        '-> DONE',
        '=== act_b_ok ===',
        '~ add_item("item_b", 1)',
        '~ complete_quest("main_q")',
        '-> DONE',
        '=== act_fail ===',
        '-> DONE',
      ].join('\n'),
      'utf8',
    );

    const report = analyzePuzzleGraph(tmpGamesRoot, 'multipuzzle-case');
    assert.deepEqual(report.issues, []);
    assert.equal(report.summary.itemsObtainable, 2);
    assert.equal(report.summary.questsCompletable, 1);
  } finally {
    fs.rmSync(tmpGamesRoot, { recursive: true, force: true });
  }
});
