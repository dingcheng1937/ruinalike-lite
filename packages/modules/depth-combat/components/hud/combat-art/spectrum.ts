import { ITEM_ART, resolveItemArt } from './items';

import handsScifi from './spectrum/hands_scifi.webp?url';
import handsArcane from './spectrum/hands_arcane.webp?url';
import meleeArm from './spectrum/melee/arm.webp?url';
import meleeFingers from './spectrum/melee/fingers.webp?url';
import knife from './spectrum/melee/knife.webp?url';
import axe from './spectrum/melee/axe.webp?url';
import pipe from './spectrum/melee/pipe.webp?url';
import latcherSheet from './spectrum/latcher_sheet_5poses.webp?url';

import barrelExplosive from './spectrum/props/barrel_explosive.webp?url';
import electricBox from './spectrum/props/electric_box.webp?url';
import flyingAxe from './spectrum/props/flying_axe.webp?url';

import routeArmory from './spectrum/routes/armory.webp?url';
import routeArcane from './spectrum/routes/arcane.webp?url';
import routeSafehouse from './spectrum/routes/safehouse.webp?url';

import x09Railgun from './spectrum/items/x09_railgun.webp?url';
import heliosLaser from './spectrum/items/helios_laser.webp?url';
import vectorSmg from './spectrum/items/vector_smg.webp?url';
import m24Sniper from './spectrum/items/m24_sniper.webp?url';
import m79Launcher from './spectrum/items/m79_launcher.webp?url';
import fireTome from './spectrum/items/fire_tome.webp?url';
import frostPrism from './spectrum/items/frost_prism.webp?url';
import stormStaff from './spectrum/items/storm_staff.webp?url';
import astralWand from './spectrum/items/astral_wand.webp?url';
import ammoAp from './spectrum/items/ammo_ap.webp?url';
import superconductorCoil from './spectrum/items/superconductor_coil.webp?url';
import staggerMuzzle from './spectrum/items/stagger_muzzle.webp?url';
import durableGrip from './spectrum/items/durable_grip.webp?url';
import fluxCore from './spectrum/items/flux_core.webp?url';
import precisionParts from './spectrum/items/precision_parts.webp?url';
import frostMag from './spectrum/items/frost_mag.webp?url';
import fluxConduit from './spectrum/items/flux_conduit.webp?url';

/**
 * Isolated full-spectrum art pack for /fps-run & /re4-arena.
 * NEVER imported by HudView.vue or main story bundles so release packages stay zero-bloat.
 */
export const SPECTRUM_HANDS_ART = {
  scifi: handsScifi,
  arcane: handsArcane,
} as const;

export const SPECTRUM_MELEE_ART = { meleeArm, meleeFingers, knife, axe, pipe } as const;

export const SPECTRUM_ENEMY_ART = {
  latcher: latcherSheet,
} as const;

export const SPECTRUM_PROP_ART = {
  barrel: barrelExplosive,
  electricBox,
  flyingAxe,
} as const;

export const SPECTRUM_ROUTE_ART = {
  armory: routeArmory,
  arcane: routeArcane,
  safehouse: routeSafehouse,
} as const;

const SPECTRUM_ITEM_BY_ID: Record<string, string> = {
  sls_pistol: ITEM_ART.pistol,
  m870_shotgun: ITEM_ART.shotgun,
  combat_knife: ITEM_ART.knife,
  flare: ITEM_ART.flashbang,
  vector_smg: vectorSmg,
  m24_sniper: m24Sniper,
  m79_launcher: m79Launcher,
  x09_railgun: x09Railgun,
  helios_laser: heliosLaser,
  fire_tome: fireTome,
  frost_prism: frostPrism,
  storm_staff: stormStaff,
  astral_wand: astralWand,
  pistol_round: ITEM_ART.ammo9mm,
  shell_round: ITEM_ART.ammo12g,
  heavy_round: ammoAp,
  laser_sight: ITEM_ART.laserSight,
  speed_loader: ITEM_ART.speedLoader,
  shotgun_choke: ITEM_ART.shotgunChoke,
  precision_core: ITEM_ART.laserSight,
  stagger_muzzle: staggerMuzzle,
  disrupt_core: ITEM_ART.shieldCore,
  superconductor_coil: superconductorCoil,
  durable_grip: durableGrip,
  one_shot_shield: ITEM_ART.shieldCore,
  frost_mag: frostMag,
  flux_conduit: fluxConduit,
  green_herb: ITEM_ART.herbGreen,
  red_herb: ITEM_ART.herbRed,
  mixed_herb: ITEM_ART.herbMixed,
  flux_core: fluxCore,
  precision_parts: precisionParts,
  spray: ITEM_ART.spray,
  m14_dmr: m24Sniper,
  tesla_projector: x09Railgun,
  void_lance: stormStaff,
  cryo_catalyst: frostMag,
  arc_relay: fluxConduit,
  gunsmith_kit: precisionParts,
  cryo_lens: frostPrism,
  chain_capacitor: superconductorCoil,
  void_lens: astralWand,
  blood_pact_grip: durableGrip,
  thermal_vent: heliosLaser,
};

