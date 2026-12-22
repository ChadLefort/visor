import type { PaneMove } from '@visor/cli-shared/navigation/moves';

import { useChat } from '../screen/store';
import type { ViewedState } from '../screen/viewed-state';

type ChangedFile = { path: string; fingerprint?: string };

export const useViewed = (files: readonly ChangedFile[]) => {
  const marks = new Set(useChat((state) => state.viewed));
  const markOf = (path?: string) => files.find((file) => file.path === path)?.fingerprint;
  const markable = files.flatMap(({ fingerprint }) => fingerprint ?? []);

  return {
    has: (path?: string) => marks.has(markOf(path) ?? ''),
    count: markable.filter((mark) => marks.has(mark)).length,
    total: markable.length,
    moves: ({ viewed, markViewed }: ViewedState, path?: string): PaneMove[] => {
      const mark = markOf(path);

      if (!mark) return [];

      const marked = viewed.includes(mark);

      return [
        { key: 'w', label: marked ? 'Unmark' : 'Viewed', run: () => markViewed(mark, !marked) },
      ];
    },
  };
};

export type Viewed = ReturnType<typeof useViewed>;
