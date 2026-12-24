import assert from 'node:assert/strict';

export async function checkCaseDrag(page) {
  const state = () => page.evaluate(() => window.__fpsRunDebug());
  const initial = await state();
  const board = await page.getByTestId('grid-case-canvas').boundingBox();
  const move = (x, y) =>
    page.mouse.move(board.x + (board.width * (x + 0.5)) / 7, board.y + (board.height * (y + 0.5)) / 4, {
      steps: 5,
    });
  await move(2, 0);
  await page.mouse.down();
  await page.mouse.up();
  assert.equal((await state()).dragging, undefined);
  await page.mouse.down();
  await page.keyboard.press('r');
  await page.mouse.up();
  assert.equal((await state()).layout.find((i) => i.id === 'laser_sight').rotation, 3);
  await page.keyboard.press('Control+z');
  await page.mouse.down();
  await move(0, 0);
  await page.mouse.up();
  assert.deepEqual((await state()).layout, initial.layout);
  await move(2, 0);
  await page.mouse.down();
  await move(3, 0);
  await page.keyboard.press('r');
  await page.mouse.down({ button: 'right' });
  await page.mouse.up({ button: 'right' });
  await page.mouse.up();
  const moved = (await state()).layout.find((i) => i.id === 'laser_sight');
  assert.deepEqual([moved.x, moved.y, moved.rotation], [3, 0, 0]);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await state()).layout, initial.layout);
  await move(2, 0);
  await page.mouse.down();
  await page.locator('[data-case-tray]').hover();
  await page.mouse.up();
  assert.equal((await state()).tray.length, initial.tray.length + 1);
  const trayItem = page.locator('.fr-tray-btn').filter({ hasText: '激光瞄具' });
  await trayItem.hover();
  await page.mouse.down();
  await move(2, 0);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.equal((await state()).tray.length, initial.tray.length + 1);
  await trayItem.hover();
  await page.mouse.down();
  await move(2, 0);
  await page.mouse.up();
  const restored = await state();
  assert.equal(restored.links, initial.links);
  assert.deepEqual(restored.tray, initial.tray);
  assert.deepEqual(
    restored.layout.find((i) => i.id === 'laser_sight'),
    initial.layout.find((i) => i.id === 'laser_sight'),
  );
  await page.getByTestId('run-starter').click();
  const reserve = (id) => page.locator('[data-zone="store"] [data-item="' + id + '"]');
  await reserve('reload_pack').hover();
  await page.mouse.down();
  await move(4, 1);
  await page.mouse.up();
  await reserve('m870_shotgun').dblclick();
  await page.locator('[data-pack="reload_pack"]').hover();
  await page.mouse.down();
  await move(3, 2);
  await page.mouse.up();
  assert.equal((await state()).layout.find((i) => i.id === 'm870_shotgun').y, 2);
  assert.match(await page.locator('.gear .legend').innerText(), /15%/);
  await reserve('red_herb').hover();
  await page.mouse.down();
  await move(2, 3);
  await page.mouse.up();
  await page.getByText('锁定合成', { exact: true }).click();
  assert.equal(await page.getByTestId('kit-combine').count(), 0);
  await page.getByText('解除锁定', { exact: true }).click();
  await page.getByTestId('kit-combine').click();
  assert.ok((await state()).layout.some((i) => i.id === 'mixed_herb'));
  await page.keyboard.press('Control+z');
  assert.ok((await state()).layout.some((i) => i.id === 'red_herb'));
  await page.getByTestId('run-preset-precision_exec').click();
}