/** Quadrant map for first-person photorealistic 2x2 weapon hand sheets. */
export const SPECTRUM_HAND_QUAD: Record<string, { sheet: 'scifi' | 'arcane'; qx: 0 | 1; qy: 0 | 1 }> = {
  x09_railgun: { sheet: 'scifi', qx: 0, qy: 0 },
  x09: { sheet: 'scifi', qx: 0, qy: 0 },
  tesla_projector: { sheet: 'scifi', qx: 0, qy: 0 },
  helios_laser: { sheet: 'scifi', qx: 1, qy: 0 },
  helios: { sheet: 'scifi', qx: 1, qy: 0 },
  vector_smg: { sheet: 'scifi', qx: 0, qy: 1 },
  m79_launcher: { sheet: 'scifi', qx: 1, qy: 1 },
  fire_tome: { sheet: 'arcane', qx: 0, qy: 0 },
  frost_prism: { sheet: 'arcane', qx: 1, qy: 0 },
  storm_staff: { sheet: 'arcane', qx: 0, qy: 1 },
  void_lance: { sheet: 'arcane', qx: 0, qy: 1 },
  astral_wand: { sheet: 'arcane', qx: 1, qy: 1 },
};

const pipeIcon = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 64">
  <defs><linearGradient id="steel" x2="0" y2="1"><stop stop-color="#28373f"/><stop offset=".27" stop-color="#edf6f3"/><stop offset=".48" stop-color="#7b949f"/><stop offset="1" stop-color="#172631"/></linearGradient></defs>
  <g transform="rotate(-9 105 32)" fill="url(#steel)" stroke="#18232b" stroke-width="2"><rect x="9" y="22" width="189" height="20" rx="5"/>
  <rect x="170" y="18" width="30" height="28" rx="4"/><rect x="15" y="21" width="66" height="22" rx="3" fill="#41332d"/>
  <path d="M22 43l6-22m4 22l6-22m4 22l6-22m4 22l6-22m4 22l6-22m4 22l6-22" stroke="#94664e" stroke-width="4"/></g></svg>`);

const lootSvgIcons: Record<string, string> = {
  sealed_isotope:
    'data:image/svg+xml,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f59e0b"/><stop offset="1" stop-color="#78350f"/></linearGradient></defs><rect x="14" y="10" width="68" height="76" rx="10" fill="#1e293b" stroke="#fbbf24" stroke-width="3"/><rect x="24" y="22" width="48" height="52" rx="6" fill="url(#g)" opacity=".9"/><circle cx="48" cy="48" r="14" fill="#0f172a" stroke="#fde68a" stroke-width="2.5"/><circle cx="48" cy="48" r="5" fill="#fef08a"/></svg>`,
    ),
  blackbox_recorder:
    'data:image/svg+xml,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 64"><rect x="8" y="10" width="164" height="44" rx="6" fill="#7c2d12" stroke="#fb923c" stroke-width="3"/><path d="M24 10v44M52 10v44M128 10v44M156 10v44" stroke="#fed7aa" stroke-width="3" opacity=".6"/><rect x="64" y="20" width="52" height="24" rx="3" fill="#0f172a" stroke="#fdba74" stroke-width="2"/><circle cx="78" cy="32" r="5" fill="#ef4444"/><path d="M90 32h18" stroke="#38bdf8" stroke-width="3"/></svg>`,
    ),
  crystalline_sample:
    'data:image/svg+xml,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><polygon points="30,12 52,24 46,78 18,74 14,38" fill="#0284c7" stroke="#bae6fd" stroke-width="2.5"/><polygon points="50,36 82,42 78,82 42,80" fill="#38bdf8" stroke="#e0f2fe" stroke-width="2.5"/><polygon points="38,26 64,18 66,58 40,62" fill="#7dd3fc" opacity=".85"/></svg>`,
    ),
  encrypted_drive:
    'data:image/svg+xml,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 120"><rect x="12" y="10" width="40" height="100" rx="6" fill="#0f172a" stroke="#34d399" stroke-width="3"/><rect x="20" y="20" width="24" height="16" rx="2" fill="#1e293b" stroke="#6ee7b7" stroke-width="2"/><path d="M20 50h24M20 62h18M20 74h24" stroke="#34d399" stroke-width="3" stroke-linecap="round"/><circle cx="32" cy="94" r="6" fill="#10b981"/></svg>`,
    ),
};

export function resolveSpectrumItemArt(itemId: string, fallbackName = ''): string {
  if (itemId === 'hand_axe') return flyingAxe;
  if (itemId === 'steel_pipe') return pipeIcon;
  if (lootSvgIcons[itemId]) return lootSvgIcons[itemId];
  return SPECTRUM_ITEM_BY_ID[itemId] ?? resolveItemArt(fallbackName || itemId);
}
