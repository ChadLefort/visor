import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Button } from '@visor/ui/controls';
import { KeyHint } from '@visor/ui/keys/KeyHint';
/* oxlint-disable react-doctor/only-export-components -- The row renderer sits beside the rows it draws. */
import { Check, Replace as ReplaceIcon } from 'lucide-react';
import { createContext, type FC, type ReactNode, useContext } from 'react';
import { ToggleButton } from 'react-aria-components';

import type { Row } from './FinderResults';
import { FinderField, type FinderFieldShared } from './GrepFilters';
import type { FileRow, MatchRow, ReplaceRow } from './replace-plan';
import type { Replace } from './useReplace';
import './assets/replace.css';

type RowChoices = Pick<Replace, 'excluded' | 'isDirty' | 'toggle'>;

// The rows stay the same objects while choices change, so ticking one doesn't redraw thousands.
const Choices = createContext<RowChoices | undefined>(undefined);

export const ReplaceChoices: FC<{ replace: Replace; children: ReactNode }> = ({
  replace,
  children,
}) => <Choices.Provider value={replace}>{children}</Choices.Provider>;

type PickProps = { label: string; isSelected: boolean; isDisabled?: boolean; onChange: () => void };

// The row would take the press too and open the file, so it stops here. Focus stays in the field
// being typed in, and the keys cover this from there.
const Pick: FC<PickProps> = ({ label, isSelected, isDisabled, onChange }) => (
  <span
    className="finder-pick-box"
    onPointerDown={(event) => event.stopPropagation()}
    onClick={(event) => event.stopPropagation()}
  >
    <ToggleButton
      className="finder-pick"
      aria-label={label}
      excludeFromTabOrder
      preventFocusOnPress
      isDisabled={isDisabled}
      isSelected={isSelected}
      onChange={onChange}
    >
      {isSelected && <Check size={12} aria-hidden="true" />}
    </ToggleButton>
  </span>
);

const FileRowView: FC<{ row: FileRow; choices: RowChoices }> = ({ row, choices }) => {
  const { path, matches, id } = row;
  const slash = path.lastIndexOf('/');
  const unsaved = choices.isDirty(path);
  const going = matches.filter((match) => !choices.excluded.has(match)).length;

  return (
    <>
      <Pick
        label={`Replace in ${path}`}
        isSelected={going > 0 && !unsaved}
        isDisabled={unsaved || !matches.length}
        onChange={() => choices.toggle(id)}
      />
      <span className="finder-name">{path.slice(slash + 1)}</span>
      <span className="finder-directory">{path.slice(0, slash + 1)}</span>
      {unsaved ? (
        <span className="finder-replace-note">Unsaved edits</span>
      ) : (
        <span className="finder-count">
          {going === matches.length ? matches.length : `${going} / ${matches.length}`}
        </span>
      )}
    </>
  );
};

const LEAD_IN = 24;

// A match far along a line would be off the end of its row, so what's before it is cut to fit.
const before = (text: string, start: number) => {
  const indent = text.length - text.trimStart().length;

  return start - indent > LEAD_IN
    ? `…${text.slice(start - LEAD_IN, start)}`
    : text.slice(indent, start);
};

const MatchRowView: FC<{ row: MatchRow; choices: RowChoices }> = ({ row, choices }) => {
  const { id, path, line, text, start, end, next, problem } = row;
  const unsaved = choices.isDirty(path);
  const going = next !== undefined && !unsaved && !choices.excluded.has(id);

  return (
    <>
      <Pick
        label={`Replace at ${path}:${line}`}
        isSelected={going}
        isDisabled={next === undefined || unsaved}
        onChange={() => choices.toggle(id)}
      />
      <span className="finder-location">{line}</span>
      {problem ? (
        <span className="finder-replace-note">{problem}</span>
      ) : (
        <span className="finder-text" data-going={going || undefined}>
          {before(text, start)}
          {going ? <del>{text.slice(start, end)}</del> : <mark>{text.slice(start, end)}</mark>}
          {going && <ins>{next}</ins>}
          {text.slice(end)}
        </span>
      )}
    </>
  );
};

const ReplaceRowView: FC<{ row: ReplaceRow }> = ({ row }) => {
  const choices = useContext(Choices);

  if (!choices) return null;

  return row.kind === 'file' ? (
    <FileRowView row={row} choices={choices} />
  ) : (
    <MatchRowView row={row} choices={choices} />
  );
};

const isReplaceRow = (row: Row): row is ReplaceRow => 'kind' in row;

export const renderReplaceRow = (row: Row) =>
  isReplaceRow(row) ? <ReplaceRowView row={row} /> : null;

const filesText = (files: number) => (files === 1 ? '1 file' : `${files} files`);

type ReplaceBarProps = FinderFieldShared & { replace: Replace; regex: boolean };

/** The Replace field, what it would do, what it did, and the way back. */
export const ReplaceBar: FC<ReplaceBarProps> = ({ replace, regex, ...keys }) => {
  const { replacement, picks, matches, ready, shown } = replace;

  return (
    <>
      <FinderField
        className="finder-prompt field-ring"
        label="Replace with"
        placeholder={regex ? 'Replace with, $1 for a group' : 'Replace with'}
        icon={ReplaceIcon}
        value={replacement}
        onChange={replace.setReplacement}
        onEnter={replace.request}
        {...keys}
      >
        <span className="finder-count" aria-live="polite">
          {matches} in {filesText(picks.length)}
        </span>
        <Button className="button button-primary" isDisabled={!ready} onPress={replace.request}>
          Replace
          <KeyHint action="picker.replace" />
        </Button>
      </FinderField>
      {replace.stoppedEarly && (
        <p className="finder-replace-result">
          Stopped early, so only what’s listed gets replaced. Replace again for the rest.
        </p>
      )}
      {shown && (
        <p className="finder-replace-result" role="status">
          {shown.text}
          {shown.undo && (
            <Button
              className="button button-quiet"
              isDisabled={replace.pending}
              onPress={replace.undoLast}
            >
              Undo
              <KeyHint action="picker.undo-replace" />
            </Button>
          )}
        </p>
      )}
      <ConfirmDialog
        isOpen={replace.confirming}
        onOpenChange={replace.setConfirming}
        title={`Replace ${matches} matches in ${filesText(picks.length)}?`}
        confirmLabel="Replace"
        pendingLabel="Replacing…"
        pending={false}
        tone="primary"
        onConfirm={replace.go}
      >
        <p>{replacement ? `With “${replacement}”.` : 'With nothing, so they’re deleted.'}</p>
      </ConfirmDialog>
    </>
  );
};
