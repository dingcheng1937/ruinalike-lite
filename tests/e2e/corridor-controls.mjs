// Only the test page owns this virtual lock. Never call the browser's native capture API.
export async function virtualMouse(page) {
  await page.evaluate(() => {
    if (window.__fpsVirtualLock) return;
    if (!navigator.webdriver) throw new Error('Mouse tests require an isolated automation page');
    Element.prototype.requestPointerLock = () => {
      throw new Error('Native pointer lock is forbidden during automation');
    };
    window.__fpsVirtualLock = {
      element: null,
      async request(el) {
        this.element = el;
        document.dispatchEvent(new Event('pointerlockchange'));
      },
      exit() {
        this.element = null;
        document.dispatchEvent(new Event('pointerlockchange'));
      },
    };
  });
}

export async function lockMouse(page) {
  await virtualMouse(page);
  await page.getByTestId('capture-mouse').click({force: true, timeout: 5000});
  await page.waitForFunction(() => !!window.__fpsVirtualLock.element, null, {polling: 20, timeout: 5000});
}

export function turnMouse(page, dx, dy = 0) {
  return page.evaluate(([movementX, movementY]) => {
    window.__fpsVirtualLock.element.dispatchEvent(new MouseEvent('mousemove', {movementX, movementY}));
  }, [Math.round(dx), Math.round(dy)]);
}

// Convert a projected target into relative mouse motion. Read the scene again after a frame
// for precision shots since the sprite can move and the weapon can sway.
export async function aimAt(page, point) {
  const delta = await page.evaluate(({x, y}) => {
    const c = (window.__combatSandboxDebug ?? window.__fpsRunDebug)().combat;
    const rect = window.__fpsVirtualLock.element.getBoundingClientRect();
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
