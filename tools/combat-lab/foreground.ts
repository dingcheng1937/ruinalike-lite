import type { DepthCombatEngine } from '@modules/depth-combat/engine/combat-engine';

type Context = CanvasRenderingContext2D;

function pistol(ctx: Context, flash: boolean) {
  function face(color: string, ...points: number[]) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    ctx.closePath();
    ctx.fill();
  }
  if (flash) {
    face('#ffa22f', -92,-65, -10,-29, 4,-95, 14,-24, 72,-42, 21,4, -47,46, -23,3);
    face('#fff8cb', -52,-43, 0,-14, 5,-56, 21,5, -20,24);
  }
  // Wrist, glove and the overlapping plates of the slide.
  face('#100f10', 44,79, 103,56, 270,170, 264,260, 55,240, 14,133);
  face('#48372c', 23,69, 65,47, 136,87, 157,141, 111,166, 53,148);
  face('#272321', 100,151, 151,101, 223,162, 177,218);
  face('#090b0c', -13,-3, 19,-8, 129,46, 135,112, 103,122, 125,184, 60,175, 36,93, -16,33);
  face('#333638', -13,0, 53,58, 55,95, -13,29);
  face(flash ? '#efca92' : '#797b73', -13,-3, 18,-7, 124,44, 55,58);
  face('#444848', -5,-2, 16,-4, 105,43, 62,50);
  face('#16181a', 56,59, 125,46, 129,101, 62,110);
  face('#535756', 67,68, 115,59, 115,94, 71,100);
  face('#242728', 70,71, 111,63, 112,91, 74,96);
  face('#111315', 51,56, 51,38, 67,35, 70,43, 86,40, 87,31, 105,29, 109,47);
  for (const [x,y] of [[3,-10],[59,40],[94,34]]) {
    ctx.fillStyle = '#131618';
    ctx.fillRect(x-3,y-3,10,11);
    ctx.fillStyle = '#e1c78b';
    ctx.fillRect(x,y,4,4);
  }
  for (let i=0; i<6; i++) face('#16181a', 17+i*6,30+i*5, 20+i*6,32+i*5, 24+i*6,59+i*5, 21+i*6,57+i*5);
  face('#604839', 13,85, 33,77, 74,117, 84,171, 44,163, 21,127);
  face('#302622', 14,93, 37,114, 57,124, 73,169, 43,157);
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
    if (enemy?.state === 'PARRY_WINDOW') {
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
    if (['GUARDING', 'MELEE_EXECUTION'].includes(e.player.state)) return;
    const kick = Math.max(0, 1 - elapsed / 0.24) ** 2;
    ctx.save();
    ctx.translate(668 + 3*Math.sin(e.time*2), 356 + 5*Math.cos(e.time*2) - kick*25 +
      (e.player.state === 'RELOADING' ? 125 : 0));
    ctx.rotate(-kick * 0.18);
    pistol(ctx, elapsed < 0.06);
    ctx.restore();
  };
}
