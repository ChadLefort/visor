import { useDebouncer } from '@tanstack/react-pacer/debouncer';
import {
  bindingProblem,
  clashes,
  defaultKeys,
  definition,
  formatSequence,
  KEY_GROUPS,
  keyActions,
  keyLabelOf,
  keysOf,
  MAX_CHORDS,
  MAX_KEYS_PER_ACTION,
  parseKeybindings,
  sameKeys,
} from '@visor/shared/navigation/keybindings';
import type { Chord, KeyAction, Keybindings, KeyGroup } from '@visor/shared/navigation/keybindings';
import { offActions, sidebarLayout } from '@visor/shared/navigation/views';
import { objectKeys } from '@visor/shared/object-keys';
import { IconButton, Input } from '@visor/ui/controls/controls';
import { isMac, pressedChord, SEQUENCE_MS, useKeybindings } from '@visor/ui/keys/keymap';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { KeyGroupIcon } from '@visor/ui/vim/KeyGroupIcon';
import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { FC, KeyboardEvent, ReactNode, RefObject } from 'react';
import { Button, Dialog, Popover, TextField } from 'react-aria-components';
import { useStore } from 'zustand';

import { useDashboard } from '~/web/data/dashboard';
import { useSaveKeybindings } from '~/web/keys/hooks';
import { setVimPreference } from '~/web/keys/vim-preference';
import { preferences } from '~/web/preferences/store';

import { PanelFilter, SettingsPanel } from './SettingsPanel';
import { SettingSwitch } from './SettingSwitch';
import { usePinnedKeys } from './usePinnedKeys';

const GROUPS = objectKeys(KEY_GROUPS);

const labelOf = (action: KeyAction) => {
  const { label, macOnly } = definition(action);

  return macOnly ? `${label} (Mac app)` : label;
};

type RecorderProps = { action: KeyAction; onKey: (key: string) => void; onCancel: () => void };

const useKeyRecorder = ({ action, onKey, onCancel }: RecorderProps) => {
  const [chords, setChords] = useState<Chord[]>([]);
  const [problem, setProblem] = useState<string>();
  const mac = isMac();
  const { group } = definition(action);
  const sequences = KEY_GROUPS[group].kind === 'plain';
  // Off macOS, Ctrl records as Mod where the defaults use Mod.
  const ctrlAsMod = group === 'app' || group === 'editing' || group === 'mac';

  const finish = (pressed: Chord[]) => {
    const key = formatSequence(pressed);
    const why = bindingProblem(action, key);

    setChords([]);

    if (why) setProblem(why);
    else onKey(key);
  };

  const sequence = useDebouncer(finish, { wait: SEQUENCE_MS });

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    event.stopPropagation();
    sequence.cancel();

    const chord = pressedChord(event.nativeEvent, mac, ctrlAsMod);

    if (event.key === 'Escape' && chord && !chord.mod && !chord.ctrl && !chord.alt) {
      onCancel();

      return;
    }

    if (!chord) return;

    const pressed = [...chords, chord];

    if (!sequences || pressed.length === MAX_CHORDS) {
      finish(pressed);

      return;
    }

    setChords(pressed);
    setProblem(undefined);
    sequence.maybeExecute(pressed);
  };

  return { chords, problem, mac, sequences, onKeyDown };
};

const KeyRecorder: FC<RecorderProps> = (props) => {
  const { action } = props;
  const problemId = useId();
  const { chords, problem, mac, sequences, onKeyDown } = useKeyRecorder(props);

  return (
    <>
      <p className="keybind-recorder-title">Type in your key bind</p>
      <TextField
        className="keybind-recorder"
        aria-label={`New key for ${labelOf(action)}`}
        aria-describedby={problemId}
        value={chords.length ? (keyLabelOf(formatSequence(chords), mac) ?? '') : ''}
        isReadOnly
        autoFocus
      >
        <Input noPasswordManager placeholder="…" onKeyDown={onKeyDown} />
      </TextField>
      <p
        id={problemId}
        className={problem ? 'keybind-recorder-hint keybind-problem' : 'keybind-recorder-hint'}
        role={problem ? 'alert' : undefined}
      >
        {problem ??
          (sequences ? 'Two keys in a row work too, like g g. Esc cancels.' : 'Esc cancels.')}
      </p>
    </>
  );
};

type RecordKeyProps = {
  action: KeyAction;
  className: string;
  label: string;
  children: ReactNode;
  onKey: (key: string) => void;
  full?: boolean;
  triggerRef?: RefObject<HTMLButtonElement | null>;
};

