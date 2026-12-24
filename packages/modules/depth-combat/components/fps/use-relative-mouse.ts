import { computed, onBeforeUnmount, onMounted, ref, type Ref } from 'vue';

/** Pointer capture belongs to this combat stage, never to menus or other games. */
export function useRelativeMouse(
  stage: Ref<HTMLElement | null>,
  enabled: boolean,
  releaseInputs: () => void,
) {
  const mode = ref<'idle' | 'requesting' | 'locked' | 'failed' | 'windowed'>('idle');
  const waiting = computed(() => enabled && mode.value !== 'locked' && mode.value !== 'windowed');
  const ownsLock = () => !!stage.value && document.pointerLockElement === stage.value;

  function release() {
    if (!enabled) return;
    mode.value = 'idle';
    if (ownsLock()) document.exitPointerLock();
  }

  function changed() {
    if (ownsLock()) {
      if (mode.value === 'requesting') mode.value = 'locked';
      else if (mode.value !== 'locked') document.exitPointerLock();
    } else if (mode.value === 'locked') {
      mode.value = 'idle';
      releaseInputs();
    }
  }

  function failed() {
    if (mode.value === 'requesting') mode.value = 'failed';
  }

  async function capture() {
    if (!enabled || !stage.value || mode.value === 'requesting') return;
    mode.value = 'requesting';
    try {
      await stage.value.requestPointerLock();
    } catch {
      failed();
    }
  }

  function leaveWindow() {
    if (mode.value === 'windowed') {
      release();
      releaseInputs();
    }
  }

  if (enabled) {
    onMounted(() => {
      document.addEventListener('pointerlockchange', changed);
      document.addEventListener('pointerlockerror', failed);
      window.addEventListener('blur', release);
    });
    onBeforeUnmount(() => {
      release();
      document.removeEventListener('pointerlockchange', changed);
      document.removeEventListener('pointerlockerror', failed);
      window.removeEventListener('blur', release);
    });
  }
  return { mode, waiting, capture, release, leaveWindow };
}
