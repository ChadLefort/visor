import { MEMORY_WORDS } from '@visor/shared/agents/memory';
import type { MemoryEntry, MemorySummary } from '@visor/shared/agents/memory';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { toast } from '@visor/ui/toasts/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Check, Plus, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FC, RefObject } from 'react';
import { Button } from 'react-aria-components';

import { Markdown } from '~/web/shared/markdown/Markdown';

import { EntryEditor } from './EntryEditor';
import { changeFailed, useChangeEntry, useKeepEntry } from './memory-api';

// The review's reason is the model's own words, so it only ever shows as text.
const EntryStatus: FC<{ entry: MemoryEntry }> = ({ entry }) => {
  if (entry.flagged && (entry.verdict === 'outdated' || entry.verdict === 'repeated')) {
    return (
      <p className="memory-entry-status" data-flagged>
        <TriangleAlert size={14} aria-hidden="true" />
        <span>
          <strong>{MEMORY_WORDS.verdicts[entry.verdict]}</strong> {entry.reason}
        </span>
      </p>
    );
  }

  if (entry.kept) return <p className="memory-entry-status">{MEMORY_WORDS.kept}</p>;

  if (entry.verdict === 'current') {
    return (
      <p className="memory-entry-status">
        <Check size={14} aria-hidden="true" />
        {MEMORY_WORDS.verdicts.current}
      </p>
    );
  }

  if (entry.verdict === 'unknown') {
    return <p className="memory-entry-status">{MEMORY_WORDS.verdicts.unknown}</p>;
  }

  return null;
};

type EntryActions = {
  locked: boolean;
  onKeep: (entry: MemoryEntry) => void;
  onEdit: (entry: MemoryEntry) => void;
  onRemove: (entry: MemoryEntry) => void;
};

const EntryItem: FC<EntryActions & { entry: MemoryEntry }> = ({ entry, locked, ...actions }) => {
  const { flagged } = entry;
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

export type Editing = string | undefined;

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
  entryLimit: number;
  flaggedOnly: boolean;
  editing: Editing;
  onEdit: (editing: Editing) => void;
  onEditingChange: (on: boolean) => void;
};

const after = (shown: readonly MemoryEntry[], entry: MemoryEntry): FocusTarget => {
  const next = shown[shown.indexOf(entry) + 1];

  return next ? { first: next.text } : 'add';
};

const useEntryChanges = (memory: MemorySummary, shown: readonly MemoryEntry[], aim: Aim) => {
  const change = useChangeEntry();
  const keep = useKeepEntry();
  const busy = change.isPending || keep.isPending;

  const send = (entry: string | undefined, text: string | undefined, failed: string) =>
    change.mutateAsync({ id: memory.id, entry, text }, { onError: changeFailed(failed) });

  const keepEntry = (entry: MemoryEntry) => {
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

  const remove = (entry: MemoryEntry) => {
    aim(after(shown, entry));
    send(entry.text, undefined, "Couldn't remove the entry")
      .then(() => toast.show(`Removed from ${memory.name}`, { detail: entry.text }))
      .catch(() => aim(undefined));
  };

  return { busy, send, keepEntry, remove };
};

type AddEntryProps = {
  memory: MemorySummary;
  entryLimit: number;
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
      entryLimit={props.entryLimit}
      entries={memory.entries.map((entry) => entry.text)}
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

type RemoveEntryProps = {
  entry: MemoryEntry | undefined;
  onClose: () => void;
  onRemove: (entry: MemoryEntry) => void;
};

const RemoveEntry: FC<RemoveEntryProps> = ({ entry, onClose, onRemove }) => (
  <ConfirmDialog
    isOpen={entry !== undefined}
    onOpenChange={onClose}
    title="Remove this entry?"
    confirmLabel="Remove"
    pendingLabel="Removing…"
    onConfirm={() => {
      onClose();

      if (entry) onRemove(entry);
    }}
  >
    <p>{entry?.text}</p>
  </ConfirmDialog>
);

export const MemoryEntries: FC<MemoryEntriesProps> = ({
  memory,
  entryLimit,
  flaggedOnly,
  editing,
  onEdit,
  onEditingChange,
}) => {
  const texts = memory.entries.map((entry) => entry.text);
  const shown = flaggedOnly ? memory.entries.filter((entry) => entry.flagged) : memory.entries;
  const { list, add, aim } = useEntryFocus();
  const { busy, send, keepEntry, remove } = useEntryChanges(memory, shown, aim);
  const [removing, setRemoving] = useState<MemoryEntry>();
  const locked = busy || editing !== undefined;

  const actions: EntryActions = {
    locked,
    onKeep: keepEntry,
    onEdit: (entry) => onEdit(entry.text),
    onRemove: setRemoving,
  };

  const done = (original: string | undefined) => (saved?: string) => {
    const text = saved ?? original;

    aim(text ? { edit: text } : 'add');
    onEdit(undefined);
  };

  return (
    <>
      {memory.entries.length === 0 && editing !== 'new' && (
        <p className="settings-section-description">{MEMORY_WORDS.empty}</p>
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
              data-flagged={entry.flagged || undefined}
            >
              {editing === entry.text ? (
                <EntryEditor
                  initial={entry.text}
                  label="Edit entry"
                  limit={memory.limit}
                  entryLimit={entryLimit}
                  entries={texts}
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
        entryLimit={entryLimit}
        adding={editing === 'new'}
        disabled={locked}
        add={add}
        send={send}
        onEdit={onEdit}
        onDone={done(undefined)}
        onEditingChange={onEditingChange}
      />
      <RemoveEntry entry={removing} onClose={() => setRemoving(undefined)} onRemove={remove} />
    </>
  );
};
