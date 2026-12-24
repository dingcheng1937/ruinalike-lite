import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateAssetGapReport } from './asset-report.ts';
import {
  validateSingleGame,
  type GameValidationResult,
} from './core.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const gamesRoot = path.join(root, 'games');
const modulesRoot = path.join(root, 'packages', 'modules');

const started = performance.now();
const checkAll = process.argv.includes('--all');
const jsonOutput = process.argv.includes('--json');
const strictMode = process.argv.includes('--strict');
const strictAssets = process.argv.includes('--strict-assets');
const reportIdx = process.argv.indexOf('--asset-report');
const reportArg =
  reportIdx >= 0 && process.argv[reportIdx + 1] && !process.argv[reportIdx + 1].startsWith('-')
    ? process.argv[reportIdx + 1]
    : null;

const targets = checkAll
  ? fs
      .readdirSync(gamesRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== '_corridor-fixture')
      .map((d) => d.name)
  : [process.env.GAME || 'rpd-prologue'];

if (reportIdx >= 0) {
  const reports = targets.map((target) => generateAssetGapReport(gamesRoot, modulesRoot, target));
  const combined = reports.join('\n---\n\n');
  if (reportArg) {
    const outPath = path.resolve(root, reportArg);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, combined, 'utf8');
    console.log(`PASS asset-report: ${targets.join(', ')} -> ${path.relative(root, outPath)}`);
  } else {
    console.log(combined);
  }
  process.exit(0);
}

const results: Record<string, GameValidationResult> = {};
let failed = false;

for (const target of targets) {
  const res = validateSingleGame(gamesRoot, modulesRoot, target, { strictAssets });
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
