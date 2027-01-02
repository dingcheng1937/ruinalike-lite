import type { VisorHands } from '../../../packages/modules/depth-combat/components/fps/fps-stage-helpers';
import { drawContactInk } from '../../../packages/modules/depth-combat/components/fps/contact-ink';
import type { FpsArenaEngine } from '../../../packages/modules/depth-combat/engine/fps-arena-engine';
import {
  computeViewmodelViewport,
  drawMuzzleLight,
  projectViewmodelPoint,
  solveDualStancePose,
  unprojectViewmodelPoint,
  ViewmodelDynamics,
} from '../../../packages/modules/depth-combat/components/fps/viewmodel';
import { loadSheets, stamp } from './hand-cels';
import { handMotion } from './hand-motion';
import { drawPistol } from './pistol-ink';

export async function loadPairedHands(): Promise<VisorHands> {
  const art = await loadSheets();
  let owner: FpsArenaEngine | undefined;
  let dynamics: ViewmodelDynamics | undefined;
  let pose = 'hidden';
  return {
    get pose() {
      return pose;
    },
    draw(c, f, contact, blade) {
      const { engine: a, aim, width, height, impact, reducedMotion } = f;
      const action = a.interaction;
      const close = action?.kind === 'kick' || action?.kind === 'finish';
      const motion = close ? ({ kind: 'ready', weapon: a.activeWeapon.id } as const) : handMotion(a);
      if (owner !== a || !dynamics) {
        owner = a;
        dynamics = new ViewmodelDynamics(a.rpgFocus.wallTimeMs, a.stats.shotsFired);
      }
      if (motion.kind === 'hidden') {
        pose = a.interaction?.kind ?? 'hidden';
        return;
      }

      const parry = impact?.kind === 'parry';
      const defended = (parry || impact?.kind === 'block') && (impact?.timer ?? 0) > 0;
      const defenseAgeMs = defended ? (0.32 - impact!.timer) * 1000 : Infinity;
      const held = motion.kind === 'guard' || a.parryCommitted;
      const blockActive = held || defenseAgeMs < (parry ? 165 : 92);
      const stop = parry ? 60 : 28;

      const vp = computeViewmodelViewport(width, height, 1100, 720);
      const dyn = dynamics.step({
        nowMs: a.rpgFocus.wallTimeMs,
        adsProgress: aim.adsProgress,
        blockActive,
        stamina: a.stamina,
        moving: !!a.corridor?.moved,
        bladeReady: !!(blade?.ready && blade.part),
        shotsFired: a.stats.shotsFired,
        reducedMotion: !!reducedMotion,
      });

      if (!defended) dynamics.contact = undefined;
      if (contact && defended && (defenseAgeMs <= stop || !dynamics.contact)) {
        dynamics.contact = unprojectViewmodelPoint(vp, contact);
      }

      const solved = solveDualStancePose({
        vp,
        dyn,
        action: motion,
        interaction: action
          ? { kind: action.kind, ms: action.ms, duration: action.duration, finishKind: action.finish?.kind }
          : undefined,
        recoveryTotalMs: a.playerAction.active?.recoveryTotalMs ?? 1,
        meleeContact: f.meleePose?.contact,
        bladeHasTarget: !!(blade?.part || blade?.obstacles.length),
        rightHandEmpty: a.hands?.right === 'empty',
        parry,
        defended,
        defenseAgeMs,
        blockActive,
        contactLocal: dynamics.contact,
      });

      const aimLocal = unprojectViewmodelPoint(vp, f.screenAim);
      c.save();
      c.translate(vp.cx, vp.top);
      c.scale(vp.unit, vp.unit);

      c.save();
      c.translate(solved.gunOffsetX, solved.gunOffsetY);
      c.scale(-1, 1);
      const gun = drawPistol(c, art, f, motion, -aimLocal.x, aimLocal.y, true);
      c.restore();

      const muzzleLocal = {
        x: -gun.x + solved.gunOffsetX,
        y: gun.y + solved.gunOffsetY,
      };

      if (solved.knifeTransform.visible) {
        const { x, y, scale, angle } = solved.knifeTransform;
        if (solved.extendKnifeCuff) {
          // The cuff is cropped for a vertical pose. Continue its fabric past
          // the viewport when the wrist rolls inward for a horizontal block.
          c.save();
          c.translate(x, y);
          c.rotate(angle);
          c.scale(scale, -scale);
          c.drawImage(art.tools, 297, 609, 324, 14, -13, -642, 324, 410);
          c.restore();
        }
        stamp(c, art, solved.knifeCel, x, y, scale, angle);
        if (defended && !reducedMotion && dynamics.contact) {
          drawContactInk(
            c,
            parry ? 'parry' : 'block',
            1 - defenseAgeMs / 185,
            dynamics.contact.x,
            dynamics.contact.y,
            parry ? 146 : 108,
          );
        }
      }

      // One short light pulse, composited across the corridor, target and knuckles.
      drawMuzzleLight(c, muzzleLocal.x, muzzleLocal.y, 1040, dyn.flash * 0.76);
      drawMuzzleLight(c, muzzleLocal.x, muzzleLocal.y + 80, 235, dyn.flash * 0.58);
      c.restore();

      pose = close
        ? action!.kind
        : 'pistol-' + gun.pose + '/' + (solved.reloadProgress ? 'magazine' : solved.knifeLabel);
      return projectViewmodelPoint(vp, muzzleLocal);
    },
  };
}
