import type { Field } from './courses.ts';
import { stepMotion, type Body, type Point } from './motion.ts';
import { drawMap } from './radar.ts';
import { createView } from './scene.ts';

export type LabView = NonNullable<ReturnType<typeof createView>>;
export type Pose = Point & { yaw: number; pitch: number };
export interface LabExtension {
  readonly finished: boolean;
  reset(field: Field, zone: number, changed: boolean): number;
  release(): void;
  select(code: string): void;
  trigger(held: boolean, pose: Pose): void;
  step(dt: number, pose: Pose): void;
  render(pose: Pose, speed: number): void;
  beforeDraw(pose: Pose): void;
}

export function runLab(fields: Field[], attach?: (view: LabView, refresh: () => void) => LabExtension) {

  const stage = document.querySelector<HTMLCanvasElement>('#stage')!;
  const map = document.querySelector<HTMLCanvasElement>('#map')!;
  const start = document.querySelector<HTMLButtonElement>('#start')!;
  const nav = document.querySelector('nav')!;
  const notice = document.getElementById('notice')!;
  const keycaps = document.querySelectorAll<HTMLElement>('.keys kbd');
  const set = (id: string, text: string) => {
    const el = document.getElementById(id)!;
    if (el.textContent !== text) el.textContent = text;
  };

  const view = createView(stage);
  const player: Body = { x: 0, z: 0, vx: 0, vz: 0 };
  const keys = new Set<string>();
  const path: Point[] = [];
  const DEG = Math.PI / 180;
  const SENSITIVITY = .12 * DEG;
  const STEP = 1 / 120;
  let field = fields[0];
  let zone = 0;
  let yaw = 0, pitch = 0;
  let previous = 0, elapsed = 0;
  let needsDraw = true;
  const extension = view && attach?.(view, () => { needsDraw = true; });

  type Mode = 'idle' | 'requesting' | 'locked' | 'drag' | 'paused';
  let mode: Mode = 'idle';
  let timer = 0;
  let messageTimer = 0;
  let drag: number | undefined;
  const native = {
    get element() { return document.pointerLockElement; },
    request: (el: HTMLElement) => el.requestPointerLock(),
    exit: () => document.exitPointerLock(),
  };
  const browser = window as Window & { __fpsVirtualLock?: typeof native; __classicFps?: typeof snapshot };
  let driver: typeof native | undefined;
  const active = () => mode === 'locked' || mode === 'drag';
  const pose = () => ({ x: player.x, z: player.z, yaw, pitch });

  function message(text: string) {
    window.clearTimeout(messageTimer);
    notice.textContent = text;
    messageTimer = window.setTimeout(() => { notice.textContent = ''; }, 1600);
  }

  function stop() {
    extension?.release();
    keys.clear();
    keycaps.forEach(k => k.classList.remove('down'));
    player.vx = player.vz = 0;
    previous = elapsed = 0;
    needsDraw = true;
  }

  function change(next: Mode) {
    window.clearTimeout(timer);
    mode = next;
    document.body.dataset.mode = mode;
    document.body.classList.toggle('active', active());
    start.disabled = mode === 'requesting';
    start.querySelector('span')!.textContent = next === 'paused' ? '继续测试' : next === 'requesting' ? '正在进入' : '进入测试';
    const dragHint = extension ? '按住右键拖动转向' : '按住左键拖动转向';
    set('look', mode === 'drag' ? dragHint : '鼠标转向');
    if (mode === 'drag') message('鼠标未锁定，' + dragHint);
    needsDraw = true;
  }

  function pause() {
    if (!active() && mode !== 'requesting') return;
    change('paused');
    stop();
    message('已暂停');
    if (drag !== undefined && stage.hasPointerCapture(drag)) stage.releasePointerCapture(drag);
    drag = undefined;
    if (driver?.element === stage) driver.exit();
  }

  function lockChanged() {
    if (driver?.element === stage) {
      if (mode === 'requesting') change('locked');
      else if (mode !== 'locked') driver.exit();
    } else if (mode === 'locked') pause();
  }

  function fallback() {
    if (mode !== 'requesting') return;
    if (driver?.element === stage) lockChanged();
    else change('drag');
  }

  async function capture() {
    if (!view || active() || mode === 'requesting') return;
    message('');
    start.blur();
    // A browser under automation is only allowed to use the test's virtual lock.
    driver = navigator.webdriver ? browser.__fpsVirtualLock : native;
    change('requesting');
    if (!driver) return fallback();
    timer = window.setTimeout(fallback, 1900);
    try {
      await driver.request(stage);
      lockChanged();
    } catch {
      fallback();
    }
  }

  function reset(next: number) {
    const changed = next !== zone;
    stop();
    if (changed) {
      field = { ...fields[next - 1] };
      zone = next;
      view?.load(field, zone, !!extension);
      set('number', '0' + zone);
      set('name', field.name);
      set('hint', field.hint);
      document.getElementById('range')!.hidden = !field.targets.length;
      [...nav.children].forEach((el, i) => el.setAttribute('aria-pressed', String(i + 1 === zone)));
    }
    player.x = yaw = 0;
    player.z = field.startZ;
    pitch = extension?.reset(field, zone, changed) ?? -7 * DEG;
    path.length = 0;
    path.push({ x: player.x, z: player.z });
  }

  fields.forEach((item, i) => {
    const button = document.createElement('button');
    const number = document.createElement('small');
    number.textContent = '0' + (i + 1);
    button.append(number, item.name);
    button.addEventListener('click', () => reset(i + 1));
    nav.append(button);
  });
  start.addEventListener('click', capture);
  document.addEventListener('pointerlockchange', lockChanged);
  document.addEventListener('pointerlockerror', fallback);
  window.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('resize', () => { view?.resize(); needsDraw = true; });
  stage.addEventListener('pointerdown', event => {
    // Releasing an attack over the canvas after pausing must not resume play.
    if (!active() && event.button === 0) {
      void capture();
      return;
    }
    if (extension && active() && event.button === 0) {
      extension.trigger(true, pose());
      return;
    }
    if (mode !== 'drag' || event.button !== (extension ? 2 : 0)) return;
    drag = event.pointerId;
    stage.setPointerCapture(drag);
  });
  if (extension) {
    window.addEventListener('pointerup', event => { if (event.button === 0) extension.trigger(false, pose()); });
    stage.addEventListener('contextmenu', e => e.preventDefault());
  }
  stage.addEventListener('lostpointercapture', () => { drag = undefined; });
  stage.addEventListener('pointercancel', pause);
  stage.addEventListener('mousemove', e => {
    const locked = mode === 'locked' && driver?.element === stage;
    const dragging = mode === 'drag' && drag !== undefined && (e.buttons & (extension ? 2 : 1));
    if (!locked && !dragging) return;
    yaw += e.movementX * SENSITIVITY;
    yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    pitch = Math.max(-85 * DEG, Math.min(85 * DEG, pitch - e.movementY * SENSITIVITY));
    needsDraw = true;
  });

  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
    if (extension) {
      if (e.code === 'KeyZ') return reset((zone + fields.length - 2) % fields.length + 1);
      if (e.code === 'KeyX') return reset(zone % fields.length + 1);
      extension.select(e.code);
      needsDraw = true;
    } else if (/^Digit[1-5]$/.test(e.code)) return reset(Number(e.code.at(-1)));
    if (e.code === 'KeyR') {
      reset(zone);
      message('已回到起点');
      return;
    }
    if (!active()) return;
    if (e.code === 'Tab' || e.code === 'Escape') {
      e.preventDefault();
      pause();
    }
    if (e.code === 'KeyH') document.body.classList.toggle('clean');
    if (/^Key[WASD]$/.test(e.code)) {
      keys.add(e.code);
      keycaps.forEach(k => k.classList.toggle('down', keys.has('Key' + k.textContent)));
    }
  });
  window.addEventListener('keyup', e => {
    keys.delete(e.code);
    keycaps.forEach(k => k.classList.toggle('down', keys.has('Key' + k.textContent)));
  });

  function snapshot() {
    const { x, z, vx, vz } = player;
    const distance = field.targets.length ? Math.min(...field.targets.map(t => Math.hypot(x - t.x, z - t.z))) : null;
    return { zone, mode, x, z, yaw: yaw / DEG, pitch: pitch / DEG, speed: Math.hypot(vx, vz), distance };
  }
  if (navigator.webdriver) browser.__classicFps = snapshot;

  function frame(now: number) {
    if (mode === 'locked' && driver?.element !== stage) pause();
    if (active()) {
      // Advance by the accumulated time, with a safety cap only for long stalls.
      if (previous) elapsed += Math.min(.25, (now - previous) / 1000);
      previous = now;
      const right = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
      const forward = Number(keys.has('KeyW')) - Number(keys.has('KeyS'));
      while (elapsed >= STEP) {
        if (!extension?.finished && (right || forward || player.vx || player.vz)) {
          stepMotion(player, field, yaw, right, forward, STEP);
          needsDraw = true;
        }
        if (extension) {
          extension.step(STEP, pose());
          needsDraw = true;
        }
        elapsed -= STEP;
      }
      const last = path[path.length - 1];
      if (Math.hypot(player.x - last.x, player.z - last.z) > .05) {
        path.push({ x: player.x, z: player.z });
        if (path.length > 900) path.shift();
      }
    }
    if (needsDraw) {
      const info = snapshot();
      set('speed', info.speed.toFixed(2));
      set('yaw', String((Math.round(info.yaw) + 360) % 360));
      if (!extension) set('distance', info.distance === null ? '—' : info.distance.toFixed(2));
      drawMap(map, field, player, yaw, path);
      extension?.beforeDraw(pose());
      view?.draw(player, yaw, pitch);
      extension?.render(pose(), info.speed);
      needsDraw = false;
    }
    requestAnimationFrame(frame);
  }

  if (view) {
    const initial = Number(new URLSearchParams(location.search).get('zone'));
    reset(Number.isInteger(initial) && initial >= 1 && initial <= fields.length ? initial : 1);
    requestAnimationFrame(frame);
  } else {
    const panel = document.getElementById('graphics')!;
    const address = panel.querySelector('input')!;
    const copy = panel.querySelector('button')!;
    panel.hidden = false;
    address.value = location.href;
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(address.value);
        copy.textContent = '已复制';
      } catch {
        address.select();
        copy.textContent = '按 Ctrl + C 复制';
      }
    };
  }
}
