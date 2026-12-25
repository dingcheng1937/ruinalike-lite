import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const host = '127.0.0.1';
const configFile = resolve(import.meta.dirname, '../apps/spectrum-breach/vite.config.ts');

// A production preview or another Vite app on this port must never be opened as the game.
async function runningSpectrum(url: string) {
  let isSpectrum;
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(2500) });
    const html = await response.text();
    isSpectrum =
      response.ok &&
      html.includes('src="/@vite/client"') &&
      html.includes('id="spectrum-breach-app"');
  } catch (error) {
    if (error instanceof Error && (error.cause as NodeJS.ErrnoException)?.code === 'ECONNREFUSED') {
      return false;
    }
    throw new Error(`无法识别 ${url} 上的服务，请检查端口后再试。`, { cause: error });
  }
  if (!isSpectrum) throw new Error(`${url} 已被其他服务占用，未启动或关闭任何服务。`);
  return true;
}

export async function startSpectrum(port = 5176) {
  const url = `http://${host}:${port}/`;
  if (await runningSpectrum(url)) return { url, server: null };

  // Use the dev:spectrum config in this process so closing the console stops only our server.
  const { createServer } = await import('vite');
  const server = await createServer({
    configFile,
    server: { host, port, strictPort: true, open: false },
  });
  try {
    await server.listen();
    if (!(await runningSpectrum(url))) throw new Error(`标题页未就绪，请检查 ${url}`);
    return { url, server };
  } catch (error) {
    await server.close();
    // Two double-clicks can reach listen() together. Reuse the winner.
    if (await runningSpectrum(url)) return { url, server: null };
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  try {
    const { url, server } = await startSpectrum();
    console.log(server ? '封锁异域已启动，按 Ctrl+C 停止。' : '已复用封锁异域开发服务。', url);
    if (!process.argv.includes('--no-open')) {
      try {
        execFileSync('cmd.exe', ['/d', '/c', 'start', url], { windowsHide: true, stdio: 'ignore' });
      } catch {
        console.warn('请在浏览器中打开', url);
      }
    }
  } catch (error) {
    console.error('启动失败。', error instanceof Error ? error.message : error);
    console.error('请检查 5176 端口是否被其他应用占用。首次使用请在项目根目录运行 pnpm install。');
    process.exitCode = 1;
  }
}
