import { CORRIDOR_CAMERA_SPEC } from '../../../../combat-space/tactical-projection';
import type { FpsArenaEngine } from '../../engine/fps-arena-engine';
import { worldToScreen, type FpsCamera, type FpsViewport } from '../../engine/fps-ballistics';
import type { SpriteAssetBank } from '../hud/fps-sprite-collider';
import { partPosition } from './contact-points';
import type { FocusTarget } from './visor-combat-hud';
import { computeWorldEnemies, hitTestWorldAll, type DuelScene, type WorldEnemyLayout } from './fps-stage-helpers';

const parts = ['head', 'hand', 'body', 'legs'] as const;
type Zone = typeof parts[number];
const focal = 360 / Math.tan(CORRIDOR_CAMERA_SPEC.fovDeg * Math.PI / 360);
const probes = [[0, 0], [-.065, 0], [.065, 0], [0, -.04], [0, .04], [-.09, -.055], [.09, -.055]];

// An anatomical anchor may fall between the knees or behind a foreground box.
// Accept only visible pixels whose first intersection is the requested limb.
function visible(c: FpsArenaEngine, bank: SpriteAssetBank, vp: FpsViewport, cam: FpsCamera,
  frame: WorldEnemyLayout, part: Zone) {
  const anchor = partPosition(frame, bank, part);
  for (const [ox, oy] of probes) {
    const wx = anchor.x + ox * frame.width;
    const wy = anchor.y + oy * frame.height;
    const pt = worldToScreen(wx, wy, vp, cam);
    if (pt.x < 4 || pt.y < 4 || pt.x >= vp.width - 4 || pt.y >= vp.height - 4) continue;
    const first = hitTestWorldAll(c, bank, wx, wy, false, true).hits[0];
    if (first?.layout.enemy === frame.enemy && first.part === part) {
      return { uid: frame.enemy.uid, part, ...pt };
    }
  }
}

/** Only steers the existing camera. Shots still sample the sights, recoil, spread and world. */
export class PartFocus {
  target?: FocusTarget;
  private wanted?: Zone;
  private manual = false;

  select(index: number) {
    this.wanted = parts[index];
    this.manual = true;
  }

  reset() {
    this.target = undefined;
    this.manual = false;
    this.wanted = undefined;
  }

  update(c: FpsArenaEngine, bank: SpriteAssetBank, vp: FpsViewport, cam: FpsCamera,
    dt: number, movedMouse: boolean, scene?: DuelScene) {
    if (!c.rpgFocus.active || !c.corridor || c.interaction || c.outcome ||
        c.tactical?.guardHeld || c.parryCommitted || !c.playerAction.canRaiseWeapon) {
      this.reset();
      return;
    }
    if (movedMouse) this.reset();
    let sight = scene?.sight?.(c, vp, cam);
    const trace = () => (sight ? sight.trace(cam.camX, cam.camY, false)
      : hitTestWorldAll(c, bank, cam.camX, cam.camY, false, true)).hits[0];
    const candidates = () => sight
      ? c.enemies.map(enemy => ({ enemy, parts: enemy.spec.parts, spatial: true }))
      : computeWorldEnemies(c, true);
    const locate = (frame: ReturnType<typeof candidates>[number], part: Zone) => {
      if (!('spatial' in frame)) return visible(c, bank, vp, cam, frame, part);
      const point = sight?.visible(frame.enemy.uid, part);
      return point && { uid: frame.enemy.uid, part, ...point };
    };
    const frames = candidates().filter(f => f.enemy.hp > 0);
    const center = trace();
    const selected = this.wanted ?? (this.manual ? this.target?.part : undefined);
    const actor = this.target?.uid ?? center?.layout.enemy.uid;
    const unit = vp.baseScale * cam.zoom;
    let best: Omit<FocusTarget, 'aligned'> | undefined;
    let score = selected ? 450 : 92;
    for (const frame of frames) {
      if (actor && frame.enemy.uid !== actor) continue;
      for (const part of parts) {
        if ((selected && part !== selected) || !frame.parts.includes(part)) continue;
        const p = locate(frame, part);
        if (!p) continue;
        const distance = Math.hypot(p.x - vp.width / 2, p.y - vp.height / 2) / unit;
        // A mouse pass over an actual mask takes priority over a nearby anchor.
        const priority = !selected && center?.part === part ? 48 : 0;
        if (distance - priority < score) {
          best = p;
          score = distance - priority;
        }
      }
    }
    this.wanted = undefined;
    if (!best) {
      this.reset();
      return;
    }
    // The user's mouse wins during motion. On release let the sights settle, without
    // pulling against physical recoil or giving a shot an extra chance to hit.
    if (!movedMouse && c.playerAction.fireCooldownMs <= 0) {
      const gain = 1 - Math.exp(-dt * (this.manual ? 18 : 10));
      const turn = (px: number) => Math.atan(px / (unit * focal)) * 180 / Math.PI * gain;
      c.corridor.lookRelative(turn(best.x - vp.width / 2), turn(best.y - vp.height / 2), 1);
      const { uid } = best;
      sight = scene?.sight?.(c, vp, cam);
      const frame = candidates().find(f => f.enemy.uid === uid);
      const actual = frame && locate(frame, best.part);
      if (!actual) {
        this.reset();
        return;
      }
      best = actual;
    }
    const ray = trace();
    this.target = { ...best, aligned: ray?.layout.enemy.uid === best.uid && ray.part === best.part &&
      (!best.eye || ('eye' in ray && ray.eye === best.eye)) };
  }
}
