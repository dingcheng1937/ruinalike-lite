import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const routes = ['loss', 'evac'];

async function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => resolve(address.port));
    });
  });
}

async function waitForServer(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      /* waiting for preview server */
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const releaseDir = path.join(root, 'dist', 'releases', 'rpd-last-roll', 'web');
assert.ok(fs.existsSync(releaseDir), 'release build must exist before black-box regression');
const port = await findFreePort();
const url = `http://127.0.0.1:${port}/`;
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const server = spawn(process.execPath, [
  viteBin,
  'preview',
  '--outDir',
  releaseDir,
  '--host',
  '127.0.0.1',
  '--port',
  String(port),
  '--strictPort',
], { cwd: root, stdio: 'pipe' });

try {
  await waitForServer(url);
  const releaseScript = path.join(root, 'tests', 'e2e', 'last-roll-release.mjs');
  for (const route of routes) {
    const result = spawnSync(process.execPath, [releaseScript, url, route, '1280'], {
      cwd: root,
      stdio: 'inherit',
    });
    assert.equal(result.status, 0, `release route ${route} failed`);
  }
  console.log(`PASS release black-box routes: ${routes.join(', ')}`);
} finally {
  if (!server.killed) server.kill('SIGTERM');
}
