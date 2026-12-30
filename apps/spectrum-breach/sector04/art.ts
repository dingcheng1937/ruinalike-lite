import type { DrillPresentation } from '../../../packages/modules/depth-combat/components/fps/drill-presentation';
import { SpriteAssetBank } from '../../../packages/modules/depth-combat/components/hud/fps-sprite-collider';
import { CEL } from '../../../packages/modules/depth-combat/components/fps/encounter-motion';
import { SPECTRUM_PROP_ART } from '../../../packages/modules/depth-combat/components/hud/combat-art/spectrum';
import { readCel, poses, sheets, transitions, type Actor } from './cels';
import wall from './art/surfaces.webp?url';
import infected from './art/infected.webp?url';
import hunter from './art/hunter.webp?url';
import thrower from './art/thrower.webp?url';
import extras from './art/special.webp?url';
import steps from './art/steps.webp?url';
import icons from './art/icons.webp?url';
import { sectorHud } from './hud';
import { splitHud } from './split-hud';

const surfaces: DrillPresentation['surfaces'] = {
  fog: [5, 24, 29],
  paint(c, part, images) {
    const tile = images.wall!;
    const size = c.canvas.width;
    const side = part === 'left' || part === 'right';
    const half = tile.naturalWidth / 2;
    const sx = side || part === 'floor' ? 0 : half;
    const sy = side || part === 'end' ? 0 : half;
    if (part === 'left') {
      c.translate(size, 0);
      c.scale(-1, 1);
    }
    c.drawImage(tile, sx + 2, sy + 2, half - 4, half - 4, 0, 0, size, size);
    if (part === 'floor') {
      // Two painted service lanes are stable in world space while the player strafes.
      c.fillStyle = '#ea9234a1';
      for (const x of [.17, .83]) c.fillRect(size * x, 0, size * .008, size);
    } else if (side) {
      const shade = c.createLinearGradient(0, 0, 0, size);
      shade.addColorStop(0, '#00111b60');
      shade.addColorStop(.44, '#00111b0c');
      shade.addColorStop(1, '#00070c8a');
      c.fillStyle = shade;
      c.fillRect(0, 0, size, size);
    }
  },
};

export async function loadSectorArt(split = false) {
  const background = new Image();
  background.src = wall;
  const special = new Image();
  special.src = extras;
  const motion = new Image();
  motion.src = steps;
  const belt = new Image();
  belt.src = icons;
  const sprites = new SpriteAssetBank();
  sprites.load({ default: infected, flyingAxe: SPECTRUM_PROP_ART.flyingAxe });
  const actors = { infected, hunter, thrower };
  const banks = (Object.keys(actors) as Actor[]).map(async id => {
    const bank = id === 'infected' ? sprites : new SpriteAssetBank();
    if (bank !== sprites) {
      bank.load({ default: actors[id] });
      sprites.variants.set(id, bank);
    }
    const image = bank.images.default!;
    await image.decode();
    return { id, bank, image };
  });
  const [ready] = await Promise.all([
    Promise.all(banks), background.decode(), special.decode(), motion.decode(), belt.decode(),
    sprites.images.flyingAxe!.decode(),
  ]);
  for (const { id, bank, image } of ready) {
    for (const [index, mark] of sheets[id].entries()) {
      const extra = index >= 10;
      const scale = !extra ? 1 : Math.min(350 / (mark[2] - mark[0]), 430 / (mark[3] - mark[1]));
      bank.cels.set(poses[index], readCel(id, extra ? special : image, mark, poses[index], scale));
    }
    for (const [pose, mark] of transitions[id]) {
      bank.cels.set(pose, readCel(id, motion, mark, pose, 430 / 407));
    }
    if (id === 'infected') {
      const forearm = sheets[id][poses.indexOf(CEL.hit)];
      for (const pose of [CEL.guard, CEL.parry]) bank.cels.set(pose, readCel(id, image, forearm, pose));
    }
  }
  return { sprites, textures: { wall: background }, surfaces, visorHud: split ? splitHud(belt) : sectorHud(belt) };
}
