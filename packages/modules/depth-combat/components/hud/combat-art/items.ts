import pistol from './items/pistol.webp?url';
import shotgun from './items/shotgun.webp?url';
import knife from './items/knife.webp?url';
import bladeSpare from './items/blade_spare.webp?url';
import flashbang from './items/flashbang.webp?url';
import medkit from './items/medkit.webp?url';
import spray from './items/spray.webp?url';
import herbGreen from './items/herb_green.webp?url';
import herbRed from './items/herb_red.webp?url';
import herbMixed from './items/herb_mixed.webp?url';
import shieldCore from './items/shield_core.webp?url';
import laserSight from './items/laser_sight.webp?url';
import shotgunChoke from './items/shotgun_choke.webp?url';
import speedLoader from './items/speed_loader.webp?url';
import intel from './items/intel.webp?url';
import ammo9mm from './items/ammo_9mm.webp?url';
import ammo12g from './items/ammo_12g.webp?url';
import foamBg from './items/foam_bg.webp?url';

export const FOAM_BG = foamBg;

export const ITEM_ART = {
  pistol,
  shotgun,
  knife,
  bladeSpare,
  flashbang,
  medkit,
  spray,
  herbGreen,
  herbRed,
  herbMixed,
  shieldCore,
  laserSight,
  shotgunChoke,
  speedLoader,
  intel,
  ammo9mm,
  ammo12g,
} as const;

export function resolveItemArt(name: string, durability?: number): string {
  const n = name.toLowerCase();
  // Specific attachments & ammo first so compound names never collide with base weapons
  if (/收束|choke/.test(n)) return ITEM_ART.shotgunChoke;
  if (/精准机芯|激光|瞄具|laser/.test(n)) return ITEM_ART.laserSight;
  if (/装弹|loader/.test(n)) return ITEM_ART.speedLoader;
  if (/护盾|机芯|ward|core|护腕|bracer/.test(n)) return ITEM_ART.shieldCore;
  if (/12g|^霰弹$|霰弹弹|弹盒|shell/.test(n)) return ITEM_ART.ammo12g;
  if (/9mm|手枪弹|弹药|弹匣|ammo/.test(n)) return ITEM_ART.ammo9mm;
  // Weapons
  if (/霰弹|shotgun|m870/.test(n)) return ITEM_ART.shotgun;
  if (/手枪|银鹰|pistol|sls/.test(n)) return ITEM_ART.pistol;
  // Blades
  if (/备用刀|匕首|dagger/.test(n)) return ITEM_ART.bladeSpare;
  if (/刀|knife|blade/.test(n) || durability !== undefined) return ITEM_ART.knife;
  // Medical
  if (/混合|mixed/.test(n)) return ITEM_ART.herbMixed;
  if (/红.*草药|red.*herb/.test(n)) return ITEM_ART.herbRed;
  if (/绿.*草药|草药|herb/.test(n)) return ITEM_ART.herbGreen;
  if (/喷雾|spray/.test(n)) return ITEM_ART.spray;
  if (/急救|药|med/.test(n)) return ITEM_ART.medkit;
  // Tactical
  if (/闪光|flash|flare/.test(n)) return ITEM_ART.flashbang;
  if (/情报|intel|notes|档案/.test(n)) return ITEM_ART.intel;
  return ITEM_ART.intel;
}
