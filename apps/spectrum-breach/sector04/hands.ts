import type { HandFrame, VisorHands } from '../../../packages/modules/depth-combat/components/fps/fps-stage-helpers';
import { drawArcheryViewmodel } from '../../../packages/modules/depth-combat/components/fps/archery-view';
import {
  drawSleeveBottomFade,
  solveSingleViewportOffset,
} from '../../../packages/modules/depth-combat/components/fps/viewmodel';
import { ease, loadSheets, stamp, type Ink, type Sheets } from './hand-cels';
import { handMotion } from './hand-motion';
import { drawGuard, drawTool } from './hand-melee';
import { drawPistol } from './pistol-ink';

function archery(c: Ink, art: Sheets, f: HandFrame, sx: number, sy: number) {
  const { engine: a, aim } = f;
  const bow = !!a.activeWeapon.drawSeconds;
  const draw = a.drawFraction;
  // Keep the shared shaft, nocking, release and auto-cock geometry. Change only the grip art.
  c.save();
  c.translate(-640, 0);
  const { muzzle } = drawArcheryViewmodel(c, {
    width: 1280, height: 720, screenAim: { x: 640 + sx, y: sy },
    aim, weapon: a.activeWeapon, drawFraction: draw, loaded: !!a.activeAmmo?.mag,
    fireCooldown: aim.fireCooldown, industrial: false, reducedMotion: !!f.reducedMotion,
    now: f.now, hpRatio: a.hp/a.maxHp, staminaRatio: a.stamina/a.maxStamina,
    hurtTimer: 0, hurtSide: 'center', handLayers: null, bowImage: art.bow, crossbowImage: art.crossbow,
    drawHand(ctx, x, y, side, tilt) {
      const left = side < 0;
      const holdX = x + (bow ? 0 : left ? 78 : aim.reloading ? 0 : -49);
      const holdY = Math.max(415, y - (bow ? 0 : left ? 164 : aim.reloading ? 20 : 211));
      if (bow && !left && draw < .04) stamp(ctx,art,'reach',x,y,.66,-.12,true);
      else stamp(ctx,art,'grip',holdX,holdY,.59,tilt*.065,left);
      return { x: holdX, y: holdY, tilt };
    },
  });
  c.restore();
  return { x: muzzle.x - 640, y: muzzle.y };
}

export async function loadHands(): Promise<VisorHands> {
  const art = await loadSheets();
  let pose = 'hidden';
  let lastGuard = -Infinity;
  let previous: HandFrame['engine'] | undefined;
  return {
    get pose() { return pose; },
    draw(c, f) {
      const { engine: a, width, height, now, reducedMotion, impact } = f;
      const m = handMotion(a);
      if (a !== previous || m.kind === 'hidden') {
        previous = a;
        lastGuard = -Infinity;
      }
      if (m.kind === 'hidden') {
        pose = 'hidden';
        return;
      }

      // Keep this view in screen space, independent of world zoom, camera rays and body masks.
      const { unit, x, y } = solveSingleViewportOffset({
        width,
        height,
        nowMs: now,
        adsProgress: f.aim.adsProgress,
        moving: !!a.corridor?.moved,
        reducedMotion: !!reducedMotion,
        hurtTimer: impact?.kind === 'hurt' ? impact.timer : 0,
        hurtSide: impact?.side,
        switchLowered: m.kind === 'switch' ? m.lowered : 0,
        kickTimer: f.kickTimer ?? 0,
        fatigue: f.meleePose?.fatigue ?? 0,
      });
      const sx = (f.screenAim.x - x)/unit, sy = (f.screenAim.y - y)/unit;
      c.save();
      c.translate(x, y);
      c.scale(unit, unit);
      let origin: { x: number; y: number } | undefined;
      if (m.kind === 'guard') lastGuard = now;
      else if (m.kind !== 'ready') lastGuard = -Infinity;
      if (m.kind === 'guard' || (!reducedMotion && now - lastGuard < 80)) {
        const rise = reducedMotion ? 1 : m.kind === 'guard' ? ease((m.age + 32)/110) : 1-ease((now-lastGuard)/80);
        pose = drawGuard(c,art,f,m.weapon === 'steel_pipe',rise);
      } else if (m.weapon === 'herb') {
        stamp(c,art,'herb',316,494,.65,-.05);
        pose = 'herb';
      } else if (m.weapon === 'sls_pistol') {
        const gun = drawPistol(c,art,f,m,sx,sy);
        origin = gun;
        pose = 'pistol-' + gun.pose;
      } else if (m.weapon === 'bow' || m.weapon === 'crossbow') {
        origin = archery(c,art,f,sx,sy);
        pose = m.kind === 'reload' ? 'cocking' : a.drawFraction ? 'draw' : m.weapon;
      } else {
        pose = drawTool(c,art,f,m);
      }
      c.restore();
      // Sink the ends of the sleeves into the same dark backing as the equipment strip.
      const edge = f.visorHud?.integratedSight ? height - unit * 12 : height-Math.min(width/1260, height/640)*108;
      drawSleeveBottomFade(c, width, height, unit, edge);
      if (m.kind === 'switch') pose = 'switch';
      return origin && { x: x+origin.x*unit, y: y+origin.y*unit };
    },
  };
}
