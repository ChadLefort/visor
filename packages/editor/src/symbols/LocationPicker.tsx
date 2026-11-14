import { useQueries } from '@tanstack/react-query';
import { usePickerKeys } from '@visor/ui/vim/usePickerKeys';
import { type FC, type Key, type ReactNode, type Ref, useRef, useState } from 'react';
import { Autocomplete } from 'react-aria-components';

import { CodeFile } from '../browser/CodeFile';
import { FinderKeys, FinderOverlay, FinderPrompt } from '../finder/FinderParts';
import { FinderResults, type Row } from '../finder/FinderResults';
import type { CodeLocation } from '../lsp/file-editor-lsp';
import { codeFileOptions } from '../queries';
import '../finder/assets/finder.css';

type LocationPickerProps = {
  folder: string;
  label: string;
  placeholder: string;
  rows: Row[];
  /** What to say with no rows, like that it's still looking. */
  empty?: string;
  error?: string;
  /** Above the prompt, like a choice of what to list. */
  header?: ReactNode;
  /** Who does the filtering instead, when that's the server. */
  onQuery?: (query: string) => void;
  onOpen: (row: Row) => void;
  onClose: () => void;
};

// Rows all from one file match on what they say, not the path they share.
const matches = (row: Row, query: string) =>
  `${row.lineOnly ? '' : `${row.path} `}${row.text ?? ''}`
    .toLowerCase()
    .includes(query.toLowerCase());

/** A list of places in the project beside a preview, as the finder shows its results. */
type LocationPreviewProps = {
  ref: Ref<HTMLDivElement>;
  folder: string;
  location?: Pick<Row, 'path' | 'line' | 'text' | 'tone'>;
};

const LocationPreview: FC<LocationPreviewProps> = ({ ref, folder, location }) => (
  <div ref={ref} className="finder-preview">
    {location && (
      <>
        <span className="finder-preview-path">
          {location.path}
          {location.line ? `:${location.line}` : ''}
        </span>
        {/* A problem's row cuts it short, and it's the part worth reading. */}
        {location.tone && <p className="finder-preview-message">{location.text}</p>}
        <CodeFile folder={folder} path={location.path} line={location.line} />
      </>
    )}
  </div>
);

// Ctrl+D and Ctrl+U scroll the code in the preview, half of what shows at a time.
const usePreviewKeys = (onClose: () => void) => {
  const preview = useRef<HTMLDivElement>(null);

  const keys = usePickerKeys({
    onClose,
    onScroll: (direction) => {
      const code = preview.current?.querySelector('[data-code-preview]');

      code?.scrollBy({ top: (direction * code.clientHeight) / 2 });
    },
  });

  return { preview, keys };
};

export const LocationPicker: FC<LocationPickerProps> = ({
  folder,
  label,
  placeholder,
  rows,
  empty = 'No matches.',
  error,
  header,
  onQuery,
  onOpen,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Key>();
  const { preview, keys } = usePreviewKeys(onClose);
  const shown = onQuery ? rows : rows.filter((row) => matches(row, query.trim()));
  const active = shown.find((row) => row.id === selected) ?? shown[0];

  return (
    <FinderOverlay label={label} className="finder" onClose={onClose}>
      {header}
      <Autocomplete
        inputValue={query}
        onInputChange={(next) => {
          setQuery(next);
          onQuery?.(next);
        }}
      >
        <FinderPrompt
          label={label}
          placeholder={placeholder}
          count={`${shown.length}`}
          mode={keys.mode}
          onKeyDownCapture={keys.onKeyDownCapture}
        />
        <div className="finder-body">
          <FinderResults
            rows={shown}
            active={active}
            error={error}
            empty={empty}
            onSelect={setSelected}
            onOpen={onOpen}
          />
          <LocationPreview ref={preview} folder={folder} location={active} />
        </div>
      </Autocomplete>
      <FinderKeys vim={Boolean(keys.mode)} />
    </FinderOverlay>
  );
};

type ReferencePickerProps = {
  folder: string;
  name: string;
  locations: CodeLocation[];
  onOpen: (location: CodeLocation) => void;
  onClose: () => void;
};

/**
 * What `gr` found. A server knows about files Code doesn't show, so each line comes through Code's
 * own file route, and one it refuses, like a Git-ignored file, leaves the list.
 */
export const ReferencePicker: FC<ReferencePickerProps> = ({
  folder,
  name,
  locations,
  onOpen,
  onClose,
}) => {
  const paths = [...new Set(locations.map(({ path }) => path))];

  const files = useQueries({
    queries: paths.map((path) => codeFileOptions(folder, path)),
  });

  const rows = locations.flatMap<Row & { location: CodeLocation }>((location) => {
    const file = files[paths.indexOf(location.path)];

    if (file?.isError) return [];

    const data = file?.data;
    const text = data && 'text' in data ? data.text.split('\n')[location.line - 1] : undefined;

    return [
      {
        id: `${location.path}:${location.line}:${location.column}`,
        path: location.path,
        line: location.line,
        text: text ?? '',
        ranges: [[location.column - 1, location.endColumn - 1]],
        location,
      },
    ];
  });

  return (
    <LocationPicker
      folder={folder}
      label={`References to ${name}`}
      placeholder={`Filter references to ${name}`}
      rows={rows}
      onOpen={(row) => {
        const found = rows.find(({ id }) => id === row.id);

        if (found) onOpen(found.location);
      }}
      onClose={onClose}
    />
  );
};
