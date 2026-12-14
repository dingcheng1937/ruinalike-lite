import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateSingleGame } from '../tools/validator/core.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceRpd = path.join(root, 'games', 'rpd-demo');
const modulesRoot = path.join(root, 'packages', 'modules');

function withTempGame(fn: (tmpGamesRoot: string, gameDir: string) => void): void {
  const tmpGamesRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ruinalike-val-'));
  const gameDir = path.join(tmpGamesRoot, 'rpd-demo');
  fs.cpSync(sourceRpd, gameDir, { recursive: true });
  try {
    fn(tmpGamesRoot, gameDir);
  } finally {
    fs.rmSync(tmpGamesRoot, { recursive: true, force: true });
  }
}

function findLineNumber(content: string, needle: string): number {
  const lines = content.split(/\r?\n/);
  const idx = lines.findIndex((line) => line.includes(needle));
  assert.ok(idx >= 0, `Needle not found in fixture: ${needle}`);
  return idx + 1;
}

test('validator catches typo item ID in story.ink with exact file and line number', () => {
  withTempGame((tmpGamesRoot, gameDir) => {
    const inkPath = path.join(gameDir, 'story.ink');
    const original = fs.readFileSync(inkPath, 'utf8');
    const targetLine = findLineNumber(original, 'add_item("re2_combat_knife", 1)');
    const mutated = original.replace(
      'add_item("re2_combat_knife", 1)',
      'add_item("re2_typo_knife", 1)',
    );
    fs.writeFileSync(inkPath, mutated, 'utf8');

    const res = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    const diag = res.diagnostics.find((d) => d.code === 'INK_UNKNOWN_ITEM');
    assert.ok(diag, `Expected INK_UNKNOWN_ITEM diagnostic, got: ${res.errors.join('; ')}`);
    assert.equal(diag.file, 'story.ink');
    assert.equal(diag.line, targetLine);
    assert.ok(
      res.errors.some((e) => e.startsWith(`story.ink:${targetLine}:`) && e.includes('re2_typo_knife')),
      `Formatted error should pinpoint story.ink:${targetLine}, got: ${res.errors.join('; ')}`,
    );
  });
});

test('validator catches unknown flags, quests, objectives, speakers, returnToMap and -> END in story.ink', () => {
  withTempGame((tmpGamesRoot, gameDir) => {
    const inkPath = path.join(gameDir, 'story.ink');
    let ink = fs.readFileSync(inkPath, 'utf8');

    const flagLine = findLineNumber(ink, 'set_flag("event.rpd_d_marvin_knife", true)');
    ink = ink.replace(
      'set_flag("event.rpd_d_marvin_knife", true)',
      'set_flag("event.non_existent_flag", true)',
    );

    const questLine = findLineNumber(ink, 'complete_objective("rpd_demo_escape", "rpd_d_obj_shutter")');
    ink = ink.replace(
      'complete_objective("rpd_demo_escape", "rpd_d_obj_shutter")',
      'complete_objective("rpd_demo_escape", "obj_typo")',
    );

    const speakerLine = findLineNumber(ink, '# speaker: marvin');
    ink = ink.replace('# speaker: marvin', '# speaker: wesker_typo');

    const returnLine = findLineNumber(ink, '# returnToMap: rpd_d_reception');
    ink = ink.replace('# returnToMap: rpd_d_reception', '# returnToMap: rpd_unknown_room');

    const endLine = findLineNumber(ink, '-> DONE');
    ink = ink.replace('-> DONE', '-> END');

    fs.writeFileSync(inkPath, ink, 'utf8');

    const res = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');

    const flagDiag = res.diagnostics.find((d) => d.code === 'INK_UNKNOWN_FLAG');
    assert.equal(flagDiag?.file, 'story.ink');
    assert.equal(flagDiag?.line, flagLine);

    const objDiag = res.diagnostics.find((d) => d.code === 'INK_UNKNOWN_OBJECTIVE');
    assert.equal(objDiag?.file, 'story.ink');
    assert.equal(objDiag?.line, questLine);

    const speakerDiag = res.diagnostics.find((d) => d.code === 'INK_UNKNOWN_SPEAKER');
    assert.equal(speakerDiag?.file, 'story.ink');
    assert.equal(speakerDiag?.line, speakerLine);

    const returnDiag = res.diagnostics.find((d) => d.code === 'INK_UNKNOWN_RETURN_LOCATION');
    assert.equal(returnDiag?.file, 'story.ink');
    assert.equal(returnDiag?.line, returnLine);

    const endDiag = res.diagnostics.find((d) => d.code === 'INK_FORBIDDEN_END');
    assert.equal(endDiag?.file, 'story.ink');
    assert.equal(endDiag?.line, endLine);
  });
});

