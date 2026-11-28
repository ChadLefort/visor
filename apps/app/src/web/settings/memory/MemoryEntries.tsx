import { isFlagged, type MemoryEntry, type MemorySummary } from '@visor/shared/memory';
import { Button } from '@visor/ui/controls';
import { toast } from '@visor/ui/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Check, Plus, TriangleAlert } from 'lucide-react';
import { type FC, type RefObject, useEffect, useRef } from 'react';

import { Markdown } from '~/web/shared/markdown/Markdown';

import { orderedEntries } from './entries';
import { EntryEditor } from './EntryEditor';
import { changeFailed, useChangeEntry, useKeepEntry } from './memory-api';

const EMPTY_MEMORY =
  'Nothing saved yet. Visor adds entries as it learns, and you can add your own.';

const VERDICTS = { outdated: 'Outdated.', repeated: 'Repeated.' } as const;

// The review's reason is the model's own words, so it only ever shows as text.
const EntryStatus: FC<{ entry: MemoryEntry }> = ({ entry }) => {
  if (isFlagged(entry) && (entry.verdict === 'outdated' || entry.verdict === 'repeated'))
    return (
      <p className="memory-entry-status" data-flagged>
        <TriangleAlert size={14} aria-hidden="true" />
        <span>
          <strong>{VERDICTS[entry.verdict]}</strong> {entry.reason}
        </span>
      </p>
    );

  if (entry.kept) return <p className="memory-entry-status">Kept by you</p>;

  if (entry.verdict === 'current')
    return (
      <p className="memory-entry-status">
        <Check size={14} aria-hidden="true" />
        Still true
      </p>
    );

  if (entry.verdict === 'unknown')
    return <p className="memory-entry-status">Can't tell from the code. Left as it is.</p>;

  return null;
};

type EntryActions = {
  /** Another change is on its way, or an entry is being edited, so this one waits. */
  locked: boolean;
  onKeep: (entry: MemoryEntry) => void;
  onEdit: (entry: MemoryEntry) => void;
  onRemove: (entry: MemoryEntry) => void;
};

const EntryItem: FC<EntryActions & { entry: MemoryEntry }> = ({ entry, locked, ...actions }) => {
  const flagged = isFlagged(entry);
  const tone = flagged ? 'button' : 'button button-quiet';

  return (
    <>
      <Markdown className="memory-entry-text" text={entry.text} imagePolicy="none" />
      <EntryStatus entry={entry} />
      <div className="memory-entry-actions">
        {flagged && (
          <Button
            className="button"
            isDisabled={locked}
            onPress={() => actions.onKeep(entry)}
            {...{ [VIM.item]: true }}
          >
            Keep
          </Button>
        )}
        <Button
          className={tone}
          isDisabled={locked}
          onPress={() => actions.onEdit(entry)}
          data-action="edit"
          {...(flagged ? {} : { [VIM.item]: true })}
        >
          Edit
        </Button>
        <Button className={tone} isDisabled={locked} onPress={() => actions.onRemove(entry)}>
          Remove
        </Button>
      </div>
    </>
  );
};

export type Editing = string | 'new' | undefined;

/** Where focus goes once a change lands: an entry's Edit, an entry's first action, or Add entry. */
type FocusTarget = { edit: string } | { first: string } | 'add';

const buttonFor = (list: HTMLElement | null, target: Exclude<FocusTarget, 'add'>) => {
  const text = 'edit' in target ? target.edit : target.first;

  const row = [...(list?.querySelectorAll<HTMLElement>('.memory-entry') ?? [])].find(
    (each) => each.dataset.entry === text,
  );

  return row?.querySelector<HTMLButtonElement>(
    'edit' in target ? '[data-action="edit"]' : '.memory-entry-actions button',
  );
};

// As in Keyboard, a button that goes away hands focus on. Where to is set when the owner acts, and
// each render after looks for it, until the change has landed and the actions are back on.
const useEntryFocus = () => {
  const want = useRef<FocusTarget>(undefined);
  const list = useRef<HTMLUListElement>(null);
  const add = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const target = want.current;

    if (!target) return;

    const button = target === 'add' ? add.current : buttonFor(list.current, target);

    if (!button || button.disabled) return;

    want.current = undefined;
    button.focus();
  });

  const aim = (target: FocusTarget | undefined) => {
    want.current = target;
  };

  return { list, add, aim };
};

type Aim = ReturnType<typeof useEntryFocus>['aim'];

type MemoryEntriesProps = {
  memory: MemorySummary;
  flaggedOnly: boolean;
  /** The entry being edited, by its text, or a new one. */
  editing: Editing;
  onEdit: (editing: Editing) => void;
  onEditingChange: (on: boolean) => void;
};

