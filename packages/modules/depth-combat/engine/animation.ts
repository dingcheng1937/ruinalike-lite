import type { DepthCombatEngine } from './combat-engine.ts';
import {
  CONTACT_PHASE,
  meleeContactReached,
  meleeSwingPose,
  phase,
} from './attack-motion.ts';
import { MELEE_SPEC } from './config.ts';

export interface CombatAnimationState {
  raise: number;
  recoil: number;
  recoilYaw: number;
  recoilPitch: number;
  breath: number;
  reload: number;
  melee: { phase: number; pose: number; contact: boolean };
  enemyAttack: { state: string; phase: number; contact: boolean } | null;
  shoulderOccluded: boolean;
}

export function isShoulderOccluded(engine: DepthCombatEngine): boolean {
  const shoulderX = 480 + (-engine.shoulder + engine.dodgeTime * engine.dashDirection * 0.32) * 235;
  return engine.enemies.some((enemy) => {
    if (enemy.state === 'DEAD') return false;
    const rect = engine.screenRect(enemy);
    return Math.abs(rect.centerX - shoulderX) < rect.w / 2 + 78 && rect.footY > 285;
  });
}

export function getReloadPose(engine: DepthCombatEngine): number {
  const p = engine.player;
  if (p.state !== 'RELOADING') return 0;
  const duration = engine.getActiveWeaponSpec().reloadTime;
  const progress = Math.min(1, Math.max(0, 1 - p.stateTimer / Math.max(0.01, duration)));
  return Math.sin(Math.PI * progress);
}

export function getCombatAnimationState(engine: DepthCombatEngine): CombatAnimationState {
  const view = engine.aimView;
  const elapsed = pElapsed(engine);
  const activeEnemy = engine.enemies.find((enemy) =>
    ['WINDUP', 'PARRY_WINDOW', 'ATTACK_ACTIVE', 'ATTACK_RECOVERY'].includes(enemy.state),
  );
  const arch = activeEnemy ? engine.getArchetype(activeEnemy.archetypeId) : null;
  const attackState = activeEnemy?.state ?? '';
  const attackPhase = arch && activeEnemy
    ? phase(activeEnemy.stateTimer, attackState === 'ATTACK_ACTIVE'
        ? arch.activeDuration
        : attackState === 'ATTACK_RECOVERY'
          ? arch.recoveryDuration
          : attackState === 'PARRY_WINDOW'
            ? engine.tuning.parryWindowSec
            : activeEnemy.windupTotal || arch.windupDuration)
    : 0;

  return {
    raise: view?.raised ?? 0,
    recoil: view ? Math.min(1, Math.abs(view.recoilPitch) / 0.16) : 0,
    recoilYaw: view?.recoilYaw ?? 0,
    recoilPitch: view?.recoilPitch ?? 0,
    breath: view?.breath ?? 0,
    reload: getReloadPose(engine),
    melee: {
      phase: Math.min(1, elapsed / MELEE_SPEC.duration),
      pose: meleeSwingPose(elapsed, MELEE_SPEC.duration),
      contact: meleeContactReached(elapsed, MELEE_SPEC.duration),
    },
    enemyAttack: activeEnemy && arch
      ? { state: attackState, phase: attackPhase, contact: attackState === 'ATTACK_ACTIVE' && attackPhase >= CONTACT_PHASE }
      : null,
    shoulderOccluded: isShoulderOccluded(engine),
  };
}

function pElapsed(engine: DepthCombatEngine): number {
  if (engine.player.state !== 'MELEE_EXECUTION') return 0;
  return MELEE_SPEC.duration - engine.player.stateTimer;
}