test('validator catches YAML condition typos with line numbers and missing module declarations', () => {
  withTempGame((tmpGamesRoot, gameDir) => {
    const regionPath = path.join(gameDir, 'region.yaml');
    const originalRegion = fs.readFileSync(regionPath, 'utf8');
    const badFlagLine = findLineNumber(originalRegion, 'flag: unlock.rpd_d_shutter');
    fs.writeFileSync(
      regionPath,
      originalRegion.replace('flag: unlock.rpd_d_shutter', 'flag: unlock.typo_shutter'),
      'utf8',
    );

    const manifestPath = path.join(gameDir, 'game.yaml');
    fs.writeFileSync(
      manifestPath,
      'id: rpd_demo\ntitle: Test\nmodules:\n  - item-combine\n',
      'utf8',
    );

    const res = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    const yamlFlagDiag = res.diagnostics.find((d) => d.code === 'YAML_UNKNOWN_FLAG');
    assert.ok(yamlFlagDiag, 'Expected YAML_UNKNOWN_FLAG');
    assert.equal(yamlFlagDiag.file, 'region.yaml');
    assert.equal(yamlFlagDiag.line, badFlagLine);

    const modDiag = res.diagnostics.find((d) => d.code === 'MODULE_REQUIRED');
    assert.ok(modDiag, 'Expected MODULE_REQUIRED when puzzle-lock is omitted');
    assert.equal(modDiag.file, 'story.ink');
  });
});

test('validator resolves Ink INCLUDE files and pinpoints sub-file line numbers and include cycles', () => {
  withTempGame((tmpGamesRoot, gameDir) => {
    const subDir = path.join(gameDir, 'ink');
    fs.mkdirSync(subDir, { recursive: true });
    fs.writeFileSync(
      path.join(subDir, 'extra.ink'),
      [
        '=== rpd_d_sub_test ===',
        '~ add_item("nonexistent_sub_item", 1)',
        '-> END',
      ].join('\n'),
      'utf8',
    );
    const inkPath = path.join(gameDir, 'story.ink');
    const baseInk = fs.readFileSync(inkPath, 'utf8');
    fs.writeFileSync(inkPath, `INCLUDE ink/extra.ink\n${baseInk}`, 'utf8');

    const res = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    const itemDiag = res.diagnostics.find((d) => d.code === 'INK_UNKNOWN_ITEM');
    assert.equal(itemDiag?.file, 'ink/extra.ink');
    assert.equal(itemDiag?.line, 2);

    const endDiag = res.diagnostics.find((d) => d.code === 'INK_FORBIDDEN_END');
    assert.equal(endDiag?.file, 'ink/extra.ink');
    assert.equal(endDiag?.line, 3);

    // Cycle check
    fs.writeFileSync(
      path.join(subDir, 'extra.ink'),
      'INCLUDE story.ink\n=== rpd_d_sub_test ===\n-> DONE\n',
      'utf8',
    );
    const cycleRes = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.ok(
      cycleRes.diagnostics.some((d) => d.code === 'INK_INCLUDE_CYCLE'),
      `Expected INK_INCLUDE_CYCLE, got: ${cycleRes.errors.join('; ')}`,
    );
  });
});

test('validator checks UNKNOWN_FLOOR when region uses multi-floor maps', () => {
  withTempGame((tmpGamesRoot, gameDir) => {
    const regionPath = path.join(gameDir, 'region.yaml');
    const raw = fs.readFileSync(regionPath, 'utf8');
    const replaced = raw.replace(
      /^map:\n([\s\S]*?)^speakers:/m,
      [
        'maps:',
        '  - id: rpd_1f',
        '    label: 1F',
        '    size: [1152, 864]',
        '    image: img/map_rpd_west_1f.svg',
        '  - id: rpd_2f',
        '    label: 2F',
        '    size: [1152, 864]',
        '    image: img/map_rpd_west_1f.svg',
        'speakers:',
      ].join('\n'),
    );
    fs.writeFileSync(regionPath, replaced, 'utf8');

    const res = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.ok(
      res.diagnostics.some((d) => d.code === 'UNKNOWN_FLOOR'),
      `Expected UNKNOWN_FLOOR when locations lack floor in multi-floor mode, got: ${res.errors.join('; ')}`,
    );
  });
});

