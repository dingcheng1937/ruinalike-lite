import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSingleGame, type GameValidationResult } from './core.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const gamesRoot = path.join(root, 'games');
const modulesRoot = path.join(root, 'packages', 'modules');

const started = performance.now();
const checkAll = process.argv.includes('--all');
const jsonOutput = process.argv.includes('--json');
const strictMode = process.argv.includes('--strict');

const targets = checkAll
  ? fs
      .readdirSync(gamesRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
  : [process.env.GAME || 'rpd-prologue'];

const results: Record<string, GameValidationResult> = {};
let failed = false;

for (const target of targets) {
  const res = validateSingleGame(gamesRoot, modulesRoot, target);
  results[target] = res;
  const hasBlockingIssue = res.errors.length > 0 || (strictMode && res.warnings.length > 0);
  if (hasBlockingIssue) {
    failed = true;
  }

  if (!jsonOutput) {
    if (hasBlockingIssue) {
      console.error(`FAIL [${target}]:`);
      for (const err of res.errors) console.error(`  - ${err}`);
      if (strictMode) {
        for (const warn of res.warnings) console.error(`  - [WARN] ${warn}`);
      }
    } else {
      const ms = Math.round(performance.now() - started);
      console.log(
        `PASS validate [${target}]: ${res.locationsCount} locations, ${res.roadsCount} roads, ${res.knotsCount} Ink knots (${ms}ms)`,
      );
      if (res.warnings.length > 0) {
        for (const warn of res.warnings) console.warn(`  WARN: ${warn}`);
      }
    }
  }
}

if (jsonOutput) {
  console.log(JSON.stringify({ ok: !failed, results }, null, 2));
}

if (failed) process.exit(1);
