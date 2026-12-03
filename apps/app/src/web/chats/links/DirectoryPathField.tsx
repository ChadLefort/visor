import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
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

// oxlint-disable-next-line visor/comments
// The last answer stays up while the next one loads, but only the directories still matching the text.
const matching = (directories: DirectorySuggestion[], typed: string) => {
  const text = typed.trim().toLowerCase();

  return directories.filter(
    (directory) =>
      directory.label.toLowerCase().startsWith(text) ||
      directory.path.toLowerCase().startsWith(text),
  );
};

// oxlint-disable-next-line visor/comments
// A directory by its path, with directories under home suggested as the owner types. Enter takes what's
// typed unless the owner moved to a suggestion with the arrow keys. Picking one leaves any dialog
// around the field open, so its next step shows there.
export const DirectoryPathField: FC<DirectoryPathFieldProps> = ({
  label = 'Directory path',
  onChoose,
  error,
}) => {
  const [path, setPath] = useState('~/');
  const [typed] = useDebouncedValue(path, { wait: 150 });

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
        items={matching(suggestions.data ?? [], path)}
        shouldCloseOnSelect={false}
        renderEmptyState={() => (
          <p className="picker-note">Type a directory's path, like ~/homelab.</p>
        )}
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
