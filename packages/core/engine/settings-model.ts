export type TypewriterSpeed = 'slow' | 'normal' | 'fast' | 'instant';
export type ToastDurationMs = 3000 | 4500 | 7000;
export type FontScale = 'compact' | 'normal' | 'large' | 'xlarge';
export type CombatInputScheme = 'mouse' | 'trackpad';

export interface PlayerSettings {
  typewriterSpeed: TypewriterSpeed;
  reduceEffects: boolean;
  toastDurationMs: ToastDurationMs;
  fontScale: FontScale;
  highContrast: boolean;
  colorBlindSafe: boolean;
  combatInputScheme: CombatInputScheme;
}

export const SETTINGS_STORAGE_KEY = 'ruinalike-lite:settings:v1';

export const DEFAULT_SETTINGS: PlayerSettings = {
  typewriterSpeed: 'normal',
  reduceEffects: false,
  toastDurationMs: 4500,
  fontScale: 'normal',
  highContrast: false,
  colorBlindSafe: false,
  combatInputScheme: 'mouse',
};

export function normalizePlayerSettings(raw: unknown): PlayerSettings {
    const parsed = (raw ?? {}) as Partial<PlayerSettings>;
    const speed =
      parsed.typewriterSpeed === 'slow' ||
      parsed.typewriterSpeed === 'normal' ||
      parsed.typewriterSpeed === 'fast' ||
      parsed.typewriterSpeed === 'instant'
        ? parsed.typewriterSpeed
        : DEFAULT_SETTINGS.typewriterSpeed;
    const reduceEffects =
      typeof parsed.reduceEffects === 'boolean'
        ? parsed.reduceEffects
        : DEFAULT_SETTINGS.reduceEffects;
    const toastDurationMs =
      parsed.toastDurationMs === 3000 ||
      parsed.toastDurationMs === 4500 ||
      parsed.toastDurationMs === 7000
        ? parsed.toastDurationMs
        : DEFAULT_SETTINGS.toastDurationMs;
    const fontScale: FontScale =
      parsed.fontScale === 'compact' || parsed.fontScale === 'xlarge' || parsed.fontScale === 'large' || parsed.fontScale === 'normal'
        ? parsed.fontScale
        : DEFAULT_SETTINGS.fontScale;
    const highContrast =
      typeof parsed.highContrast === 'boolean' ? parsed.highContrast : DEFAULT_SETTINGS.highContrast;
    const colorBlindSafe =
      typeof parsed.colorBlindSafe === 'boolean'
        ? parsed.colorBlindSafe
        : DEFAULT_SETTINGS.colorBlindSafe;
    const combatInputScheme: CombatInputScheme =
      parsed.combatInputScheme === 'trackpad' || parsed.combatInputScheme === 'mouse'
        ? parsed.combatInputScheme
        : DEFAULT_SETTINGS.combatInputScheme;
    return {
      typewriterSpeed: speed,
      reduceEffects,
      toastDurationMs,
      fontScale,
      highContrast,
      colorBlindSafe,
      combatInputScheme,
    };
}
