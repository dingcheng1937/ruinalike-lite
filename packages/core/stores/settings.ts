import { computed, ref, watch } from 'vue';
import { defineStore } from 'pinia';

export type TypewriterSpeed = 'slow' | 'normal' | 'fast' | 'instant';
export type ToastDurationMs = 3000 | 4500 | 7000;

export interface PlayerSettings {
  typewriterSpeed: TypewriterSpeed;
  reduceEffects: boolean;
  toastDurationMs: ToastDurationMs;
}

export const SETTINGS_STORAGE_KEY = 'ruinalike-lite:settings:v1';

const DEFAULT_SETTINGS: PlayerSettings = {
  typewriterSpeed: 'normal',
  reduceEffects: false,
  toastDurationMs: 4500,
};

function loadSavedSettings(): PlayerSettings {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_SETTINGS };
    }
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<PlayerSettings>;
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
    return { typewriterSpeed: speed, reduceEffects, toastDurationMs };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export const useSettingsStore = defineStore('settings', () => {
  const initial = loadSavedSettings();
  const typewriterSpeed = ref<TypewriterSpeed>(initial.typewriterSpeed);
  const reduceEffects = ref<boolean>(initial.reduceEffects);
  const toastDurationMs = ref<ToastDurationMs>(initial.toastDurationMs);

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
  }

  watch([typewriterSpeed, reduceEffects, toastDurationMs], persist);

  return {
    typewriterSpeed,
    reduceEffects,
    toastDurationMs,
    charIntervalMs,
    effectiveReducedMotion,
    resetDefaults,
  };
});
