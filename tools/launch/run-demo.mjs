import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'start-demo.ps1');
const forwarded = process.argv.slice(2).filter((arg) => arg !== '--');
const shells = process.platform === 'win32' ? ['pwsh', 'powershell'] : ['pwsh'];

let result;
for (const shell of shells) {
  result = spawnSync(
    shell,
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...forwarded],
    { stdio: 'inherit' },
  );
  if (!result.error || result.error.code !== 'ENOENT') break;
}

if (result.error) {
  console.error(`无法启动 ${shells.join(' / ')}：${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
