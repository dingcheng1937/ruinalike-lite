import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { auditReleaseBundle } from '../tools/release/audit-bundle.ts';
import { createZipFromDir } from '../tools/release/zip.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gamesRoot = path.join(root, 'games');

test('auditReleaseBundle passes clean bundle and catches dev, disabled-module, and cross-game leaks', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruinalike-audit-'));
  try {
    const cleanDir = path.join(tmpDir, 'clean');
    fs.mkdirSync(path.join(cleanDir, 'assets'), { recursive: true });
    fs.mkdirSync(path.join(cleanDir, 'img'), { recursive: true });
    fs.writeFileSync(
      path.join(cleanDir, 'index.html'),
      '<!doctype html><html><body><script type="module" src="./assets/app.js"></script></body></html>',
      'utf8',
    );
    fs.writeFileSync(
      path.join(cleanDir, 'assets/app.js'),
      'console.log("amber-lighthouse clean runtime");',
      'utf8',
    );
    fs.writeFileSync(path.join(cleanDir, 'img/scene_pier.svg'), '<svg/>', 'utf8');

    const okRes = auditReleaseBundle({
      distDir: cleanDir,
      gamesRoot,
      gameDirName: 'amber-lighthouse',
      enabledModules: ['item-combine'],
    });
    assert.equal(okRes.ok, true, okRes.violations.join('; '));

    // Inject forbidden dev marker, disabled puzzle-lock / status-resource / grid-case / depth-combat markers, and rpd-prologue asset leak
    fs.writeFileSync(
      path.join(cleanDir, 'assets/app.js'),
      'window.__ruinalikeLite = {}; const cls = "puzzle-lock-modal status-resource-hud grid-case-modal depth-combat-modal settings-combat-input-";',
      'utf8',
    );
    fs.writeFileSync(path.join(cleanDir, 'img/scene_dark_room_1f_developed.jpg'), 'fakejpg', 'utf8');

    const badRes = auditReleaseBundle({
      distDir: cleanDir,
      gamesRoot,
      gameDirName: 'amber-lighthouse',
      enabledModules: ['item-combine'],
    });
    assert.equal(badRes.ok, false);
    assert.ok(badRes.violations.some((v) => v.includes('__ruinalikeLite')));
    assert.ok(badRes.violations.some((v) => v.includes('puzzle-lock-modal')));
    assert.ok(badRes.violations.some((v) => v.includes('status-resource')));
    assert.ok(badRes.violations.some((v) => v.includes('grid-case-modal')));
    assert.ok(badRes.violations.some((v) => v.includes('depth-combat-modal')));
    assert.ok(badRes.violations.some((v) => v.includes('settings-combat-input-')));
    assert.ok(badRes.violations.some((v) => v.includes('scene_dark_room_1f_developed.jpg')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('auditReleaseBundle enforces bundle and combat art budgets', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruinalike-budget-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'assets'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'index.html'),
      '<!doctype html><html><body><script type="module" src="./assets/app.js"></script></body></html>',
      'utf8',
    );
    fs.writeFileSync(path.join(tmpDir, 'assets/app.js'), 'console.log("budget probe");', 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'assets/hero.png'), Buffer.alloc(200, 1));

    const res = auditReleaseBundle({
      distDir: tmpDir,
      gamesRoot,
      gameDirName: 'rpd-last-roll',
      enabledModules: ['depth-combat'],
      maxBundleBytes: 150,
      maxCombatArtBytes: 100,
    });
    assert.equal(res.ok, false);
    assert.ok(res.violations.some((violation) => violation.includes('发布包体积')));
    assert.ok(res.violations.some((violation) => violation.includes('战斗精灵资源')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('createZipFromDir produces valid PK zip archive', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruinalike-zip-'));
  try {
    const srcDir = path.join(tmpDir, 'web');
    fs.mkdirSync(path.join(srcDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'index.html'), '<h1>Hello</h1>', 'utf8');
    fs.writeFileSync(path.join(srcDir, 'assets/main.js'), 'export const x = 1;', 'utf8');

    const zipPath = path.join(tmpDir, 'out.zip');
    const info = createZipFromDir(srcDir, zipPath);
    assert.equal(info.entriesCount, 2);
    assert.ok(info.zipBytes > 40);

    const buf = fs.readFileSync(zipPath);
    assert.equal(buf.readUInt32LE(0), 0x04034b50); // PK\x03\x04 local file header
    assert.ok(buf.includes(Buffer.from('index.html', 'utf8')));
    assert.ok(buf.includes(Buffer.from('assets/main.js', 'utf8')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
