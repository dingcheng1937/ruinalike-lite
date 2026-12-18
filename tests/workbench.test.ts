import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { RegionDefSchema, type RegionDef } from '../packages/schema/index.ts';
import { validateSingleGame } from '../tools/validator/core.ts';
import { updateRegionYamlString } from '../tools/workbench/server/yaml-writer.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gamesRoot = path.join(root, 'tests', 'fixtures');
const modulesRoot = path.join(root, 'packages', 'modules');
const rpdRegionPath = path.join(gamesRoot, 'rpd-demo', 'region.yaml');

test('validator core returns zero errors and sorted Ink knots for rpd-demo', () => {
  const res = validateSingleGame(gamesRoot, modulesRoot, 'rpd-demo');
  assert.deepEqual(res.errors, []);
  assert.equal(res.locationsCount, 7);
  assert.equal(res.roadsCount, 6);
  assert.ok(res.knots.includes('rpd_d_act_marvin'));
  assert.ok(res.knots.includes('rpd_d_act_goddess'));
});

test('yaml-writer preserves comments and produces RegionDefSchema-valid YAML', () => {
  const original = fs.readFileSync(rpdRegionPath, 'utf8');
  const annotated = `# Top-level custom designer note\n${original}`;
  const parsed = RegionDefSchema.parse(yaml.load(annotated));

  const edited: RegionDef = structuredClone(parsed);
  edited.locations[0].pos = [905, 472];
  edited.locations[0].hotspots[0].pin = [48.5, 67.2];
  edited.roads[0].waypoints = [
    [760, 460],
    [700, 430],
  ];

  const written = updateRegionYamlString(annotated, edited);
  assert.match(written, /^# Top-level custom designer note/m);

  const reparsed = RegionDefSchema.safeParse(yaml.load(written));
  assert.equal(reparsed.success, true);
  if (reparsed.success) {
    assert.deepEqual(reparsed.data.locations[0].pos, [905, 472]);
    assert.deepEqual(reparsed.data.locations[0].hotspots[0].pin, [48.5, 67.2]);
    assert.deepEqual(reparsed.data.roads[0].waypoints, [
      [760, 460],
      [700, 430],
    ]);
  }
});

test('validator supports regionOverride draft validation for live workbench feedback', () => {
  const original = RegionDefSchema.parse(yaml.load(fs.readFileSync(rpdRegionPath, 'utf8')));
  const draft: RegionDef = structuredClone(original);
  draft.locations[0].hotspots[0].action = 'non_existent_draft_knot';

  const res = validateSingleGame(gamesRoot, modulesRoot, 'rpd-demo', { regionOverride: draft });
  assert.ok(
    res.diagnostics.some(
      (d) =>
        d.code === 'UNKNOWN_KNOT' &&
        d.context?.locationId === draft.locations[0].id &&
        d.context?.hotspotId === draft.locations[0].hotspots[0].id,
    ),
    `Expected UNKNOWN_KNOT draft diagnostic with context, got: ${res.errors.join('; ')}`,
  );
});
