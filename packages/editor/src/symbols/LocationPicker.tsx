import { useQueries } from '@tanstack/react-query';
import { usePickerKeys } from '@visor/ui/vim/usePickerKeys';
import { useRef, useState } from 'react';
import type { FC, Key, ReactNode, Ref } from 'react';
import { Autocomplete } from 'react-aria-components';

import { CodeFile } from '../browser/CodeFile';
import { FinderKeys, FinderOverlay, FinderPrompt } from '../finder/FinderParts';
import { FinderResults } from '../finder/FinderResults';
import type { Row } from '../finder/FinderResults';
import type { CodeLocation } from '../lsp/file-editor-lsp';
import { codeFileOptions } from '../queries';
import '../finder/assets/finder.css';

type LocationPickerProps = {
  directory: string;
  label: string;
  placeholder: string;
  rows: Row[];
  empty?: string;
  error?: string;
  header?: ReactNode;
  onQuery?: (query: string) => void;
  onOpen: (row: Row) => void;
  onClose: () => void;
};

const matches = (row: Row, query: string) =>
  `${row.lineOnly ? '' : `${row.path} `}${row.text ?? ''}`
    .toLowerCase()
    .includes(query.toLowerCase());

type LocationPreviewProps = {
  ref: Ref<HTMLDivElement>;
  directory: string;
  location?: Pick<Row, 'path' | 'line' | 'text' | 'tone'>;
};

const LocationPreview: FC<LocationPreviewProps> = ({ ref, directory, location }) => (
  <div ref={ref} className="finder-preview">
    {location && (
      <>
        <span className="finder-preview-path">
          {location.path}
          {location.line ? `:${location.line}` : ''}
        </span>
        {location.tone && <p className="finder-preview-message">{location.text}</p>}
        <CodeFile directory={directory} path={location.path} line={location.line} />
      </>
    )}
  </div>
);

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
  directory,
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
          <LocationPreview ref={preview} directory={directory} location={active} />
        </div>
      </Autocomplete>
      <FinderKeys vim={Boolean(keys.mode)} />
    </FinderOverlay>
  );
};

type ReferencePickerProps = {
  directory: string;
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
  directory,
  name,
  locations,
  onOpen,
  onClose,
}) => {
  const paths = [...new Set(locations.map(({ path }) => path))];

  const files = useQueries({
    queries: paths.map((path) => codeFileOptions(directory, path)),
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
      directory={directory}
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
