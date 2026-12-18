import type { DepthCombatEngine } from './combat-engine.ts';

export function combatControls(current: () => DepthCombatEngine | null | undefined) {
  const aimSources = new Set<string>();
  function aim(source: string, held: boolean) {
    if (held) aimSources.add(source);
    else aimSources.delete(source);
    current()?.setAimHeld(aimSources.size > 0);
  }
  function reset() {
    aimSources.clear();
    const engine = current();
    if (!engine) return;
    engine.leftHeld = engine.rightHeld = false;
    engine.input.bufferedAction = null;
    engine.setAimHeld(false);
    engine.setRetreatHeld(false);
    engine.releaseGuard();
  }
  function key(code: string, down: boolean) {
    const engine = current();
    if (!engine || engine.matchStatus !== 'PLAYING') return false;
    switch (code) {
      case 'ShiftLeft':
      case 'ShiftRight': aim(code, down); break;
      case 'KeyW': engine.setRetreatHeld(down); break;
      case 'KeyF': if (down) engine.pressGuard(); else engine.releaseGuard(); break;
      case 'KeyR': if (down) engine.pressReload(); break;
      case 'KeyE': if (down) engine.pressMelee(); break;
      case 'KeyA': engine.leftHeld = down; break;
      case 'KeyD': engine.rightHeld = down; break;
      case 'KeyC': if (down) engine.deployCover(); break;
      case 'Space': if (down) engine.dodge(); break;
      case 'KeyQ': if (down) engine.pressTurn180(); break;
      case 'Digit1': if (down) engine.switchWeapon('pistol'); break;
      case 'Digit2': if (down) engine.switchWeapon('shotgun'); break;
      case 'KeyH': if (down) engine.useMedicalItem(); break;
      default: return false;
    }
    return true;
  }
  return { aim, key, reset };
}
