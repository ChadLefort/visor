import { useInputLockStore } from '@visor/cli-shared/input-lock/store';
import type { LeaderTree } from '@visor/cli-shared/which-key/keybind-sequences';
import { selectWhichKeyPrefix, useWhichKeyStore } from '@visor/cli-shared/which-key/store';
import { useEffect } from 'react';

import { plainView } from '../app/sections';
import type { View } from '../app/view';

type GlobalKeybindActions = {
  tree: LeaderTree;
  goHome: () => void;
  navigate: (view: View) => void;
};

export const useGlobalKeybinds = ({ tree, goHome, navigate }: GlobalKeybindActions) => {
  const inputLocked = useInputLockStore((state) => state.locked);
  const whichKeyPrefix = useWhichKeyStore(selectWhichKeyPrefix);

  useEffect(() => {
    if (inputLocked) useWhichKeyStore.getState().reset();
  }, [inputLocked]);

  useEffect(() => () => useWhichKeyStore.getState().reset(), []);

  const onKey = (key: string) => {
    if (inputLocked) return;

    const match = useWhichKeyStore.getState().press(tree, key);

    if (match === 'main-menu') return goHome();

    if (match) navigate(plainView(match));
  };

  return { whichKeyPrefix, onKey };
};
