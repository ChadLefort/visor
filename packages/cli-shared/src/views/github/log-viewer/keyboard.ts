import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import type { Dispatch, SetStateAction } from 'react';

type GithubLogKeyboardOptions = {
  searching: boolean;
  setSearching: (value: boolean) => void;
  setShowLineNumbers: Dispatch<SetStateAction<boolean>>;
};

export const useGithubLogViewerKeyboard = ({
  searching,
  setSearching,
  setShowLineNumbers,
}: GithubLogKeyboardOptions) => {
  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    if (searching) {
      if (event.name === 'escape') setSearching(false);

      return;
    }

    if (event.name === '/') setSearching(true);

    if (event.name === 'n') setShowLineNumbers((value) => !value);
  });
};
