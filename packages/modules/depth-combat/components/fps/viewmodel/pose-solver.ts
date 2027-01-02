import { EXECUTION_CONTACT_MS } from '../../../engine/melee.ts';
import { clamp01, mix, smoothstep, type DynamicsOutput } from './springs.ts';
import type { ActiveViewmodelAction } from './state.ts';
import type { Anchor2D, HandDrawTransform, ViewmodelViewport } from './types.ts';

export interface DualPoseInput {
  vp: ViewmodelViewport;
  dyn: DynamicsOutput;
  action: ActiveViewmodelAction;
  interaction?: { kind: string; ms: number; duration: number; finishKind?: string };
  recoveryTotalMs: number;
  meleeContact?: 'enemy' | 'solid' | 'miss' | 'none';
  bladeHasTarget: boolean;
  rightHandEmpty: boolean;
  parry: boolean;
  defended: boolean;
  defenseAgeMs: number;
  blockActive: boolean;
  contactLocal?: Anchor2D;
}

export interface DualPoseResult {
  close: boolean;
  finish: boolean;
  lift: number;
  lower: number;
  gunOffsetX: number;
  gunOffsetY: number;
  knifeHide: number;
  knifeCel: 'fist' | 'stab' | 'knife';
  knifeTransform: HandDrawTransform;
  knifeLabel: string;
  extendKnifeCuff: boolean;
  reloadProgress: number;
}

/**
 * Pure mathematical pose solver for the dual-channel (left pistol + right knife) stance.
 * Produces deterministic logical-space transforms decoupled from Canvas rendering.
 */
export function solveDualStancePose(input: DualPoseInput): DualPoseResult {
  const { vp, dyn, action, interaction } = input;
  const close = interaction?.kind === 'kick' || interaction?.kind === 'finish';
  const finish = interaction?.kind === 'finish' && interaction.finishKind === 'knife';
  const after = finish && interaction ? interaction.ms - EXECUTION_CONTACT_MS.finish : -Infinity;
  const drive = smoothstep(1 + after / 160) * (1 - smoothstep((after - 55) / 245));
  const lift = close && interaction ? Math.sin((interaction.ms / interaction.duration) * Math.PI) : 0;
  const kick = finish ? 0 : lift;

  const swing = action.kind === 'swing';
  const wind = action.kind === 'windup';
  const stop = input.parry ? 60 : 28;
  const rebound = Math.sin(smoothstep((input.defenseAgeMs - stop) / (input.parry ? 170 : 140)) * Math.PI) * dyn.low;

  const lower =
    dyn.guardWeight * 100 + (swing || wind ? 68 : 0) + dyn.fatigue * 39 * (1 - dyn.adsWeight) + 110 * lift;

  const gunOffsetX = -lift * 103;
  const gunOffsetY = lower + dyn.breath + dyn.recoil;

  const reloadProgress = action.kind === 'reload' ? action.progress : 0;
  const knifeHide = smoothstep(reloadProgress / 0.12) * (1 - smoothstep((reloadProgress - 0.85) / 0.15));

  const rigid = swing && input.meleeContact === 'solid';
  const hit = swing && input.meleeContact === 'enemy';
  const hold = rigid ? 42 : hit ? 54 : 0;
  const elapsed = swing ? action.contactMs : 0;
  const out = finish
    ? drive
    : wind
      ? smoothstep(action.progress)
      : swing
        ? 1 - smoothstep((elapsed - hold) / Math.max(1, input.recoveryTotalMs - hold))
        : 0;
  const missed = swing && input.meleeContact === 'miss';
  const short = missed || (wind && !input.bladeHasTarget);
  const bare = !finish && !swing && input.rightHandEmpty;
  const stab = out > 0.62;
  const knifeCel: 'fist' | 'stab' | 'knife' = bare ? 'fist' : stab ? 'stab' : 'knife';
  const scale = mix(0.72, 0.92, dyn.guardWeight) + out * (finish ? 0.31 : 0.08);
  const poised = dyn.readyWeight * (1 - out) * (1 - dyn.adsWeight);
  const angle =
    mix(0.055 - out * 0.29 - poised * 0.18, -0.71, dyn.guardWeight) + rebound * (input.parry ? -0.17 : 0.16);

  let x = mix(388 + dyn.adsWeight * 37 - out * 258 - poised * 25, 210, dyn.guardWeight);
  let y = mix(582 + dyn.breath + dyn.adsWeight * 44 - out * 135 - poised * 37, 522, dyn.guardWeight);
  x += 110 * kick;
  y +=
    430 * knifeHide +
    dyn.fatigue * 48 * (1 - dyn.guardWeight) +
    rebound * (input.parry ? -60 : 58) +
    117 * kick;

  if (finish) {
    x += 112 * lift * (1 - drive);
    y -= 82 * lift * (1 - drive);
  }
  if (stab && !input.blockActive) {
    // Painted tip (142, 86) relative to the extended forearm's grip.
    const t = smoothstep((out - 0.62) / 0.38);
    const bounce = rigid ? 54 * Math.sin(Math.PI * smoothstep((elapsed - hold) / 135)) : 0;
    x = mix(x, 162 * scale * Math.cos(angle) - 173 * scale * Math.sin(angle), t) + bounce;
    y =
      mix(y, (vp.height / 2 - vp.top) / vp.unit + scale * (162 * Math.sin(angle) + 173 * Math.cos(angle)), t) +
      bounce * 0.72;
  }
  if (short) {
    x += out * 206;
    y += out * 116;
  }
  if (input.blockActive && input.contactLocal) {
    // Registered mid-edge of tools.webp relative to the wrist pivot.
    const t = 1 - smoothstep((input.defenseAgeMs - stop) / 75);
    const dx = scale * (-78 * Math.cos(angle) + 216 * Math.sin(angle));
    const dy = scale * (-78 * Math.sin(angle) - 216 * Math.cos(angle));
    x = mix(x, input.contactLocal.x - dx, t);
    y = mix(y, input.contactLocal.y - dy, t);
  }

  const knifeLabel =
    knifeHide >= 1
      ? 'ready'
      : bare
        ? 'empty'
        : input.blockActive
          ? input.parry && input.defended
            ? 'parry'
            : 'guard'
          : swing
            ? input.meleeContact ?? 'swing'
            : wind
              ? 'thrust'
              : 'ready';

  return {
    close,
    finish,
    lift,
    lower,
    gunOffsetX,
    gunOffsetY,
    knifeHide,
    knifeCel,
    knifeTransform: { x, y, scale, angle, visible: knifeHide < 1 },
    knifeLabel,
    extendKnifeCuff: knifeCel === 'knife' && dyn.guardWeight > 0.2,
    reloadProgress,
  };
}

