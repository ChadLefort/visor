import type { CodeSearch, CodeStatus } from '@visor/shared/code/code';
/* oxlint-disable react-doctor/only-export-components -- The row builder sits beside the results that render it. */
import type { FC, Key, ReactNode } from 'react';
import { ListBox, ListBoxItem } from 'react-aria-components';

export type Row = {
  id: string;
  path: string;
  line?: number;
  status?: CodeStatus;
  text?: string;
  ranges?: [number, number][];
  /** All from one file, so only the line tells them apart. */
  lineOnly?: boolean;
  /** What color its marked text takes, for a problem. */
  tone?: 'danger' | 'warning';
};

export const toRows = (result?: CodeSearch): Row[] => {
  if (!result) return [];

  if (result.mode === 'files')
    return result.files.map((file) => ({ id: file.path, ...file, line: result.line }));

  return result.lines.map((match, index) => ({
    id: `${index}:${match.path}:${match.line}`,
    ...match,
  }));
};

const split = (path: string) => {
  const slash = path.lastIndexOf('/');

  return { name: path.slice(slash + 1), directory: path.slice(0, slash + 1) };
};

// Indentation is dropped so a deep match still shows its text.
const Highlighted: FC<{ text: string; ranges: [number, number][]; tone?: Row['tone'] }> = ({
  text,
  ranges,
  tone,
}) => {
  const parts: ReactNode[] = [];
  let at = text.length - text.trimStart().length;

  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    if (end <= at) continue;

    if (start > at) parts.push(text.slice(at, start));

    parts.push(<mark key={start}>{text.slice(Math.max(start, at), end)}</mark>);
    at = end;
  }

  parts.push(text.slice(at));

  return (
    <span className="finder-text" data-tone={tone}>
      {parts}
    </span>
  );
};

const ResultRow: FC<{ row: Row }> = ({ row }) => {
  const { name, directory } = split(row.path);

  if (row.text === undefined)
    return (
      <>
        <span className="finder-name" data-status={row.status}>
          {name}
        </span>
        <span className="finder-directory">{directory}</span>
      </>
    );

  return (
    <>
      <span className="finder-location">
        {!row.lineOnly && (
          <>
            {directory}
            <span className="finder-name">{name}</span>:
          </>
        )}
        {row.line}
      </span>
      <Highlighted text={row.text} ranges={row.ranges ?? []} tone={row.tone} />
    </>
  );
};

type FinderResultsProps = {
  rows: Row[];
  active?: Row;
  error?: string;
  empty: string;
  /** A row of its own kind, for a list that has them. */
  renderRow?: (row: Row) => ReactNode;
  /** Still searching, so the rows showing may be the last search's. */
  busy?: boolean;
  onSelect: (key: Key | undefined) => void;
  onOpen: (row: Row) => void;
};

// Selection follows the arrow keys, so the preview shows whichever row is highlighted.
export const FinderResults: FC<FinderResultsProps> = ({
  rows,
  active,
  error,
  empty,
  renderRow,
  busy,
  onSelect,
  onOpen,
}) => (
  <div className="finder-results" aria-busy={busy || undefined}>
    {error && (
      <p className="finder-error" role="alert">
        {error}
      </p>
    )}
    <ListBox
      className="finder-list"
      aria-label="Results"
      autoFocus="first"
      items={rows}
      selectionMode="single"
      selectionBehavior="replace"
      disallowEmptySelection
      selectedKeys={active ? [active.id] : []}
      onSelectionChange={(keys) => {
        if (keys !== 'all') onSelect([...keys][0]);
      }}
      onAction={(key) => {
        const row = rows.find((item) => item.id === key);

        if (row) onOpen(row);
      }}
      renderEmptyState={() => <p className="finder-empty">{empty}</p>}
    >
      {(row) => (
        <ListBoxItem id={row.id} textValue={row.path} className="finder-row">
          {renderRow ? renderRow(row) : <ResultRow row={row} />}
        </ListBoxItem>
      )}
    </ListBox>
  </div>
);