test('validator validates files.yaml diagrams and catches INK_UNKNOWN_FILE in story.ink', () => {
  withTempGame((tmpGamesRoot, gameDir) => {
    fs.writeFileSync(
      path.join(gameDir, 'files.yaml'),
      [
        'files:',
        '  doc_notebook:',
        '    title: 警官笔记本',
        '    category: clue',
        '    pages:',
        '      - body: 测试内容',
        '        diagram: img/missing_diagram.svg',
      ].join('\n'),
      'utf8',
    );
    const inkPath = path.join(gameDir, 'story.ink');
    const originalInk = fs.readFileSync(inkPath, 'utf8');
    fs.writeFileSync(
      inkPath,
      [
        'EXTERNAL unlock_file(id)',
        'EXTERNAL has_file(id)',
        originalInk.replace(
          '~ set_flag("event.rpd_d_laptop_seen", true)',
          '~ set_flag("event.rpd_d_laptop_seen", true)\n~ unlock_file("doc_typo")',
        ),
      ].join('\n'),
      'utf8',
    );

    const res = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.ok(
      res.diagnostics.some((d) => d.code === 'ASSET_MISSING' && d.file === 'files.yaml'),
      `Expected ASSET_MISSING in files.yaml, got: ${res.errors.join('; ')}`,
    );
    assert.ok(
      res.diagnostics.some((d) => d.code === 'INK_UNKNOWN_FILE' && d.file === 'story.ink'),
      `Expected INK_UNKNOWN_FILE in story.ink, got: ${res.errors.join('; ')}`,
    );
  });
});

test('validator verifies puzzle presets, keypad mode, and status-resource module requirement', () => {
  withTempGame((tmpGamesRoot, gameDir) => {
    const regionPath = path.join(gameDir, 'region.yaml');
    let regionRaw = fs.readFileSync(regionPath, 'utf8');
    regionRaw = regionRaw.replace(
      'flags:',
      [
        'puzzles:',
        '  keypad_locker:',
        '    mode: keypad',
        '    answer: "106"',
        '    options: ["disabled:2,3"]',
        '    title: 保管室面板',
        '    okKnot: rpd_d_act_safe_ok',
        '    failKnot: rpd_d_act_safe_fail',
        'flags:',
      ].join('\n'),
    );
    fs.writeFileSync(regionPath, regionRaw, 'utf8');

    const inkPath = path.join(gameDir, 'story.ink');
    let ink = fs.readFileSync(inkPath, 'utf8');
    ink = [
      'EXTERNAL damage_hp(n)',
      ink.replace(
        '# puzzle: safe ;; 9/15/7 ;; 1-15 ;; 办公室转盘保险柜 ;; 左 9 · 右 15 · 左 7 ;; rpd_d_act_safe_ok ;; rpd_d_act_safe_fail',
        '# puzzle: preset:keypad_locker\n~ damage_hp(20)',
      ),
    ].join('\n');
    fs.writeFileSync(inkPath, ink, 'utf8');

    const res = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.ok(
      res.diagnostics.some((d) => d.code === 'MODULE_REQUIRED' && d.message.includes('status-resource')),
      `Expected MODULE_REQUIRED for damage_hp, got: ${res.errors.join('; ')}`,
    );

    // Bad preset reference
    fs.writeFileSync(
      inkPath,
      ink.replace('# puzzle: preset:keypad_locker', '# puzzle: preset:missing_lock'),
      'utf8',
    );
    const badPresetRes = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.ok(
      badPresetRes.diagnostics.some((d) => d.code === 'INK_PUZZLE_INVALID'),
      `Expected INK_PUZZLE_INVALID for unknown preset, got: ${badPresetRes.errors.join('; ')}`,
    );
  });
});
