/**
 * Shared stamina-driven breathing and fatigue slowdown.
 * Pure logic only: camera breathing is a visual offset (never applied to hit-testing
 * cameras), and walk slowdown defaults to 1 so existing movement baselines are intact.
 */
export const FATIGUE_BREATH = {
  /** Stamina ratio at or below which heavy breathing and walk slowdown begin. */
  lowStaminaRatio: 0.25,
  /** Minimum walk-speed multiplier at zero stamina. */
  walkFloor: 0.85,
  /** Idle breath amplitude in virtual viewport pixels (visual only, never zoom). */
  calmAmpPx: 3,
  calmHz: 0.25,
  /** Additional breath amplitude and cadence layered on top when exhausted. */
  lowAmpPx: 9,
  lowHz: 0.45,
  /** Reduced-motion preference keeps a subtle cue without large camera travel. */
  reducedMotionScale: 0.25,
} as const;

export function fatigueIntensity(
  stamina: number,
  maxStamina: number,
  cfg: typeof FATIGUE_BREATH = FATIGUE_BREATH,
): number {
  if (maxStamina <= 0 || stamina >= maxStamina * cfg.lowStaminaRatio) return 0;
  return Math.max(0, Math.min(1, 1 - Math.max(0, stamina) / (maxStamina * cfg.lowStaminaRatio)));
}

export function fatigueWalkScale(
  stamina: number,
  maxStamina: number,
  cfg: typeof FATIGUE_BREATH = FATIGUE_BREATH,
): number {
  return 1 - (1 - cfg.walkFloor) * fatigueIntensity(stamina, maxStamina, cfg);
}

/**
 * Idle breathing is always present; exhaustion layers a deeper, faster component on top
 * with continuous phase (no jump when stamina crosses the threshold).
 */
export function cameraBreath(
  elapsedMs: number,
  stamina: number,
  maxStamina: number,
  reducedMotion = false,
  cfg: typeof FATIGUE_BREATH = FATIGUE_BREATH,
): { camY: number } {
  const t = Math.max(0, elapsedMs) / 1000;
  const tired = fatigueIntensity(stamina, maxStamina, cfg);
  const motionScale = reducedMotion ? cfg.reducedMotionScale : 1;
  const calm = Math.sin(t * cfg.calmHz * Math.PI * 2);
  const hard = Math.sin(t * cfg.lowHz * Math.PI * 2);
  const amp = cfg.calmAmpPx * motionScale + (cfg.lowAmpPx - cfg.calmAmpPx) * motionScale * tired;
  return { camY: calm * cfg.calmAmpPx * motionScale + hard * (amp - cfg.calmAmpPx * motionScale) };
}
