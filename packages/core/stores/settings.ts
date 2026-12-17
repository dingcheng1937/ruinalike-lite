import { computed, ref, watch } from 'vue';
import { defineStore } from 'pinia';

import {
  DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY, normalizePlayerSettings,
  type PlayerSettings, type FontScale, type CombatInputScheme, type ToastDurationMs, type TypewriterSpeed,
} from '../engine/settings-model';
export * from '../engine/settings-model';

function loadSavedSettings(): PlayerSettings {
  try {
    return normalizePlayerSettings(JSON.parse(window.localStorage.getItem(SETTINGS_STORAGE_KEY) ?? '{}'));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export const useSettingsStore = defineStore('settings', () => {
  const initial = loadSavedSettings();
  const typewriterSpeed = ref<TypewriterSpeed>(initial.typewriterSpeed);
  const reduceEffects = ref<boolean>(initial.reduceEffects);
  const toastDurationMs = ref<ToastDurationMs>(initial.toastDurationMs);
  const fontScale = ref<FontScale>(initial.fontScale);
  const highContrast = ref<boolean>(initial.highContrast);
  const colorBlindSafe = ref<boolean>(initial.colorBlindSafe);
  const combatInputScheme = ref<CombatInputScheme>(initial.combatInputScheme);

  const charIntervalMs = computed<number>(() => {
    switch (typewriterSpeed.value) {
      case 'slow':
        return 36;
      case 'fast':
        return 10;
      case 'instant':
        return 0;
      default:
        return 22;
    }
  });

  const effectiveReducedMotion = computed<boolean>(() => {
    if (reduceEffects.value) return true;
    if (typeof window === 'undefined') return false;
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  });

  function persist() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      const payload: PlayerSettings = {
        typewriterSpeed: typewriterSpeed.value,
        reduceEffects: reduceEffects.value,
        toastDurationMs: toastDurationMs.value,
        fontScale: fontScale.value,
        highContrast: highContrast.value,
        colorBlindSafe: colorBlindSafe.value,
        combatInputScheme: combatInputScheme.value,
      };
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      /* ignore storage quota or privacy restrictions */
    }
  }

  function resetDefaults() {
    typewriterSpeed.value = DEFAULT_SETTINGS.typewriterSpeed;
    reduceEffects.value = DEFAULT_SETTINGS.reduceEffects;
    toastDurationMs.value = DEFAULT_SETTINGS.toastDurationMs;
    fontScale.value = DEFAULT_SETTINGS.fontScale;
    highContrast.value = DEFAULT_SETTINGS.highContrast;
    colorBlindSafe.value = DEFAULT_SETTINGS.colorBlindSafe;
    combatInputScheme.value = DEFAULT_SETTINGS.combatInputScheme;
  }

  watch(
    [typewriterSpeed, reduceEffects, toastDurationMs, fontScale, highContrast, colorBlindSafe, combatInputScheme],
    persist,
  );

  return {
    typewriterSpeed,
    reduceEffects,
    toastDurationMs,
    fontScale,
    highContrast,
    colorBlindSafe,
    combatInputScheme,
    charIntervalMs,
    effectiveReducedMotion,
    resetDefaults,
  };
});
