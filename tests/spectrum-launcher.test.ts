import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { startSpectrum } from '../tools/start-spectrum.ts';

async function temporarySite(html: string) {
  const site = createServer((_, response) => response.end(html));
  site.listen(0, '127.0.0.1');
  await once(site, 'listening');
  const address = site.address();
  assert.ok(address && typeof address === 'object');
  return { site, port: address.port };
}

test('连续启动两次都复用现有封锁异域开发服务并指向标题页', async () => {
  const { site, port } = await temporarySite(
    '<script src="/@vite/client"></script><div id="spectrum-breach-app"></div>',
  );
  try {
    const first = await startSpectrum(port);
    assert.deepEqual(first, { url: 'http://127.0.0.1:' + port + '/', server: null });
    assert.deepEqual(await startSpectrum(port), first);
  } finally {
    await site[Symbol.asyncDispose]();
  }
});

test('其他 Vite 项目和静态预览占用端口时不复用、不换端口、不终止已有服务', async () => {
  for (const html of [
    '<script src="/@vite/client"></script>',
    '<div id="spectrum-breach-app"></div>',
  ]) {
    const { site, port } = await temporarySite(html);
    try {
      await assert.rejects(startSpectrum(port), /其他服务占用/);
      assert.equal(await (await fetch('http://127.0.0.1:' + port)).text(), html);
    } finally {
      await site[Symbol.asyncDispose]();
    }
  }
});
