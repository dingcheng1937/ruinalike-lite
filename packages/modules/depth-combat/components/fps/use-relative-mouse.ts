import { computed, onBeforeUnmount, onMounted, ref, type Ref } from 'vue';

/** Only the combat stage may own pointer lock. A hidden cursor alone can still leave the window. */
export function useRelativeMouse(
  stage: Ref<HTMLElement | null>,
  enabled: boolean,
  releaseInputs: () => void,
) {
  const mode = ref<'idle' | 'requesting' | 'locked' | 'failed' | 'lost'>('idle');
  const waiting = computed(() => enabled && mode.value !== 'locked');
  const ownsLock = () => !!stage.value && document.pointerLockElement === stage.value;
  let timeout: number | undefined;

  function release() {
    if (!enabled) return;
    window.clearTimeout(timeout);
    mode.value = 'idle';
    if (ownsLock()) document.exitPointerLock();
  }

  function suspend() {
    if (mode.value !== 'locked' && mode.value !== 'requesting') return;
    release();
    mode.value = 'lost';
    releaseInputs();
  }

  function visibilityChanged() {
    if (document.hidden) suspend();
  }

  function changed() {
    if (ownsLock()) {
      window.clearTimeout(timeout);
      if (mode.value === 'requesting') mode.value = 'locked';
      else if (mode.value !== 'locked') document.exitPointerLock();
    } else if (mode.value === 'locked') {
      suspend();
    }
  }

  // A frame or an input event can arrive before the queued pointerlockchange.
  function ready() {
    if (mode.value === 'locked' && !ownsLock()) suspend();
    return !waiting.value;
  }

  function failed() {
    if (mode.value !== 'requesting') return;
    window.clearTimeout(timeout);
    if (ownsLock()) changed();
    else mode.value = 'failed';
  }

  async function capture() {
    if (!enabled || !stage.value || mode.value === 'requesting' || mode.value === 'locked') return;
    mode.value = 'requesting';
    // Some embedded browsers return void and never send an error event.
    timeout = window.setTimeout(failed, 10000);
    try {
      await stage.value.requestPointerLock();
      if (ownsLock()) changed();
    } catch {
      failed();
    }
  }

  if (enabled) {
    onMounted(() => {
      document.addEventListener('pointerlockchange', changed);
      document.addEventListener('pointerlockerror', failed);
      document.addEventListener('visibilitychange', visibilityChanged);
      window.addEventListener('blur', suspend);
    });
    onBeforeUnmount(() => {
      release();
      document.removeEventListener('pointerlockchange', changed);
      document.removeEventListener('pointerlockerror', failed);
      document.removeEventListener('visibilitychange', visibilityChanged);
      window.removeEventListener('blur', suspend);
    });
  }
  return { mode, waiting, capture, release, ready };
}
