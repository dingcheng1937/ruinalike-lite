import type { DepthCombatEngine } from '@modules/depth-combat/engine/combat-engine';
import { getCombatAnimationState } from '@modules/depth-combat/engine/animation';
import { MELEE_CONTACT_PHASE } from '@modules/depth-combat/engine/attack-motion';
import rangerUrl from './ranger.png?url';

type Context = CanvasRenderingContext2D;
const ranger = new Image();
ranger.src = rangerUrl;

// Source pivots keep the shoulder stable while raising the pistol, and the
// planted foot stable across the three kick poses.
function pose(ctx: Context, frame: number, x: number, y: number, size: number, angle = 0) {
  if (!ranger.naturalWidth) return;
  const [px, py] = [[263,89],[230,89],[233,89],[204,480],[144,480],[180,480]][frame];
  ctx.save();
  ctx.translate(x,y);
  ctx.rotate(angle);
  ctx.scale(size,size);
  ctx.drawImage(ranger, (frame%3)*512, Math.floor(frame/3)*512, 512,512, -px,-py,512,512);
  ctx.restore();
}

function drawRanger(ctx: Context, e: DepthCombatEngine, elapsed: number) {
  const p = e.player;
  const enemy = e.enemies[0];
  if (p.state === 'MELEE_EXECUTION' && enemy) {
    const anim = getCombatAnimationState(e);
    const frame = anim.melee.phase < MELEE_CONTACT_PHASE ? 3 : anim.melee.pose > 0.98 ? 4 : 5;
    const contact = e.effects.find(fx => fx.type === 'ring' && fx.maxR === 220);
    const rect = e.screenRect(enemy);
    const x = contact?.x ?? rect.centerX;
    const y = contact?.y ?? rect.y + rect.h * 0.45;
    // The extended boot is 300px right and 330px above the support foot.
    const angle = Math.atan2(y - 514, 285) + Math.atan2(330, 300);
    const size = Math.hypot(285, y-514) / Math.hypot(300,330);
    pose(ctx, frame, x-285, 514, size, frame === 4 ? angle : 0);
    return;
  }
  const anim = getCombatAnimationState(e);
  const lift = anim.raise;
  const guarding = p.state === 'GUARDING' || (enemy?.state === 'STAGGER_PARRIED' && enemy.hitFlash > 0);
  const aiming = lift > 0.48 && !guarding;
  const recoil = anim.recoil;
  const walk = e.leftHeld !== e.rightHeld ? Math.sin(e.stride) : 0;
  const reload = anim.reload;
  const x = 183 - lift*44 + walk*5 - recoil*12 + anim.recoilYaw*240;
  const y = 239 + lift*102 + anim.breath*3 + 6*Math.abs(walk) + 35*reload - anim.recoilPitch*40;
  const size = 1.02 + lift*0.61 + recoil*0.02;
  const angle = -0.18*recoil + reload*0.24 + anim.recoilYaw*0.4;
  pose(ctx, guarding ? 2 : aiming ? 1 : 0, x,y,size,angle);
  if (aiming && elapsed < 0.06) {
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(angle);
    ctx.scale(size,size);
    ctx.translate(160,-31);
    ctx.fillStyle = '#ffae43';
    ctx.beginPath();
    for (let i=0; i<12; i++) {
      const r = i%2 ? 9 : 30;
      ctx.lineTo(r*Math.cos(i*Math.PI/6), r*Math.sin(i*Math.PI/6));
    }
    ctx.fill();
    ctx.fillStyle = '#fffee1';
    ctx.fillRect(-7,-7,18,14);
    ctx.restore();
  }
}
export function createForeground() {
  // Reuse a small grain tile so the texture costs one fill per frame.
  const tile = document.createElement('canvas');
  tile.width = tile.height = 96;
  const grain = tile.getContext('2d');
  if (grain) {
    for (let i = 0; i < 650; i++) {
      grain.fillStyle = i % 2 ? '#ffedcd0c' : '#0000001a';
      grain.fillRect(Math.floor(Math.random()*96), Math.floor(Math.random()*96), 2, 2);
    }
  }
  const pattern = grain?.createPattern(tile, 'repeat');
  let shots = 0;
  let hits = 0;
  let elapsed = 1;
  let impact: { x: number; y: number } | undefined;
  return (ctx: Context, e: DepthCombatEngine, dt: number) => {
    const enemy = e.enemies[0];
    elapsed += dt;
    if (shots !== e.stats.shotsFired) {
      shots = e.stats.shotsFired;
      elapsed = 0;
      const spark = e.effects.slice().reverse().find(fx => fx.type === 'spark');
      impact = e.stats.shotsHit > hits && spark?.x != null && spark.y != null
        ? { x: spark.x, y: spark.y } : undefined;
      hits = e.stats.shotsHit;
    }
    if (impact && elapsed < 0.22 && enemy?.hitFlash > 0) {
      ctx.save();
      ctx.globalAlpha = 1 - elapsed / 0.22;
      for (let i=0; i<17; i++) {
        ctx.fillStyle = i % 3 ? '#a41c10' : '#ed5839';
        const radius = (elapsed + 0.018) * (110 + i * 18);
        ctx.fillRect(impact.x + Math.cos(i*4)*radius, impact.y + Math.sin(i*4)*radius + elapsed**2*750, 3+i%5, 3);
      }
      ctx.restore();
    }
    if (pattern) {
      ctx.save();
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, 960, 580);
      ctx.restore();
    }
    if (enemy && e.tuning.showHitboxes) {
      const rect = e.screenRect(enemy);
      ctx.save();
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(rect.centerX - 10, rect.footY - 2, 20, 4);
      ctx.fillRect(rect.centerX - 2, rect.footY - 8, 4, 16);
      ctx.restore();
    }
    if (enemy && e.canParry(enemy) && e.player.knifeDurability > 0) {
      ctx.save();
      ctx.fillStyle = '#89f9f2';
      ctx.fillRect(403, 458, 154, 38);
      ctx.fillStyle = '#091818';
      ctx.font = 'bold 19px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('[ F ]  刀反', 480, 483);
      ctx.fillRect(409, 489, 142 * enemy.stateTimer / e.tuning.parryWindowSec, 3);
      ctx.restore();
    }
    drawRanger(ctx, e, elapsed);
  };
}
