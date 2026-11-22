import { errorText } from '@visor/ui/api';
import { useState } from 'react';

import { checkFolder } from './folders';
import type { Place } from './useNewChatLinks';

/**
 * Checks a folder the owner typed or picked in the system's dialog, which the desktop app offers
 * in place of typing, and makes it the chat's place by its real path. Why the last one was refused
 * shows until the place changes or the owner chooses again.
 */
export const useFolderChoice = (onChange: (place: Place) => void) => {
  const [typing, setTyping] = useState(false);
  const [error, setError] = useState<string>();

  const choose = async (path: string) => {
    try {
      const folder = await checkFolder(path);

      setError(undefined);
      onChange({ kind: 'chosen', path: folder.path, label: folder.label });

      return true;
    } catch (failure) {
      setError(errorText(failure));

      return false;
    }
  };

  const change = (place: Place) => {
    setError(undefined);
    onChange(place);
  };

  const open = () => {
    const dialog = window.visorDesktop?.chooseFolder;

    setError(undefined);

    if (!dialog) {
      setTyping(true);

      return;
    }

    void dialog().then((path) => (path ? choose(path) : false));
  };

  return { typing, setTyping, error, choose, change, open };
};

export type FolderChoice = ReturnType<typeof useFolderChoice>;
