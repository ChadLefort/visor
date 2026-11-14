import { useInputLockStore } from '@visor/cli-shared/utils/input-lock/store';
import {
  type LeaderTree,
  processKeybind,
  type SequenceBuffer,
} from '@visor/cli-shared/utils/keybind-sequences';
import { createWhichKeySession } from '@visor/cli-shared/utils/which-key/session';
import { useEffect, useRef } from 'react';

import { plainView } from '../app/sections';
import type { View, ViewName } from '../types/view';
import { setWhichKeyActive, setWhichKeyPrefix, useWhichKeyStore } from './useWhichKeyLock';

type GlobalKeybindActions = {
  tree: LeaderTree;
  goHome: () => void;
  navigate: (view: View) => void;
};

type WhichKeySession = ReturnType<typeof createWhichKeySession>;

const createGlobalKeybindSession = (
  setWhichKeyPrefix: (prefix: string | null) => void,
  bufferRef: React.RefObject<SequenceBuffer>,
): WhichKeySession =>
  createWhichKeySession({
    onPrefixChange: setWhichKeyPrefix,
    onActiveChange: setWhichKeyActive,
    onHide: () => {
      bufferRef.current = null;
    },
  });

const runGlobalKeybindMatch = (
  match: ViewName,
  goHome: () => void,
  navigate: (view: View) => void,
) => {
  if (match === 'main-menu') {
    goHome();

    return;
  }

  navigate(plainView(match));
};

const handleGlobalKeyPress = ({
  tree,
  key,
  bufferRef,
  session,
  goHome,
  navigate,
}: GlobalKeybindActions & {
  key: string;
  bufferRef: React.RefObject<SequenceBuffer>;
  session: WhichKeySession;
}) => {
  const result = processKeybind(tree, key, bufferRef.current, Date.now());

  bufferRef.current = result.buffer;

  if (result.match) {
    session.hide();
    runGlobalKeybindMatch(result.match, goHome, navigate);

    return;
  }

  if (!result.buffer) {
    session.hide();

    return;
  }

  session.syncBuffer(result.buffer);
};

/** The leader keys. The shell hands them each key its rail doesn't take, as `onKey`. */
export const useGlobalKeybinds = ({ tree, goHome, navigate }: GlobalKeybindActions) => {
  const inputLocked = useInputLockStore((state) => state.locked);
  const whichKeyPrefix = useWhichKeyStore((state) => state.prefix);
  const bufferRef = useRef<SequenceBuffer>(null);
  const sessionRef = useRef<WhichKeySession | null>(null);

  useEffect(() => {
    const session = createGlobalKeybindSession(setWhichKeyPrefix, bufferRef);

    sessionRef.current = session;

    return () => {
      setWhichKeyActive(false);
      setWhichKeyPrefix(null);
      session.dispose();
      sessionRef.current = null;
    };
  }, []);

  const onKey = (key: string) => {
    const session = sessionRef.current;

    if (inputLocked || !session) return;

    handleGlobalKeyPress({ tree, key, bufferRef, session, goHome, navigate });
  };

  useEffect(() => {
    if (!inputLocked) return;

    bufferRef.current = null;
    sessionRef.current?.setInputLocked(true);
  }, [inputLocked]);

  return { whichKeyPrefix, onKey };
};
