import { create } from 'zustand';

import type { ViewName } from '../app/view';
import { processKeybind, SEQUENCE_TIMEOUT, WHICH_KEY_DELAY } from './keybind-sequences';
import type { LeaderTree, SequenceBuffer } from './keybind-sequences';

type WhichKeyState = {
  buffer: SequenceBuffer;
  visible: boolean;
  press: (tree: LeaderTree, key: string) => ViewName | null;
  reset: () => void;
};

let showTimer: ReturnType<typeof setTimeout> | undefined;
let expireTimer: ReturnType<typeof setTimeout> | undefined;

export const useWhichKeyStore = create<WhichKeyState>()((set, get) => ({
  buffer: null,
  visible: false,
  press: (tree, key) => {
    const { buffer, reset } = get();
    const result = processKeybind(tree, key, buffer);

    if (result.buffer === null) {
      reset();

      return result.match;
    }

    if (buffer === null) {
      showTimer = setTimeout(() => set({ visible: true }), WHICH_KEY_DELAY);
      expireTimer = setTimeout(reset, SEQUENCE_TIMEOUT);
    }

    set({ buffer: result.buffer });

    return null;
  },
  reset: () => {
    clearTimeout(showTimer);
    clearTimeout(expireTimer);
    set({ buffer: null, visible: false });
  },
}));

export const isWhichKeyActive = () => useWhichKeyStore.getState().buffer !== null;

export const selectWhichKeyPrefix = ({ buffer, visible }: WhichKeyState) =>
  visible ? buffer : null;
