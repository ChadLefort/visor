import type { Place } from '@visor/shared/chats/chat-place';
import { errorText } from '@visor/ui/api';
import { useState } from 'react';

import { checkDirectory } from './directories';

export const useDirectoryChoice = (onChange: (place: Place) => void) => {
  const [typing, setTyping] = useState(false);
  const [error, setError] = useState<string>();

  const choose = async (path: string) => {
    try {
      const directory = await checkDirectory(path);

      setError(undefined);
      onChange({ kind: 'chosen', path: directory.path, label: directory.label });

      return true;
    } catch (error) {
      setError(errorText(error));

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

export type DirectoryChoice = ReturnType<typeof useDirectoryChoice>;