// What comes after an entry that's about to leave the list, or Add entry when nothing does.
const after = (shown: readonly MemoryEntry[], entry: MemoryEntry): FocusTarget => {
  const next = shown[shown.indexOf(entry) + 1];

  return next ? { first: next.text } : 'add';
};

// Each change names one entry by its text as this page read it, so nothing it hasn't read is lost.
const useEntryChanges = (memory: MemorySummary, aim: Aim) => {
  const change = useChangeEntry();
  const keep = useKeepEntry();
  const busy = change.isPending || keep.isPending;

  const send = (entry: string | undefined, text: string | undefined, failed: string) =>
    change.mutateAsync({ id: memory.id, entry, text }, { onError: changeFailed(failed) });

  const keepEntry = (shown: readonly MemoryEntry[], entry: MemoryEntry) => {
    aim(after(shown, entry));
    keep.mutate(
      { id: memory.id, entry: entry.text },
      {
        onError: (error) => {
          aim(undefined);
          changeFailed("Couldn't keep the entry")(error);
        },
      },
    );
  };

  const remove = (shown: readonly MemoryEntry[], entry: MemoryEntry) => {
    aim(after(shown, entry));
    send(entry.text, undefined, "Couldn't remove the entry")
      .then(() => toast.show(`Removed from ${memory.name}`, { detail: entry.text }))
      .catch(() => aim(undefined));
  };

  return { busy, send, keepEntry, remove };
};

type AddEntryProps = {
  memory: MemorySummary;
  adding: boolean;
  disabled: boolean;
  add: RefObject<HTMLButtonElement | null>;
  send: ReturnType<typeof useEntryChanges>['send'];
  onEdit: (editing: Editing) => void;
  onDone: (saved?: string) => void;
  onEditingChange: (on: boolean) => void;
};

const AddEntry: FC<AddEntryProps> = ({ memory, adding, disabled, add, send, ...props }) =>
  adding ? (
    <EntryEditor
      initial=""
      label="New entry"
      limit={memory.limit}
      entriesWith={(text) => [...memory.entries.map((entry) => entry.text), text]}
      onSave={(text) => send(undefined, text, "Couldn't add the entry")}
      onDone={props.onDone}
      onEditingChange={props.onEditingChange}
    />
  ) : (
    <Button
      ref={add}
      className="button button-quiet memory-add"
      isDisabled={disabled}
      onPress={() => props.onEdit('new')}
    >
      <Plus size={16} aria-hidden="true" />
      Add entry
    </Button>
  );

/** A memory's entries, flagged ones first, each kept, edited or removed in place. */
export const MemoryEntries: FC<MemoryEntriesProps> = ({
  memory,
  flaggedOnly,
  editing,
  onEdit,
  onEditingChange,
}) => {
  const texts = memory.entries.map((entry) => entry.text);
  const shown = orderedEntries(memory.entries, flaggedOnly);
  const { list, add, aim } = useEntryFocus();
  const { busy, send, keepEntry, remove } = useEntryChanges(memory, aim);
  const locked = busy || editing !== undefined;

  const actions: EntryActions = {
    locked,
    onKeep: (entry) => keepEntry(shown, entry),
    onEdit: (entry) => onEdit(entry.text),
    onRemove: (entry) => remove(shown, entry),
  };

  // Save lands on the entry's Edit as it now reads; Cancel on the one it was, or Add entry.
  const done = (original: string | undefined) => (saved?: string) => {
    const text = saved ?? original;

    aim(text ? { edit: text } : 'add');
    onEdit(undefined);
  };

  return (
    <>
      {memory.entries.length === 0 && editing !== 'new' && (
        <p className="settings-section-description">{EMPTY_MEMORY}</p>
      )}
      {shown.length > 0 && (
        <ul
          ref={list}
          className="memory-entries"
          aria-label={`${memory.name} entries`}
          {...{ [VIM.list]: true }}
        >
          {shown.map((entry) => (
            <li
              key={entry.text}
              className="memory-entry"
              data-entry={entry.text}
              data-flagged={isFlagged(entry) || undefined}
            >
              {editing === entry.text ? (
                <EntryEditor
                  initial={entry.text}
                  label="Edit entry"
                  limit={memory.limit}
                  entriesWith={(text) => texts.map((each) => (each === entry.text ? text : each))}
                  onSave={(text) => send(entry.text, text, "Couldn't save the entry")}
                  onDone={done(entry.text)}
                  onEditingChange={onEditingChange}
                />
              ) : (
                <EntryItem entry={entry} {...actions} />
              )}
            </li>
          ))}
        </ul>
      )}
      <AddEntry
        memory={memory}
        adding={editing === 'new'}
        disabled={locked}
        add={add}
        send={send}
        onEdit={onEdit}
        onDone={done(undefined)}
        onEditingChange={onEditingChange}
      />
    </>
  );
};
