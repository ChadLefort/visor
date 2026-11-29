import type { FileMention } from '@visor/shared/code/file-mentions';
import { useState } from 'react';
import type { SetStateAction } from 'react';

export const useScopedFileMentions = (folder: string | undefined) => {
  const [draft, setDraft] = useState<{ folder?: string; value: FileMention[] }>({
    folder,
    value: [],
  });

  if (draft.folder !== folder) setDraft({ folder, value: [] });

  const value = draft.folder === folder ? draft.value : [];

  const onChange = (next: SetStateAction<FileMention[]>) =>
    setDraft((current) => {
      const previous = current.folder === folder ? current.value : [];

      return { folder, value: typeof next === 'function' ? next(previous) : next };
    });

  return { folder, value, onChange };
};
