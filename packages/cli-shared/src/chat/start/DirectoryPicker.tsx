import { useApp } from '@visor/cli-shared/app/context';
import { icons } from '@visor/cli-shared/theme/icons';
import { DirectorySuggestionSchema, matchingDirectories } from '@visor/shared/projects/directories';
import type { DirectorySuggestion } from '@visor/shared/projects/directories';
import { useState } from 'react';
import * as z from 'zod/mini';

import { useSearch } from '../backend/useSearch';
import { useRun } from '../conversation/useRun';
import { Picker } from '../palette/Picker';

const HOME = '~/';
const TYPING_WAIT = 150;

const SuggestionsSchema = z.array(DirectorySuggestionSchema);

type DirectoryPickerProps = {
  onPick: (directory: DirectorySuggestion) => void;
  onLeave: () => void;
};

export const DirectoryPicker = ({ onPick, onLeave }: DirectoryPickerProps) => {
  const { chats } = useApp();
  const run = useRun();
  const [typed, setTyped] = useState(HOME);

  const { data = [] } = useSearch({
    path: `/api/folders?${new URLSearchParams({ q: typed })}`,
    schema: SuggestionsSchema,
    wait: TYPING_WAIT,
  });

  const choose = (path: string) =>
    run(async () =>
      onPick(
        await chats.get(
          `/api/folders/check?${new URLSearchParams({ path })}`,
          DirectorySuggestionSchema,
        ),
      ),
    );

  const found = matchingDirectories(data, typed);
  const path = typed.trim();
  const isListed = found.some((directory) => [directory.path, directory.label].includes(path));

  return (
    <Picker
      title="Choose a directory"
      wide
      typing={{ icon: icons.search, first: HOME, placeholder: 'Search', onText: setTyped }}
      empty="Type a directory's path, like ~/homelab."
      onLeave={onLeave}
      items={[
        ...(path && path !== HOME && !isListed
          ? [{ id: 'typed', label: path, detail: 'Use this path', run: () => choose(path) }]
          : []),
        ...found.map((directory) => ({
          id: directory.path,
          label: directory.label,
          run: () => choose(directory.path),
        })),
      ]}
    />
  );
};
