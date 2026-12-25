import type { DrillPresentation } from '../../../packages/modules/depth-combat/components/fps/drill-presentation';
import { SpriteAssetBank } from '../../../packages/modules/depth-combat/components/hud/fps-sprite-collider';
import { SPECTRUM_MELEE_ART, SPECTRUM_PROP_ART } from '../../../packages/modules/depth-combat/components/hud/combat-art/spectrum';
import { ENEMY_SPECS } from '../../../packages/modules/depth-combat/engine/fps-arena-types';
import { CORRIDOR_ROOMS } from '../../../packages/combat-core/corridor-rooms';
import wall from './art/wall.webp?url';
import hook from './art/hook.webp?url';
import flag from './art/flag.webp?url';
import bell from './art/bell.webp?url';
import axe from './art/axe.webp?url';

const surfaces: DrillPresentation['surfaces'] = {
  fog: [251, 240, 223],
  paint(ctx, part, images) {
    // Baked once in the shared texture pyramid. Strokes stay fixed in world space.
    const size = ctx.canvas.width;
    ctx.scale(size / 1024, size / 1024);
    const paper = '#f8ebd8';
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, 1024, 1024);
    const source = images.wall!;
    if (part === 'floor') {
      ctx.strokeStyle = '#77614b55';
      ctx.lineWidth = 3;
      for (let i = 0; i < 1024; i += 256) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + 1, 1024);
        ctx.moveTo(0, i);
        ctx.lineTo(1024, i - 2);
        ctx.stroke();
      }
      const wash = ctx.createLinearGradient(0, 0, 1024, 0);
      wash.addColorStop(0, '#533d3077');
      wash.addColorStop(.24, '#85705a0d');
      wash.addColorStop(.76, '#85705a0d');
      wash.addColorStop(1, '#533d3077');
      ctx.fillStyle = wash;
      ctx.fillRect(0,0,1024,1024);
      // A broken trail in the wash makes forward movement legible at 180p.
      ctx.fillStyle = '#65413138';
      for (let i = 0; i < 8; i++) {
        ctx.save();
        ctx.translate(631 + 36 * Math.sin(i * .75) + (i % 2) * 42, 86 + i * 123);
        ctx.rotate(.16 * Math.cos(i) - .08);
        ctx.beginPath();
        ctx.ellipse(0, 0, 9, 16, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(-7, 19, 14, 9);
        ctx.restore();
      }
      ctx.globalAlpha = .11;
      ctx.drawImage(source, 0, 0, source.width, 110, 0, 0, 1024, 155);
      ctx.translate(1024,1024);
      ctx.rotate(Math.PI);
      ctx.drawImage(source, 0, 0, source.width, 110, 0, 0, 1024, 155);
    } else if (part === 'ceiling') {
      ctx.fillStyle = '#5d534a';
      ctx.fillRect(0,0,1024,1024);
      for (let i=0; i<2; i++) {
        ctx.drawImage(source,0,0,source.width,102,0,0,1024,512);
        ctx.translate(0,1024);
        ctx.scale(1,-1);
      }
    } else {
      if (part === 'right') {
        ctx.translate(1024,0);
        ctx.scale(-1,1);
      }
      if (part === 'end') {
        ctx.drawImage(source,0,0,1024,1024);
      } else {
        // The wheel hub sits on the seam. Reflect its other half into the next bay.
        ctx.drawImage(source,14,0,498,512,0,0,800,1024);
        ctx.translate(1024,0);
        ctx.scale(-1,1);
        ctx.drawImage(source,14,0,140,512,0,0,224,1024);
      }
    }
  },
};

export async function pumpRoom(): Promise<DrillPresentation> {
  const background = new Image();
  background.src = wall;
  const sprites = new SpriteAssetBank();
  sprites.load({ ...SPECTRUM_MELEE_ART, axe, default: hook, brute: bell,
    flyingAxe: SPECTRUM_PROP_ART.flyingAxe });
  const signal = new SpriteAssetBank();
  signal.load({ default: flag });
  sprites.variants.set(ENEMY_SPECS.thrower.id, signal);
  await Promise.all([background, ...Object.values(sprites.images), ...Object.values(signal.images)]
    .map(image => image.decode()));
  return {
    preset: 'melee', restX: 474, textures: { wall: background }, surfaces, sprites,
    room: { ...CORRIDOR_ROOMS.sealed_room, halfWidth: 3.6, backwardLimit: -4,
      ceilingH: 3.45, forwardWall: 11, covers: [] },
    wave: {
      key: 'ink', label: '倒海 · 泵房', desc: '清场后向前越线', room: 'corridor',
      enemies: [
        {spec: ENEMY_SPECS.thrower, distance: 8.4},
        {spec: {...ENEMY_SPECS.brute, hidden:false}, distance: 5.8},
        {spec: ENEMY_SPECS.infected, distance: 4.3},
      ],
    },
  };
}