const RecordKey: FC<RecordKeyProps> = ({
  action,
  className,
  label,
  children,
  onKey,
  full,
  triggerRef,
}) => {
  const [open, setOpen] = useState(false);
  const localRef = useRef<HTMLButtonElement>(null);
  const anchorRef = triggerRef ?? localRef;

  return (
    <>
      <Button
        ref={anchorRef}
        className={className}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onPress={() => setOpen((current) => !current)}
      >
        {children}
      </Button>
      {open && (
        <Popover
          triggerRef={anchorRef}
          isOpen
          onOpenChange={setOpen}
          className="keybind-popover"
          placement="top"
          offset={8}
        >
          <Dialog className="keybind-dialog" aria-label={label}>
            {full ? (
              <p className="keybind-recorder-hint">
                {MAX_KEYS_PER_ACTION} keys is the most. Remove one to add another.
              </p>
            ) : (
              <KeyRecorder
                action={action}
                onCancel={() => setOpen(false)}
                onKey={(key) => {
                  setOpen(false);
                  onKey(key);
                }}
              />
            )}
          </Dialog>
        </Popover>
      )}
    </>
  );
};

type KeysChange = (keys: string[]) => string[] | undefined;

type KeyRowProps = {
  action: KeyAction;
  bindings: Keybindings;
  desktop: boolean;
  clashLabels: ReadonlyMap<KeyAction, readonly string[]>;
  onChange: (action: KeyAction, change: KeysChange) => void;
};

const useKeyRow = ({ action, bindings, desktop, clashLabels, onChange }: KeyRowProps) => {
  const keys = keysOf(bindings, action, desktop);
  const mac = isMac();
  const add = useRef<HTMLButtonElement>(null);
  // Removing a key or resetting takes away the button pressed, so focus moves to Add key.
  const refocus = useRef(false);
  const signature = keys.join('\n');

  useEffect(() => {
    if (!refocus.current) return;

    refocus.current = false;
    add.current?.focus();
  }, [signature]);

  const shared = clashLabels.get(action) ?? [];

  const change = (next: KeysChange, moveFocus = false) => {
    refocus.current = moveFocus;
    onChange(action, next);
  };

  const replace = (index: number) => (key: string) =>
    change((current) => (current.includes(key) ? current : current.with(index, key)));

  return { keys, mac, add, shared, change, replace };
};

const KeyRow: FC<KeyRowProps> = (props) => {
  const { action, bindings } = props;
  const label = labelOf(action);
  const { keys, mac, add, shared, change, replace } = useKeyRow(props);

  return (
    <li className="keybind-row" {...{ [VIM.item]: true }} tabIndex={-1}>
      <span className="keybind-label">{label}</span>
      <div className="keybind-keys">
        {keys.map((key, index) => (
          // oxlint-disable-next-line react-doctor/no-array-index-as-key -- A key keeps its place when changed, so focus stays on it.
          <span key={index} className="keybind-key">
            <RecordKey
              action={action}
              className="keybind-change"
              label={`Change ${keyLabelOf(key, mac)} for ${label}`}
              onKey={replace(index)}
            >
              <kbd>{keyLabelOf(key, mac)}</kbd>
            </RecordKey>
            <IconButton
              label={`Remove ${keyLabelOf(key, mac)} from ${label}`}
              className="keybind-remove"
              onPress={() =>
                change((current) => current.filter((existing) => existing !== key), true)
              }
            >
              <X size={14} />
            </IconButton>
          </span>
        ))}
        {!keys.length && <span className="keybind-none">None</span>}
        <RecordKey
          action={action}
          className="button button-quiet"
          label={`Add a key to ${label}`}
          full={keys.length >= MAX_KEYS_PER_ACTION}
          triggerRef={add}
          onKey={(key) =>
            change((current) =>
              current.includes(key) || current.length >= MAX_KEYS_PER_ACTION
                ? current
                : [...current, key],
            )
          }
        >
          Add key
        </RecordKey>
        {bindings[action] && (
          <Button className="button button-quiet" onPress={() => change(() => undefined, true)}>
            Reset
          </Button>
        )}
      </div>
      {shared.length > 0 && <p className="keybind-clash">Also on {shared.join(', ')}</p>}
    </li>
  );
};

type MatchOptions = { bindings: Keybindings; desktop: boolean; query: string; mac: boolean };

const matches = (action: KeyAction, { bindings, desktop, query, mac }: MatchOptions) =>
  [
    labelOf(action),
    KEY_GROUPS[definition(action).group].label,
    ...keysOf(bindings, action, desktop).map((key) => keyLabelOf(key, mac) ?? key),
  ]
    .join(' ')
    .toLowerCase()
    .includes(query);

