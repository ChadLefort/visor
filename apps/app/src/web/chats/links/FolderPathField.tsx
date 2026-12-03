import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { FolderSuggestion } from '@visor/shared/projects/folders';
import { keepDeleteKeys } from '@visor/ui/controls/autocomplete-keys';
import { Input } from '@visor/ui/controls/controls';
import { Folder } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Autocomplete, Menu, MenuItem, SearchField, Text } from 'react-aria-components';

import { folderSuggestionsOptions } from './folders';
import '~/web/runs/assets/toolbar.css';
import './assets/new-chat-links.css';

type FolderPathFieldProps = {
  label?: string;
  onChoose: (path: string) => void;
  error?: string;
};

// The last answer stays up while the next one loads, but only the folders still matching the text.
const matching = (folders: FolderSuggestion[], typed: string) => {
  const text = typed.trim().toLowerCase();

  return folders.filter(
    (folder) =>
      folder.label.toLowerCase().startsWith(text) || folder.path.toLowerCase().startsWith(text),
  );
};

// A folder by its path, with folders under home suggested as the owner types. Enter takes what's
// typed unless the owner moved to a suggestion with the arrow keys. Picking one leaves any dialog
// around the field open, so its next step shows there.
export const FolderPathField: FC<FolderPathFieldProps> = ({
  label = 'Folder path',
  onChoose,
  error,
}) => {
  const [path, setPath] = useState('~/');
  const [typed] = useDebouncedValue(path, { wait: 150 });

  const suggestions = useQuery({
    ...folderSuggestionsOptions(typed),
    placeholderData: keepPreviousData,
  });

  const pick = (folder: FolderSuggestion) => {
    setPath(folder.label);
    onChoose(folder.path);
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
        aria-label="Folders"
        items={matching(suggestions.data ?? [], path)}
        shouldCloseOnSelect={false}
        renderEmptyState={() => (
          <p className="picker-note">Type a folder's path, like ~/homelab.</p>
        )}
      >
        {(folder) => (
          <MenuItem id={folder.path} textValue={folder.label} onAction={() => pick(folder)}>
            <Folder size={16} aria-hidden="true" />
            <Text slot="label" className="mono">
              {folder.label}
            </Text>
          </MenuItem>
        )}
      </Menu>
    </Autocomplete>
  );
};
