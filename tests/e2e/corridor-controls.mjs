// Keep native lock acquisition in the tests, including when the simulation clock is paused.
export async function lockMouse(page) {
  await page.getByTestId('capture-mouse').click({force: true, timeout: 5000});
  await page.waitForFunction(() => !!document.pointerLockElement, null, {polling: 20, timeout: 5000});
}

export function turnMouse(page, dx, dy = 0) {
  return page.evaluate(([movementX, movementY]) => {
    document.pointerLockElement.dispatchEvent(new MouseEvent('mousemove', {movementX, movementY}));
  }, [Math.round(dx), Math.round(dy)]);
}

// Convert a projected target into relative mouse motion. Read the scene again after a frame
// for precision shots since the sprite can move and the weapon can sway.
export async function aimAt(page, point) {
  const delta = await page.evaluate(({x, y}) => {
    const c = window.__fpsRunDebug().combat;
    const rect = document.pointerLockElement.getBoundingClientRect();
    const scale = Math.min(rect.width / 1280, rect.height / 720) * c.camera.zoom;
    const focal = scale * 360 / Math.tan(29 * Math.PI / 180);
    const perPixel = c.lookSensitivity * Math.PI / 180;
    const dx = x - rect.left - rect.width / 2;
    const dy = y - rect.top - rect.height / 2;
    return [Math.atan(dx / focal) / perPixel, Math.atan(dy / focal) / perPixel];
  }, point);
  await turnMouse(page, ...delta);
}

export async function fireMouse(page) {
  await page.mouse.down();
  await page.mouse.up();
}