type KeyGroupListProps = Omit<KeyRowProps, 'action'> & { group: KeyGroup; actions: KeyAction[] };

const KeyGroupList: FC<KeyGroupListProps> = ({ group, actions, ...row }) => {
  const title = useId();

  return (
    <section className="keybind-group" aria-labelledby={title}>
      <h3 id={title}>
        <KeyGroupIcon group={group} />
        {KEY_GROUPS[group].label}
      </h3>
      <ul className="keybind-list" {...{ [VIM.list]: true }}>
        {actions.map((action) => (
          <KeyRow key={action} action={action} {...row} />
        ))}
      </ul>
    </section>
  );
};

const updateBinding = (
  current: Keybindings,
  action: KeyAction,
  change: KeysChange,
  desktop: boolean,
) => {
  const keys = change([...keysOf(current, action, desktop)]);
  const next = { ...current };

  if (keys && !sameKeys(keys, defaultKeys(action, desktop))) next[action] = keys;
  else delete next[action];

  return next;
};

// Saves as it goes, apart from the Settings draft, and every device on this instance follows.
type KeyGroupsOptions = MatchOptions & { hidden: ReadonlySet<string> };

const keyGroups = ({ hidden, ...options }: KeyGroupsOptions) =>
  GROUPS.map((group) => ({
    group,
    actions: keyActions().filter(
      (action) =>
        definition(action).group === group &&
        !hidden.has(action) &&
        (!options.query || matches(action, options)),
    ),
  })).filter(({ actions }) => actions.length);

const buildClashLabels = (bindings: Keybindings, desktop: boolean) => {
  const byKey = new Map<string, KeyAction[]>();
  const allActions = keyActions();

  for (const action of allActions) {
    for (const key of keysOf(bindings, action, desktop)) {
      const list = byKey.get(key);

      if (list) list.push(action);
      else byKey.set(key, [action]);
    }
  }

  const labels = new Map<KeyAction, readonly string[]>();

  for (const [key, users] of byKey) {
    if (users.length < 2) continue;

    for (const action of users) {
      const others = clashes(bindings, action, key, desktop);

      if (!others.length) continue;

      const existing = labels.get(action);
      const next = new Set(existing);

      for (const other of others) next.add(labelOf(other));

      labels.set(action, [...next]);
    }
  }

  return labels;
};

export const KeyboardSettings: FC = () => {
  const dashboard = useDashboard().data;
  const bindings = parseKeybindings(dashboard?.keybindings) ?? {};
  const hidden = offActions(sidebarLayout(dashboard?.sidebar).off);
  const save = useSaveKeybindings();
  const [filter, setFilter] = useState('');
  const query = filter.trim().toLowerCase();
  const mac = isMac();
  const { desktop } = useKeybindings();
  const vim = useStore(preferences, (state) => state.vim);
  // The owner's own Vim mappings live here too, but in Settings, Editor, with their own controls.
  const { vimMappings, ...actionKeys } = bindings;
  const changed = Object.keys(actionKeys).length;

  const onChange = (action: KeyAction, change: KeysChange) =>
    save.mutate((current) => updateBinding(current, action, change, desktop));

  const groups = keyGroups({ bindings, desktop, query, mac, hidden });
  const clashLabels = buildClashLabels(bindings, desktop);
  const list = useRef<HTMLDivElement>(null);

  usePinnedKeys(list);

  return (
    <fieldset className="settings-section settings-keyboard" data-setting-id="keyboard.keys">
      <legend>Keyboard</legend>
      <SettingSwitch
        label="Vim mode"
        settingId="keyboard.vim"
        isSelected={vim}
        onChange={setVimPreference}
      />
      <SettingsPanel
        title="Keys"
        toolbar={
          <>
            <PanelFilter label="Keys" value={filter} onChange={setFilter} />
            <span className="settings-panel-count">
              {changed ? `${changed} changed` : 'All defaults'}
            </span>
            <Button
              className="button button-quiet"
              onPress={() => save.mutate(() => (vimMappings ? { vimMappings } : {}))}
            >
              Reset all
            </Button>
          </>
        }
      >
        <div
          ref={list}
          className="keybind-groups"
          {...{ [VIM.pane]: true, [VIM.list]: true }}
          tabIndex={-1}
        >
          {groups.map(({ group, actions }) => (
            <KeyGroupList
              key={group}
              group={group}
              actions={actions}
              bindings={bindings}
              desktop={desktop}
              clashLabels={clashLabels}
              onChange={onChange}
            />
          ))}
          {!groups.length && <p className="capability-empty">Nothing matches “{filter}”.</p>}
        </div>
      </SettingsPanel>
    </fieldset>
  );
};
