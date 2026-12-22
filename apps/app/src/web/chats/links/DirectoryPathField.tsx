import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { DIRECTORY_SEARCH, matchingDirectories } from '@visor/shared/projects/directories';
import type { DirectorySuggestion } from '@visor/shared/projects/directories';
import { keepDeleteKeys } from '@visor/ui/controls/autocomplete-keys';
import { Input } from '@visor/ui/controls/controls';
import { Folder } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Autocomplete, Menu, MenuItem, SearchField, Text } from 'react-aria-components';

import { directorySuggestionsOptions } from './directories';
import '~/web/runs/assets/toolbar.css';
import './assets/new-chat-links.css';

type DirectoryPathFieldProps = {
  label?: string;
  onChoose: (path: string) => void;
  error?: string;
};

export const DirectoryPathField: FC<DirectoryPathFieldProps> = ({
  label = 'Directory path',
  onChoose,
  error,
}) => {
  const [path, setPath] = useState(DIRECTORY_SEARCH.first);
  const [typed] = useDebouncedValue(path, { wait: DIRECTORY_SEARCH.wait });

  const suggestions = useQuery({
    ...directorySuggestionsOptions(typed),
    placeholderData: keepPreviousData,
  });

  const pick = (directory: DirectorySuggestion) => {
    setPath(directory.label);
    onChoose(directory.path);
  };

  return (
    <Autocomplete inputValue={path} onInputChange={setPath} disableAutoFocusFirst>
      <SearchField
        className="picker-search field-ring"
        aria-label={label}
        autoFocus
        onSubmit={onChoose}
      >
        <Input
          noPasswordManager
          placeholder="~/homelab"
          className="mono"
          onKeyDownCapture={keepDeleteKeys}
        />
      </SearchField>
      {error && (
        <p className="picker-note where-error" role="alert">
          {error}
        </p>
      )}
      <Menu
        className="run-actions-menu"
        aria-label="Directories"
        items={matchingDirectories(suggestions.data ?? [], path)}
        shouldCloseOnSelect={false}
        renderEmptyState={() => <p className="picker-note">{DIRECTORY_SEARCH.hint}</p>}
      >
        {(directory) => (
          <MenuItem
            id={directory.path}
            textValue={directory.label}
            onAction={() => pick(directory)}
          >
            <Folder size={16} aria-hidden="true" />
            <Text slot="label" className="mono">
              {directory.label}
            </Text>
          </MenuItem>
        )}
      </Menu>
    </Autocomplete>
  );
};
