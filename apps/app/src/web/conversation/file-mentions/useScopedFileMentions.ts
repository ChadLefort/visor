import type { FileMention } from '@visor/shared/code/file-mentions';
import { useState } from 'react';
import type { SetStateAction } from 'react';

export const useScopedFileMentions = (directory: string | undefined) => {
  const [draft, setDraft] = useState<{ folder?: string; value: FileMention[] }>({
    folder: directory,
    value: [],
  });

  if (draft.folder !== directory) setDraft({ folder: directory, value: [] });

  const value = draft.folder === directory ? draft.value : [];

  const onChange = (next: SetStateAction<FileMention[]>) =>
    setDraft((current) => {
      const previous = current.folder === directory ? current.value : [];

      return { folder: directory, value: typeof next === 'function' ? next(previous) : next };
    });

  return { folder: directory, value, onChange };
};
