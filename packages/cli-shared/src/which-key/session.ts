import { SEQUENCE_TIMEOUT, WHICH_KEY_DELAY } from '@visor/cli-shared/which-key/keybind-sequences';
import type { SequenceBuffer } from '@visor/cli-shared/which-key/keybind-sequences';

type WhichKeySessionOptions = {
  onPrefixChange: (prefix: string | null) => void;
  onActiveChange?: (active: boolean) => void;
  onHide?: () => void;
};

type WhichKeySession = {
  hide: () => void;
  syncBuffer: (buffer: SequenceBuffer) => void;
  setInputLocked: (locked: boolean) => void;
  dispose: () => void;
};

type TimerHandle = ReturnType<typeof setTimeout> | null;

type WhichKeyState = {
  prefix: string | null;
  visible: boolean;
  active: boolean;
  showTimer: TimerHandle;
  timeoutTimer: TimerHandle;
};

const clearTimer = (timer: TimerHandle) => {
  if (timer) {
    clearTimeout(timer);
  }

  return null;
};

const setActive = (
  state: WhichKeyState,
  onActiveChange: ((active: boolean) => void) | undefined,
  next: boolean,
) => {
  if (state.active === next) return;

  state.active = next;
  onActiveChange?.(next);
};

const resetState = (state: WhichKeyState, onActiveChange?: (active: boolean) => void) => {
  state.showTimer = clearTimer(state.showTimer);
  state.timeoutTimer = clearTimer(state.timeoutTimer);
  state.prefix = null;
  state.visible = false;
  setActive(state, onActiveChange, false);
};

const scheduleShow = (state: WhichKeyState, onPrefixChange: (prefix: string | null) => void) => {
  if (state.showTimer) return;

  state.showTimer = setTimeout(() => {
    state.showTimer = null;
    state.visible = true;
    onPrefixChange(state.prefix);
  }, WHICH_KEY_DELAY);
};

const scheduleTimeout = (state: WhichKeyState, bufferTime: number, hide: () => void) => {
  state.timeoutTimer = clearTimer(state.timeoutTimer);
  state.timeoutTimer = setTimeout(
    () => {
      state.timeoutTimer = null;
      hide();
    },
    Math.max(0, bufferTime + SEQUENCE_TIMEOUT - Date.now()),
  );
};

export const createWhichKeySession = ({
  onPrefixChange,
  onActiveChange,
  onHide,
}: WhichKeySessionOptions): WhichKeySession => {
  const state: WhichKeyState = {
    prefix: null,
    visible: false,
    active: false,
    showTimer: null,
    timeoutTimer: null,
  };

  const hide = () => {
    resetState(state, onActiveChange);
    onPrefixChange(null);
    onHide?.();
  };

  return {
    hide,
    syncBuffer: (buffer) => {
      if (!buffer) {
        hide();

        return;
      }

      setActive(state, onActiveChange, true);
      state.prefix = buffer.keys;
      scheduleTimeout(state, buffer.time, hide);

      if (state.visible) {
        onPrefixChange(state.prefix);

        return;
      }

      scheduleShow(state, onPrefixChange);
    },
    setInputLocked: (locked) => {
      if (locked) hide();
    },
    dispose: () => resetState(state, onActiveChange),
  };
};
