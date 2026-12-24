import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { corridorFixture } from './corridor-fixture.ts';
import { validateSingleGame } from '../tools/validator/core.ts';
import { analyzePuzzleGraph } from '../tools/puzzle-graph/analyze-graph.ts';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruina-fps-validator-'));
after(() => {
  if (path.dirname(root) === os.tmpdir() && path.basename(root).startsWith('ruina-fps-validator-'))
    fs.rmSync(root, { recursive: true, force: true });
});
const dir = corridorFixture(root);
const validate = () => validateSingleGame(root, path.resolve('packages/modules'), 'fps-test');
function change(file: string, from: string, to: string, verify: (lines: string[]) => void) {
  const f = path.join(dir, file);
  const original = fs.readFileSync(f, 'utf8');
  assert.ok(original.includes(from));
  const value = original.replace(from, to);
  try {
    fs.writeFileSync(f, value);
    verify(value.split('\n'));
  } finally {
    fs.writeFileSync(f, original);
  }
}
test('走廊遭遇图有胜利阻挡、可撤回路，封闭房禁止撤退', () => {
  const result = validate();
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
  const graph = analyzePuzzleGraph(root, 'fps-test');
  assert.deepEqual(graph.issues, []);
  assert.ok(graph.nodes.some((n) => n.id === 'battle:mixed' && n.reachable));
  assert.ok(
    graph.edges.some(
      (e) => e.from === 'battle:mixed' && e.to === 'spot:fight' && e.kind === 'evacuates',
    ),
  );
  assert.ok(graph.edges.some((e) => e.from === 'battle:mixed' && e.to === 'flag:result'));
  change('story.ink', 'fpsCombat: mixed', 'fpsCombat: gauntlet', () => {
    const g = analyzePuzzleGraph(root, 'fps-test');
    assert.ok(!g.edges.some((e) => e.from === 'battle:gauntlet' && e.kind === 'evacuates'));
  });
});
test('Ink 遭遇、出口、网格、线索和原型引用错误定位到源行', () => {
  for (const [file, from, to, code] of [
    ['story.ink', 'fpsCombat: mixed', 'fpsCombat: missing', 'FPS_UNKNOWN_ENCOUNTER'],
    ['corridor-fps.yaml', 'victoryKnot: won', 'victoryKnot: missing', 'UNKNOWN_KNOT'],
    ['corridor-fps.yaml', 'item: green_herb', 'item: missing', 'FPS_GRID_ITEM'],
    ['corridor-fps.yaml', 'requireFile: report', 'requireFile: missing', 'FPS_UNKNOWN_CLUE'],
    ['corridor-fps.yaml', 'enemy: infected', 'enemy: missing', 'SCHEMA_INVALID'],
  ])
    change(file, from, to, (lines) => {
      const diag = validate().diagnostics.find((d) => d.code === code);
      assert.equal(diag?.file, file, code);
      assert.equal(diag?.line, 1 + lines.findIndex((line) => line.includes(to)), to);
    });
});
test('声明了但无法取得的报告、必须先胜利才能获得的线索都报错', () => {
  change('story.ink', '~ unlock_file("report")', '没有报告。', () => {
    assert.ok(validate().diagnostics.some((d) => d.code === 'FPS_UNREACHABLE_CLUE' && d.line));
  });
  change('story.ink', 'fpsCombat: mixed', 'fpsCombat: elite', () => {
    change('story.ink', '~ set_flag("studied", true)', '查阅完毕。', () => {
      change('story.ink', '=== won ===', '=== won ===\n~ set_flag("studied", true)', () => {
        assert.ok(
          validate().diagnostics.some(
            (d) => d.code === 'FPS_UNREACHABLE_CLUE' && d.message.includes('studied'),
          ),
        );
      });
    });
  });
});
