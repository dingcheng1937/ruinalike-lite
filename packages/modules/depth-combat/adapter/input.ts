import { pointerToAim } from '../engine/aim';
import { combatControls } from '../engine/controls';
import type { DepthCombatEngine } from '../engine/combat-engine';

export interface CombatInputHostOptions {
  getEngine: () => DepthCombatEngine | null;
  getCanvas?: () => HTMLCanvasElement | null;
  isActive?: () => boolean;
  onRestart?: () => void;
  onFire?: () => void;
  blockCodes?: string[] | (() => string[]);
  allowPointerLock?: boolean;
}

export function createCombatInputHost(options: CombatInputHostOptions) {
  const controls = combatControls(options.getEngine);
  const active = () => (options.isActive ? options.isActive() : true);

  function releasePointer() {
    const canvas = options.getCanvas?.();
    if (canvas && document.pointerLockElement === canvas) document.exitPointerLock();
  }

  function reset() {
    controls.reset();
    releasePointer();
  }

  function updateMouse(ev: MouseEvent) {
    const engine = options.getEngine();
    const canvas = options.getCanvas?.();
    if (!engine || !canvas) return;
    if (engine.aimView) {
      if (ev.type === 'mousemove' && engine.sighted) {
        engine.aimView.turn(ev.movementX, ev.movementY);
      }
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const aim = pointerToAim(ev.clientX, ev.clientY, rect);
    engine.setMousePos(aim.x, aim.y);
  }

  function onMouseDown(ev: MouseEvent) {
    const engine = options.getEngine();
    if (!engine || !active()) return;
    (document.activeElement as HTMLElement | null)?.blur();
    if (options.allowPointerLock) updateMouse(ev);
    if (ev.button === 0) {
      engine.pressFire();
      options.onFire?.();
    } else if (ev.button === 2 || (ev.buttons & 2) !== 0) {
      if (engine.matchStatus === 'PLAYING') controls.aim('mouse', true);
      if (options.allowPointerLock) {
        const canvas = options.getCanvas?.();
        try { void Promise.resolve(canvas?.requestPointerLock?.()).catch(() => {}); }
        catch { /* Pointer lock is optional. */ }
      }
    }
    if (!options.allowPointerLock) updateMouse(ev);
  }

  function onMouseMove(ev: MouseEvent) {
    if (active()) updateMouse(ev);
  }

  function onMouseUp(ev: MouseEvent) {
    if (ev.button === 2) {
      controls.aim('mouse', false);
      releasePointer();
    }
  }

  function onKeyDown(ev: KeyboardEvent) {
    if (!active()) return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing || ev.defaultPrevented) return;
    const target = ev.target instanceof HTMLElement ? ev.target : null;
    if (target?.matches('input:not([type=checkbox]),textarea,select,[contenteditable=true]')) return;
    const blocked = typeof options.blockCodes === 'function' ? options.blockCodes() : options.blockCodes;
    if (blocked?.includes(ev.code)) return;
    if (options.onRestart && ev.code === 'KeyT' && !ev.repeat) {
      options.onRestart();
      return;
    }
    if (ev.code === 'Space' && target?.matches('button')) return;
    if (!ev.repeat && controls.key(ev.code, true)) ev.preventDefault();
  }

  function onKeyUp(ev: KeyboardEvent) {
    controls.key(ev.code, false);
  }

  function install() {
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', reset);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mouseup', onMouseUp, true);
    window.addEventListener('pointercancel', reset);
  }

  function dispose() {
    window.removeEventListener('blur', reset);
    document.removeEventListener('visibilitychange', reset);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('mouseup', onMouseUp, true);
    window.removeEventListener('pointercancel', reset);
    reset();
  }

  return {
    controls,
    reset,
    releasePointer,
    onMouseDown,
    onMouseMove,
    onMouseUp,
    onKeyDown,
    onKeyUp,
    install,
    dispose,
  };
}
