import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { generateAssetGapReport } from '../tools/validator/asset-report.ts';
import { validateSingleGame } from '../tools/validator/core.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceRpd = path.join(root, 'tests', 'fixtures', 'rpd-demo');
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
      /^map:\r?\n([\s\S]*?)^speakers:/m,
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
        /# puzzle: safe [^\r\n]+/,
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

function buildMinimalPngHeader(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

test('validator checks 16:9 aspect ratio, minimum resolution, and corrupt scene images', () => {
  withTempGame((tmpGamesRoot, gameDir) => {
    const regionPath = path.join(gameDir, 'region.yaml');
    const originalRegion = fs.readFileSync(regionPath, 'utf8');
    const sceneLine = findLineNumber(originalRegion, 'sceneImage: img/scene_main_hall.jpg');

    // 1. 4:3 PNG (800x600) -> ASSET_ASPECT_RATIO_INVALID with exact line number
    const png43 = path.join(gameDir, 'public', 'img', 'test_43.png');
    fs.writeFileSync(png43, buildMinimalPngHeader(800, 600));
    fs.writeFileSync(
      regionPath,
      originalRegion.replace('sceneImage: img/scene_main_hall.jpg', 'sceneImage: img/test_43.png'),
      'utf8',
    );
    const res43 = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    const diag43 = res43.diagnostics.find((d) => d.code === 'ASSET_ASPECT_RATIO_INVALID');
    assert.ok(diag43, `Expected ASSET_ASPECT_RATIO_INVALID for 800x600 PNG, got: ${res43.errors.join('; ')}`);
    assert.equal(diag43.file, 'region.yaml');
    assert.equal(diag43.line, sceneLine);

    // 2. 4:3 SVG (viewBox="0 0 800 600") -> ASSET_ASPECT_RATIO_INVALID
    const svg43 = path.join(gameDir, 'public', 'img', 'test_43.svg');
    fs.writeFileSync(svg43, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"></svg>', 'utf8');
    fs.writeFileSync(
      regionPath,
      originalRegion.replace('sceneImage: img/scene_main_hall.jpg', 'sceneImage: img/test_43.svg'),
      'utf8',
    );
    const resSvg = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.ok(
      resSvg.diagnostics.some((d) => d.code === 'ASSET_ASPECT_RATIO_INVALID'),
      `Expected ASSET_ASPECT_RATIO_INVALID for 4:3 SVG, got: ${resSvg.errors.join('; ')}`,
    );

    // 3. Low-res 16:9 PNG (320x180) -> ASSET_RESOLUTION_TOO_LOW warning
    const pngLow = path.join(gameDir, 'public', 'img', 'test_low.png');
    fs.writeFileSync(pngLow, buildMinimalPngHeader(320, 180));
    fs.writeFileSync(
      regionPath,
      originalRegion.replace('sceneImage: img/scene_main_hall.jpg', 'sceneImage: img/test_low.png'),
      'utf8',
    );
    const resLow = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.ok(
      resLow.diagnostics.some((d) => d.severity === 'warning' && d.code === 'ASSET_RESOLUTION_TOO_LOW'),
      `Expected ASSET_RESOLUTION_TOO_LOW warning, got: ${resLow.warnings.join('; ')}`,
    );

    // 4. Corrupt JPEG bytes -> ASSET_IMAGE_INVALID error
    const badJpg = path.join(gameDir, 'public', 'img', 'test_corrupt.jpg');
    fs.writeFileSync(badJpg, Buffer.from('not-a-jpeg'));
    fs.writeFileSync(
      regionPath,
      originalRegion.replace('sceneImage: img/scene_main_hall.jpg', 'sceneImage: img/test_corrupt.jpg'),
      'utf8',
    );
    const resBad = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.ok(
      resBad.diagnostics.some((d) => d.severity === 'error' && d.code === 'ASSET_IMAGE_INVALID'),
      `Expected ASSET_IMAGE_INVALID error, got: ${resBad.errors.join('; ')}`,
    );
  });
});

test('all shipped games pass strict validation with zero scene image errors or warnings', () => {
  const gamesRoot = path.join(root, 'games');
  for (const gameId of ['amber-lighthouse', 'rpd-last-roll', 'rpd-prologue', 'duty-room-door']) {
    const res = validateSingleGame(gamesRoot, modulesRoot, gameId);
    assert.deepEqual(res.errors, [], `${gameId} should have zero errors`);
    assert.deepEqual(res.warnings, [], `${gameId} should have zero warnings`);
  }
});

test('validator validates puzzle closeup images (16:9 or 4:3, missing, low-res)', () => {
  withTempGame((tmpGamesRoot, gameDir) => {
    const regionPath = path.join(gameDir, 'region.yaml');
    const originalRegion = fs.readFileSync(regionPath, 'utf8');

    const svg43 = path.join(gameDir, 'public', 'img', 'puzzle_43.svg');
    fs.writeFileSync(svg43, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480"></svg>', 'utf8');
    const svg169 = path.join(gameDir, 'public', 'img', 'puzzle_169.svg');
    fs.writeFileSync(svg169, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"></svg>', 'utf8');
    const svgSquare = path.join(gameDir, 'public', 'img', 'puzzle_11.svg');
    fs.writeFileSync(svgSquare, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"></svg>', 'utf8');
    const pngLow43 = path.join(gameDir, 'public', 'img', 'puzzle_low.png');
    fs.writeFileSync(pngLow43, buildMinimalPngHeader(320, 240));

    const injectPuzzle = (imagePath: string) =>
      originalRegion.replace(
        'flags:',
        [
          'puzzles:',
          '  desk_lock:',
          '    mode: code',
          '    answer: NED',
          '    title: Test Lock',
          `    image: ${imagePath}`,
          '    okKnot: rpd_d_act_safe_ok',
          '    failKnot: rpd_d_act_safe_fail',
          'flags:',
        ].join('\n'),
      );

    // 4:3 passes with zero errors/warnings on puzzle image
    fs.writeFileSync(regionPath, injectPuzzle('img/puzzle_43.svg'), 'utf8');
    const res43 = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.deepEqual(res43.errors, []);

    // 16:9 passes with zero errors
    fs.writeFileSync(regionPath, injectPuzzle('img/puzzle_169.svg'), 'utf8');
    const res169 = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.deepEqual(res169.errors, []);

    // 1:1 fails with ASSET_ASPECT_RATIO_INVALID
    fs.writeFileSync(regionPath, injectPuzzle('img/puzzle_11.svg'), 'utf8');
    const res11 = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.ok(res11.diagnostics.some((d) => d.code === 'ASSET_ASPECT_RATIO_INVALID'));

    // Missing image fails with ASSET_MISSING
    fs.writeFileSync(regionPath, injectPuzzle('img/puzzle_missing.jpg'), 'utf8');
    const resMiss = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.ok(resMiss.diagnostics.some((d) => d.code === 'ASSET_MISSING'));

    // Low-res raster warns with ASSET_RESOLUTION_TOO_LOW
    fs.writeFileSync(regionPath, injectPuzzle('img/puzzle_low.png'), 'utf8');
    const resLow = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.ok(
      resLow.diagnostics.some((d) => d.severity === 'warning' && d.code === 'ASSET_RESOLUTION_TOO_LOW'),
    );
  });
});

test('validator validates speaker mood portraits and # mood ink tags', () => {
  withTempGame((tmpGamesRoot, gameDir) => {
    const regionPath = path.join(gameDir, 'region.yaml');
    const originalRegion = fs.readFileSync(regionPath, 'utf8');
    const inkPath = path.join(gameDir, 'story.ink');
    const originalInk = fs.readFileSync(inkPath, 'utf8');

    // 1. Missing mood portrait file triggers ASSET_MISSING
    fs.writeFileSync(
      regionPath,
      originalRegion.replace(
        'portrait: img/portrait_leon.svg',
        'portrait: img/portrait_leon.svg\n    portraits:\n      alert: img/portrait_leon_missing.svg',
      ),
      'utf8',
    );
    const missingRes = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.ok(
      missingRes.diagnostics.some(
        (d) => d.code === 'ASSET_MISSING' && d.message.includes('speakers.leon.portraits.alert'),
      ),
    );

    // 2. Valid mood portrait + # mood: typo warning & empty # mood: error
    fs.writeFileSync(
      regionPath,
      originalRegion.replace(
        'portrait: img/portrait_leon.svg',
        'portrait: img/portrait_leon.svg\n    portraits:\n      alert: img/portrait_leon.svg',
      ),
      'utf8',
    );
    const badMoodLine = findLineNumber(originalInk, '# speaker: leon');
    fs.writeFileSync(
      inkPath,
      originalInk.replace('# speaker: leon', '# speaker: leon\n# mood: typo_mood'),
      'utf8',
    );
    const typoRes = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    const typoDiag = typoRes.diagnostics.find((d) => d.code === 'INK_UNKNOWN_MOOD');
    assert.ok(typoDiag, `Expected INK_UNKNOWN_MOOD, got: ${typoRes.warnings.join('; ')}`);
    assert.equal(typoDiag.file, 'story.ink');
    assert.equal(typoDiag.line, badMoodLine + 1);

    fs.writeFileSync(
      inkPath,
      originalInk.replace('# speaker: leon', '# speaker: leon\n# mood:'),
      'utf8',
    );
    const emptyRes = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.ok(emptyRes.diagnostics.some((d) => d.code === 'INK_INVALID_MOOD'));
  });
});

test('validator verifies location.onEnter references existing knot and treats it as referenced', () => {
  withTempGame((tmpGamesRoot, gameDir) => {
    const regionPath = path.join(gameDir, 'region.yaml');
    const originalRegion = fs.readFileSync(regionPath, 'utf8');
    const inkPath = path.join(gameDir, 'story.ink');
    const originalInk = fs.readFileSync(inkPath, 'utf8');

    // 1. Missing onEnter knot -> UNKNOWN_KNOT
    fs.writeFileSync(
      regionPath,
      originalRegion.replace('visitedFlag: visited.rpd_d_main_hall', 'visitedFlag: visited.rpd_d_main_hall\n    onEnter: missing_enter_knot'),
      'utf8',
    );
    const missingRes = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.ok(
      missingRes.diagnostics.some(
        (d) => d.code === 'UNKNOWN_KNOT' && d.message.includes('location.rpd_d_main_hall.onEnter'),
      ),
    );

    // 2. Valid onEnter knot -> zero errors & zero orphan-knot warnings
    fs.writeFileSync(
      regionPath,
      originalRegion.replace('visitedFlag: visited.rpd_d_main_hall', 'visitedFlag: visited.rpd_d_main_hall\n    onEnter: rpd_d_enter_hall'),
      'utf8',
    );
    fs.writeFileSync(
      inkPath,
      `${originalInk}\n\n=== rpd_d_enter_hall ===\nRain patters against the tall glass.\n-> DONE\n`,
      'utf8',
    );
    const validRes = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.deepEqual(validRes.errors, []);
    assert.deepEqual(validRes.warnings, []);
  });
});

test('validator validates # closeup tags and hotspot.closeupImage in both modes', () => {
  withTempGame((tmpGamesRoot, gameDir) => {
    const inkPath = path.join(gameDir, 'story.ink');
    const regionPath = path.join(gameDir, 'region.yaml');
    const originalInk = fs.readFileSync(inkPath, 'utf8');
    const originalRegion = fs.readFileSync(regionPath, 'utf8');

    // Create valid 16:9 SVG closeup
    fs.mkdirSync(path.join(gameDir, 'public', 'img', 'closeups'), { recursive: true });
    fs.writeFileSync(
      path.join(gameDir, 'public', 'img', 'closeups', 'valid_closeup.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540"><rect width="960" height="540" fill="#111"/></svg>',
      'utf8',
    );

    // 1. Valid closeup + clear + hotspot.closeupImage passes with zero errors/warnings
    fs.writeFileSync(
      inkPath,
      originalInk.replace(
        '# speaker: leon',
        '# closeup: img/closeups/valid_closeup.svg ;; 监控画面特写\n# speaker: leon\n# closeup: clear',
      ),
      'utf8',
    );
    fs.writeFileSync(
      regionPath,
      originalRegion.replace(
        'action: rpd_d_act_laptop',
        'action: rpd_d_act_laptop\n        closeupImage: img/closeups/valid_closeup.svg',
      ),
      'utf8',
    );
    const okRes = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.deepEqual(okRes.errors, []);
    assert.deepEqual(okRes.warnings, []);

    // 2. Missing closeup file & empty closeup tag & bad ratio hotspot closeup
    fs.writeFileSync(
      path.join(gameDir, 'public', 'img', 'closeups', 'bad_ratio.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#111"/></svg>',
      'utf8',
    );
    fs.writeFileSync(
      inkPath,
      originalInk.replace(
        '# speaker: leon',
        '# closeup: img/closeups/missing.jpg\n# closeup:\n# speaker: leon',
      ),
      'utf8',
    );
    fs.writeFileSync(
      regionPath,
      originalRegion.replace(
        'action: rpd_d_act_laptop',
        'action: rpd_d_act_laptop\n        closeupImage: img/closeups/bad_ratio.svg',
      ),
      'utf8',
    );
    const errRes = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.ok(errRes.diagnostics.some((d) => d.code === 'INK_UNKNOWN_CLOSEUP'));
    assert.ok(errRes.diagnostics.some((d) => d.code === 'INK_INVALID_CLOSEUP'));
    assert.ok(errRes.diagnostics.some((d) => d.code === 'ASSET_ASPECT_RATIO_INVALID'));
  });
});

test('validator strictAssets catches placeholders, missing puzzle images, acquireMode, and scene reuse unless allowed', () => {
  withTempGame((tmpGamesRoot, gameDir) => {
    const regionPath = path.join(gameDir, 'region.yaml');
    const itemsPath = path.join(gameDir, 'items.yaml');
    const originalRegion = fs.readFileSync(regionPath, 'utf8');
    const originalItems = fs.readFileSync(itemsPath, 'utf8');

    // Duplicate sceneImage across two rooms
    fs.writeFileSync(
      regionPath,
      originalRegion.replace('sceneImage: img/scene_east_hall.jpg', 'sceneImage: img/scene_main_hall.jpg'),
      'utf8',
    );

    const strictRes = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo', {
      strictAssets: true,
    });
    assert.ok(strictRes.diagnostics.some((d) => d.code === 'STRICT_ICON_PLACEHOLDER'));
    assert.ok(strictRes.diagnostics.some((d) => d.code === 'STRICT_PORTRAIT_PLACEHOLDER'));
    assert.ok(strictRes.diagnostics.some((d) => d.code === 'STRICT_ACQUIRE_MODE_MISSING'));
    assert.ok(strictRes.diagnostics.some((d) => d.code === 'STRICT_SCENE_IMAGE_REUSED'));

    // allowReuseImage: true suppresses STRICT_SCENE_IMAGE_REUSED for those rooms
    fs.writeFileSync(
      regionPath,
      originalRegion
        .replace(
          'sceneImage: img/scene_main_hall.jpg',
          'sceneImage: img/scene_main_hall.jpg\n    allowReuseImage: true',
        )
        .replace(
          'sceneImage: img/scene_east_hall.jpg',
          'sceneImage: img/scene_main_hall.jpg\n    allowReuseImage: true',
        ),
      'utf8',
    );
    const reusedAllowedRes = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo', {
      strictAssets: true,
    });
    assert.equal(
      reusedAllowedRes.diagnostics.some((d) => d.code === 'STRICT_SCENE_IMAGE_REUSED'),
      false,
    );

    // Missing puzzle image & SVG puzzle placeholder in strictAssets
    fs.writeFileSync(
      regionPath,
      originalRegion.replace(
        'flags:',
        [
          'puzzles:',
          '  test_missing:',
          '    mode: code',
          '    answer: NED',
          '    title: Missing Img',
          '    okKnot: rpd_d_act_safe_ok',
          '    failKnot: rpd_d_act_safe_fail',
          '  test_svg:',
          '    mode: code',
          '    answer: NED',
          '    title: SVG Img',
          '    image: img/puzzle_svg.svg',
          '    okKnot: rpd_d_act_safe_ok',
          '    failKnot: rpd_d_act_safe_fail',
          'flags:',
        ].join('\n'),
      ),
      'utf8',
    );
    fs.writeFileSync(
      path.join(gameDir, 'public', 'img', 'puzzle_svg.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><rect width="640" height="360"/></svg>',
      'utf8',
    );
    const puzzleStrictRes = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo', {
      strictAssets: true,
    });
    assert.ok(puzzleStrictRes.diagnostics.some((d) => d.code === 'STRICT_PUZZLE_IMAGE_MISSING'));
    assert.ok(puzzleStrictRes.diagnostics.some((d) => d.code === 'STRICT_PUZZLE_PLACEHOLDER'));

    // Default mode still passes items without acquireMode
    fs.writeFileSync(itemsPath, originalItems, 'utf8');
    fs.writeFileSync(regionPath, originalRegion, 'utf8');
    const compatRes = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.deepEqual(compatRes.errors, []);

    // Asset gap report contains expected sections and reflects completed strict assets
    const report = generateAssetGapReport(
      path.join(root, 'games'),
      modulesRoot,
      'rpd-prologue',
    );
    assert.match(report, /物品图标与分级/);
    assert.match(report, /机关特写图/);
    assert.match(report, /角色立绘与情绪差分/);
    assert.match(report, /严格错误（Errors）：\*\*0\*\*/);
    assert.match(report, /无严格校验错误或警告/);
    assert.doesNotMatch(report, /占位SVG/);
  });
});

test('validator validates # beat and # shake ink tags and rejects invalid shake intensity', () => {
  withTempGame((tmpGamesRoot, gameDir) => {
    const inkPath = path.join(gameDir, 'story.ink');
    const original = fs.readFileSync(inkPath, 'utf8');

    fs.writeFileSync(
      inkPath,
      `${original}\n=== k_beat_ok ===\n第一段\n# beat: 继续\n# shake: heavy\n第二段\n-> DONE\n`,
      'utf8',
    );
    const okRes = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.equal(okRes.diagnostics.some((d) => d.code === 'INK_INVALID_SHAKE'), false);

    fs.writeFileSync(
      inkPath,
      `${original}\n=== k_shake_bad ===\n# shake: mega\n震动异常\n-> DONE\n`,
      'utf8',
    );
    const badRes = validateSingleGame(tmpGamesRoot, modulesRoot, 'rpd-demo');
    assert.ok(badRes.diagnostics.some((d) => d.code === 'INK_INVALID_SHAKE'));
  });
});
