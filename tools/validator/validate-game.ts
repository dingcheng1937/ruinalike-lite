import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSingleGame } from './core.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const gamesRoot = path.join(root, 'games');
const modulesRoot = path.join(root, 'packages', 'modules');

const started = performance.now();
const checkAll = process.argv.includes('--all');
const targets = checkAll
  ? fs
      .readdirSync(gamesRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
  : [process.env.GAME || 'rpd-demo'];

let failed = false;
for (const target of targets) {
  const res = validateSingleGame(gamesRoot, modulesRoot, target);
  if (res.errors.length > 0) {
    failed = true;
    console.error(`FAIL [${target}]:`);
    for (const err of res.errors) console.error(`  - ${err}`);
  } else {
    const ms = Math.round(performance.now() - started);
    console.log(
      `PASS validate [${target}]: ${res.locationsCount} locations, ${res.roadsCount} roads, ${res.knotsCount} Ink knots (${ms}ms)`,
    );
  }
}

if (failed) process.exit(1);
