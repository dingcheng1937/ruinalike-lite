import assert from 'node:assert/strict';
import { sectorEncounter, type EncounterId } from '../apps/spectrum-breach/sector04/encounters.ts';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';

export function arena(id: EncounterId, realtime = true, visor = true) {
  const { wave, room, loadout, firstWeapon } = sectorEncounter(id);
  const run = new FpsRunController(42);
  run.board.placed = [];
  run.board.tray = [];
  run.board.rebuildOccupancy();
  for (const [key, x, y, count = 1] of loadout) {
    const [instance] = run.board.addItemToTray(key, count);
    assert.ok(run.board.placeFromTray(instance.uid, x, y, 0), key);
  }
  run.board.rebuildOccupancy();
  run.nextWave = realtime ? wave : { ...wave, realtime: undefined };
  const engine = run.startCombat('action-drill', room);
  engine.setRpgCombatMode(visor);
  engine.selectSlot(engine.slots.findIndex(s => s.key === firstWeapon));
  return engine;
}
