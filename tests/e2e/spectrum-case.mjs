import assert from 'node:assert/strict';

export async function checkCaseDrag(page) {
  const state = () => page.evaluate(() => window.__fpsRunDebug());
  const initial = await state();
  const board = await page.getByTestId('grid-case-canvas').boundingBox();
  const move = (x, y) =>
    page.mouse.move(
      board.x + (board.width * (42 + x * 56)) / 420,
      board.y + (board.height * (42 + y * 56)) / 252,
      { steps: 5 },
    );
  await move(2, 0);
  await page.mouse.click(board.x + (board.width / 420) * 154, board.y + (board.height / 252) * 42);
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
  await page.getByTestId('run-preset-precision_exec').click();
}
