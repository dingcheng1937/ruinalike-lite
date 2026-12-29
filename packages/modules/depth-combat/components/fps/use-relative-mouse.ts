import { computed, onBeforeUnmount, onMounted, ref, type Ref } from 'vue';

const browserLock = {
  get element() { return document.pointerLockElement; },
  request: (el: HTMLElement) => el.requestPointerLock(),
  exit: () => document.exitPointerLock(),
};

// Automated browsers must never capture the desktop cursor, even if a test forgot its fixture.
function inputDriver() {
  if (!navigator.webdriver) return browserLock;
  return (window as Window & { __fpsVirtualLock?: typeof browserLock }).__fpsVirtualLock;
}

export function useRelativeMouse(
  stage: Readonly<Ref<HTMLElement | null | undefined>>,
  releaseInputs: () => void,
) {
  const mode = ref<'idle' | 'requesting' | 'locked' | 'drag' | 'lost'>('idle');
  const waiting = computed(() => mode.value !== 'locked' && mode.value !== 'drag');
  let driver: typeof browserLock | undefined;
  const ownsLock = () => !!stage.value && driver?.element === stage.value;
  let dragOnly = false;
  let dragId: number | undefined;
  let timeout: number | undefined;

  function release() {
    window.clearTimeout(timeout);
    mode.value = 'idle';
    if (ownsLock()) driver?.exit();
    if (dragId !== undefined && stage.value?.hasPointerCapture(dragId)) {
      stage.value.releasePointerCapture(dragId);
    }
    dragId = undefined;
  }

  function suspend() {
    if (waiting.value && mode.value !== 'requesting') return;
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
      else if (mode.value !== 'locked') driver?.exit();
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
    else {
      dragOnly = true;
      mode.value = 'drag';
    }
  }

  async function capture() {
    if (!stage.value || mode.value === 'requesting' || !waiting.value) return;
    driver = inputDriver();
    if (dragOnly || !driver) {
      mode.value = 'drag';
      return;
    }
    mode.value = 'requesting';
    // Some embedded browsers return void and never send an error event.
    timeout = window.setTimeout(failed, 3000);
    try {
      await driver.request(stage.value);
      if (ownsLock()) changed();
    } catch {
      failed();
    }
  }

  // Pointer capture routes the release back to the game without confining or hiding the cursor.
  function startDrag(e: PointerEvent) {
    if (mode.value !== 'drag' || !stage.value || e.pointerType !== 'mouse') return;
    if (e.target instanceof Element && e.target.closest('button')) return;
    dragId = e.pointerId;
    stage.value.setPointerCapture(dragId);
  }

  function cancelDrag(e: PointerEvent) {
    if (mode.value === 'drag' && e.pointerId === dragId) suspend();
  }

  function canLook(e: MouseEvent) {
    if (!ready()) return false;
    if (mode.value === 'locked') return true;
    // Right or middle drag must start inside this stage.
    return (e.buttons & 6) !== 0 && dragId !== undefined && stage.value?.hasPointerCapture(dragId);
  }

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
  return { mode, waiting, capture, release, suspend, ready, startDrag, cancelDrag, canLook };
}
