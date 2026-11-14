import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import type { Dispatch, SetStateAction } from 'react';

type GithubLogKeyboardOptions = {
  searching: boolean;
  filter: string;
  onBack: () => void;
  setFilter: (value: string) => void;
  setSearching: (value: boolean) => void;
  setShowLineNumbers: Dispatch<SetStateAction<boolean>>;
};

const isBackKey = (key: string) => key === 'h' || key === 'q' || key === 'escape';

const handleSearchKey = (key: string, setSearching: (value: boolean) => void) => {
  if (key !== 'escape') return false;

  setSearching(false);

  return true;
};

const handleNormalKey = (key: string, options: GithubLogKeyboardOptions) => {
  const normalActions: Record<string, () => void> = {
    '/': () => options.setSearching(true),
    n: () => options.setShowLineNumbers((value) => !value),
  };

  const action = normalActions[key];

  if (action) {
    action();

    return;
  }

  if (!isBackKey(key)) return;

  if (options.filter) {
    options.setFilter('');

    return;
  }

  options.onBack();
};

export const useGithubLogViewerKeyboard = (options: GithubLogKeyboardOptions) => {
  // Compact keyboard hook delegates to small handlers
  // fallow-ignore-next-line complexity
  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    if (options.searching && handleSearchKey(event.name, options.setSearching)) return;

    if (!options.searching) handleNormalKey(event.name, options);
  });
};
