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
  assert.equal((await state()).dragging, 'sls_pistol');
  assert.equal((await state()).pending.length, 1);
  assert.ok(await page.getByTestId('run-start-combat').isDisabled());
  assert.ok(await page.getByTestId('kit-recipes').isDisabled());
  await page.keyboard.press('Escape');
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
  const store = await page.getByTestId('storage-grid').boundingBox();
  const point = (rect, x, y) => [
    rect.x + (rect.width * (x + 0.5)) / 7,
    rect.y + (rect.height * (y + 0.5)) / 4,
  ];
  const starter = await state();
  await reserve('laser_sight').hover();
  await page.mouse.down();
  await move(6, 3);
  await page.mouse.up();
  assert.equal((await state()).dragging, 'laser_sight');
  await page.keyboard.press('Escape');
  assert.deepEqual((await state()).storage, starter.storage);
  await page.mouse.move(...point(store, 0, 0));
  await page.mouse.down();
  await move(0, 0);
  assert.equal(await page.locator('.backfill').count(), 3);
  assert.deepEqual((await state()).layout, starter.layout);
  await page.mouse.up();
  const exchanged = await state();
  assert.equal(exchanged.dragging, undefined);
  assert.equal(exchanged.storage.filter((i) => i.id === 'pistol_round').length, 2);
  assert.ok(exchanged.layout.some((i) => i.id === 'm870_shotgun'));
  await page.keyboard.press('Control+z');
  assert.deepEqual((await state()).storage, starter.storage);
  const displacePistol = async () => {
    await reserve('laser_sight').hover();
    await page.mouse.down();
    await move(0, 0);
    await page.mouse.up();
    assert.equal((await state()).dragging, 'sls_pistol');
  };
  await displacePistol();
  await page.mouse.click(...point(board, 6, 3));
  assert.equal((await state()).dragging, 'sls_pistol');
  await page.mouse.click(...point(store, 0, 0));
  assert.equal((await state()).dragging, 'm870_shotgun');
  await page.keyboard.press('Control+z');
  assert.deepEqual((await state()).storage, starter.storage);
  assert.deepEqual((await state()).layout, starter.layout);
  await displacePistol();
  await page.keyboard.press('r');
  await page.mouse.click(...point(store, 5, 2));
  assert.equal((await state()).dragging, undefined);
  assert.equal((await state()).storage.find((i) => i.id === 'sls_pistol').rotation, 1);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await state()).layout, starter.layout);
  assert.deepEqual((await state()).storage, starter.storage);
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

  // P2: precision_parts 3-way choice preview, consumption & undo in starter kit
  await page.keyboard.press('Control+z');
  await reserve('precision_parts').click();
  assert.equal(await page.locator('footer button[data-craft]').count(), 2);
  await reserve('precision_parts').hover();
  await page.mouse.down();
  await move(2, 3);
  assert.match(await page.getByTestId('kit-swap-preview').innerText(), /快拔包/);
  await page.mouse.up();
  assert.equal(await page.locator('footer button[data-craft]').count(), 3);
  await page.locator('footer button[data-craft="craft_stagger_muzzle"]').hover();
  assert.equal(await page.locator('.gear .craft-preview').count(), 1);
  assert.match(await page.locator('.inspect').innerText(), /放弃.*快拔包/);
  await page.locator('footer button[data-craft="craft_reload_pack"]').click();
  assert.ok((await state()).bags.some((b) => b.id === 'reload_pack' && b.y === 2));
  assert.ok(!(await state()).layout.some((i) => i.id === 'precision_parts'));
  await page.keyboard.press('Control+z');
  assert.ok((await state()).layout.some((i) => i.id === 'precision_parts'));
  await page.locator('[data-zone="gear"] [data-item="precision_parts"]').click();
  await page.locator('footer button[data-craft="craft_durable_grip"]').click();
  assert.ok((await state()).layout.some((i) => i.id === 'durable_grip'));
  await page.keyboard.press('Control+z');
  await page.locator('[data-zone="gear"] [data-item="precision_parts"]').click();
  await page.locator('footer button[data-craft="craft_stagger_muzzle"]').click();
  assert.ok((await state()).layout.some((i) => i.id === 'stagger_muzzle'));
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');

  await page.getByTestId('run-preset-precision_exec').click();
  const displaceBoth = async () => {
    await move(6, 0);
    await page.mouse.down();
    await move(0, 1);
    await page.mouse.up();
    assert.deepEqual(
      (await state()).pending.map((i) => i.id),
      ['sls_pistol', 'm870_shotgun'],
    );
  };
  await displaceBoth();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  assert.equal((await state()).dragging, undefined);
  assert.deepEqual((await state()).layout, initial.layout);
  await displaceBoth();
  await page.mouse.click(...point(store, 3, 0));
  assert.equal((await state()).dragging, 'm870_shotgun');
  await page.mouse.click(...point(store, 3, 2));
  assert.equal((await state()).dragging, undefined);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await state()).layout, initial.layout);
  assert.deepEqual((await state()).storage, initial.storage);
  await page.getByTestId('kit-recipes').click();
  await page.getByTestId('run-craft-craft_shield').click();
  await page.getByTestId('run-equip').click();
  assert.ok((await state()).layout.some((i) => i.id === 'one_shot_shield'));
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.deepEqual((await state()).layout, initial.layout);
  assert.deepEqual((await state()).storage, initial.storage);
}
