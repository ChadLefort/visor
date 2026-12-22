import { useApp } from '@visor/cli-shared/app/context';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { icons } from '@visor/cli-shared/theme/icons';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import {
  DIRECTORY_SEARCH,
  DirectorySuggestionSchema,
  matchingDirectories,
} from '@visor/shared/projects/directories';
import type { DirectorySuggestion } from '@visor/shared/projects/directories';
import { useState } from 'react';
import * as z from 'zod/mini';

import { useAnsweredTerm, useSearch } from '../backend/useSearch';

const { first, wait, hint } = DIRECTORY_SEARCH;

const SuggestionsSchema = z.array(DirectorySuggestionSchema);

type DirectoryPickerProps = {
  onPick: (directory: DirectorySuggestion) => void;
  onLeave: () => void;
};

export const DirectoryPicker = ({ onPick, onLeave }: DirectoryPickerProps) => {
  const { chats } = useApp();
  const run = useRun();
  const [typed, setTyped] = useState(first);

  const { data = [], isPlaceholderData: isOld } = useSearch({
    path: withQuery(API_PATHS.folders, { q: typed }),
    schema: SuggestionsSchema,
    wait,
  });

  const choose = (path: string) =>
    run(async () =>
      onPick(
        await chats.get(withQuery(API_PATHS.checkFolder, { path }), DirectorySuggestionSchema),
      ),
    );

  const found = matchingDirectories(data, useAnsweredTerm(typed, isOld));
  const path = typed.trim();

  const isListed =
    !isOld && found.some((directory) => [directory.path, directory.label].includes(path));

  return (
    <Picker
      title="Choose a directory"
      wide
      typing={{ icon: icons.search, first, placeholder: 'Search', onText: setTyped }}
      empty={hint}
      onLeave={onLeave}
      items={[
        ...(path && path !== first && !isListed
          ? [{ id: 'typed', label: path, detail: 'Use this path', run: () => choose(path) }]
          : []),
        ...found.map((directory) => ({
          id: directory.path,
          label: directory.label,
          isOld,
          run: () => choose(directory.path),
        })),
      ]}
    />
  );
};