export interface SingleViewportOffsetInput {
  width: number;
  height: number;
  nowMs: number;
  adsProgress: number;
  moving: boolean;
  reducedMotion: boolean;
  hurtTimer: number;
  hurtSide?: string;
  switchLowered: number;
  kickTimer: number;
  fatigue: number;
}

export interface SingleViewportOffset {
  unit: number;
  x: number;
  y: number;
}

/**
 * Pure screen-space viewport offset for single/two-handed painted weapon rigs.
 */
export function solveSingleViewportOffset(input: SingleViewportOffsetInput): SingleViewportOffset {
  const unit = Math.min(input.height / 720, input.width / 1050);
  const still = 1 - smoothstep(input.adsProgress);
  const bob = input.reducedMotion
    ? 0
    : still * (Math.sin(input.nowMs * 0.003) * 3 + (input.moving ? Math.sin(input.nowMs * 0.017) * 5 : 0));
  const sway = input.reducedMotion
    ? 0
    : still * (Math.cos(input.nowMs * 0.002) * 2 + (input.moving ? Math.sin(input.nowMs * 0.0085) * 7 : 0));
  const hurt = !input.reducedMotion && input.hurtTimer > 0 ? Math.sin(clamp01(input.hurtTimer / 0.32) * Math.PI) : 0;
  const lower = smoothstep(input.switchLowered) * 400;
  const kick = Math.sin(clamp01(input.kickTimer / 0.28) * Math.PI);
  const x = input.width / 2 + unit * (sway + hurt * (input.hurtSide === 'left' ? 36 : -36));
  const y = input.height - unit * 720 + unit * (bob + hurt * 51 + lower + kick * 112 + input.fatigue * 38);
  return { unit, x, y };
}
