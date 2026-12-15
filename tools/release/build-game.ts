import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { GameManifestSchema } from '../../packages/schema/index.ts';
import { analyzePuzzleGraph } from '../puzzle-graph/analyze-graph.ts';
import { validateSingleGame } from '../validator/core.ts';
import { runGameWalkthrough } from '../walkthrough/run-walkthrough.ts';
import { auditReleaseBundle } from './audit-bundle.ts';
import { createZipFromDir } from './zip.ts';

function parseReleaseArgs(argv: string[]): {
  gameId: string;
  zip: boolean;
  skipWalkthrough: boolean;
} {
  let gameId = process.env.GAME || 'rpd-prologue';
  let zip = false;
  let skipWalkthrough = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') continue;
    if (arg === '--game') {
      gameId = argv[++i] ?? gameId;
    } else if (arg === '--zip') {
      zip = true;
    } else if (arg === '--skip-walkthrough') {
      skipWalkthrough = true;
    } else if (!arg.startsWith('-')) {
      gameId = arg;
    }
  }

  return { gameId, zip, skipWalkthrough };
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const gamesRoot = path.join(root, 'games');
  const modulesRoot = path.join(root, 'packages', 'modules');
  const opts = parseReleaseArgs(process.argv.slice(2));
  const gameDir = path.join(gamesRoot, opts.gameId);

  if (!fs.existsSync(gameDir)) {
    console.error(`FAIL release: 未找到游戏目录 games/${opts.gameId}`);
    process.exit(1);
  }

  // 1. Pre-build static validation
  const valRes = validateSingleGame(gamesRoot, modulesRoot, opts.gameId);
  if (valRes.errors.length > 0) {
    console.error(`FAIL release [${opts.gameId}] 静态校验未通过:`);
    for (const e of valRes.errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  // 2. Puzzle graph deadlock check
  const graphRes = analyzePuzzleGraph(gamesRoot, opts.gameId);
  if (graphRes.issues.length > 0) {
    console.error(`FAIL release [${opts.gameId}] 谜题依赖图存在死锁或不可达问题:`);
    for (const issue of graphRes.issues) console.error(`  - [${issue.code}] ${issue.message}`);
    process.exit(1);
  }

  // 3. Headless walkthrough regression (if walkthrough.yaml exists)
  if (!opts.skipWalkthrough && fs.existsSync(path.join(gameDir, 'walkthrough.yaml'))) {
    const wtRes = await runGameWalkthrough(gamesRoot, opts.gameId);
    if (!wtRes.ok) {
      console.error(
        `FAIL release [${opts.gameId}] 无头通关回归失败 (#${wtRes.failure?.stepIndex}): ${wtRes.failure?.message}`,
      );
      process.exit(1);
    }
  }

  const manifest = GameManifestSchema.parse(
    yaml.load(fs.readFileSync(path.join(gameDir, 'game.yaml'), 'utf8')),
  );
  const enabledModules = manifest.modules ?? [];
  const releaseBaseDir = path.join(root, 'dist', 'releases', opts.gameId);
  const webOutDir = path.join(releaseBaseDir, 'web');
  const relOutDir = path.relative(root, webOutDir).replaceAll('\\', '/');

  // 4. Isolated Vite build (RUINALIKE_RELEASE=1 strips dev tools & test hooks)
  const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  const buildProc = spawnSync(process.execPath, [viteBin, 'build'], {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      GAME: opts.gameId,
      RUINALIKE_RELEASE: '1',
      BASE_URL: './',
      OUT_DIR: relOutDir,
    },
  });
  if (buildProc.status !== 0) {
    console.error(`FAIL release [${opts.gameId}] Vite 构建失败 (exit=${buildProc.status})`);
    process.exit(buildProc.status ?? 1);
  }

  // 5. Bundle hygiene audit (zero dev/workbench/disabled-module/cross-game residue)
  const audit = auditReleaseBundle({
    distDir: webOutDir,
    gamesRoot,
    gameDirName: opts.gameId,
    enabledModules,
  });
  if (!audit.ok) {
    console.error(`FAIL release [${opts.gameId}] 产物洁净度审计未通过:`);
    for (const v of audit.violations) console.error(`  - ${v}`);
    process.exit(1);
  }

  // 6. Write release manifest
  const releaseManifest = {
    schemaVersion: 1,
    builtAt: new Date().toISOString(),
    gameDir: opts.gameId,
    gameId: manifest.id,
    title: manifest.title,
    enabledModules,
    baseUrl: './',
    totalBytes: audit.totalBytes,
    filesCount: audit.files.length,
    files: audit.files,
  };
  fs.writeFileSync(
    path.join(releaseBaseDir, 'release-manifest.json'),
    `${JSON.stringify(releaseManifest, null, 2)}\n`,
    'utf8',
  );

  // 7. Optional ZIP packaging
  let zipSummary = '';
  if (opts.zip) {
    const zipPath = path.join(releaseBaseDir, `${opts.gameId}-web.zip`);
    const zipInfo = createZipFromDir(webOutDir, zipPath);
    zipSummary = ` | zip=${path.relative(root, zipPath).replaceAll('\\', '/')} (${Math.round(zipInfo.zipBytes / 1024)} KB)`;
  }

  console.log(
    `PASS release [${opts.gameId}]: modules=[${enabledModules.join(', ') || 'none'}], ${audit.files.length} files (${Math.round(audit.totalBytes / 1024)} KB), audit=CLEAN -> ${relOutDir}${zipSummary}`,
  );
}

void main();
