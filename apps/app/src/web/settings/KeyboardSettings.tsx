import { useDebouncer } from '@tanstack/react-pacer/debouncer';
import {
  bindingProblem,
  type Chord,
  clashes,
  definition,
  formatSequence,
  KEY_GROUPS,
  type KeyAction,
  keyActions,
  type Keybindings,
  type KeyGroup,
  keyLabelOf,
  keysOf,
  MAX_CHORDS,
  parseKeybindings,
} from '@visor/shared/keybindings';
import { offActions, sidebarLayout } from '@visor/shared/views';
import { Button, IconButton, Input } from '@visor/ui/controls';
import { isMac, pressedChord } from '@visor/ui/keys/keymap';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { KeyGroupIcon } from '@visor/ui/vim/KeyGroupIcon';
import { X } from 'lucide-react';
import {
  type FC,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { Dialog, DialogTrigger, Popover, TextField } from 'react-aria-components';

import { useDashboard } from '~/web/data/dashboard';
import { useSaveKeybindings } from '~/web/keys/hooks';

import { PanelFilter, SettingsPanel } from './SettingsPanel';
import { usePinnedKeys } from './usePinnedKeys';

const GROUPS = Object.keys(KEY_GROUPS) as KeyGroup[];

const MAX_KEYS = 4;

const SEQUENCE_MS = 800;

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
        aria-label={`New key for ${definition(action).label}`}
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
  /** When the action has all the keys it can, the popover says so instead of recording. */
  full?: boolean;
  triggerRef?: Ref<HTMLButtonElement>;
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

  return (
    <DialogTrigger isOpen={open} onOpenChange={setOpen}>
      <Button ref={triggerRef} className={className} aria-label={label}>
        {children}
      </Button>
      <Popover className="keybind-popover" placement="top" offset={8}>
        <Dialog className="keybind-dialog" aria-label={label}>
          {full ? (
            <p className="keybind-recorder-hint">
              {MAX_KEYS} keys is the most. Remove one to add another.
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
    </DialogTrigger>
  );
};

/** Changes an action's keys from the ones saved last, so quick edits in a row all stay. */
type KeysChange = (keys: string[]) => string[] | undefined;

type KeyRowProps = {
  action: KeyAction;
  bindings: Keybindings;
  onChange: (action: KeyAction, change: KeysChange) => void;
};

const useKeyRow = ({ action, bindings, onChange }: KeyRowProps) => {
  const keys = keysOf(bindings, action);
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

  const shared = [...new Set(keys.flatMap((key) => clashes(bindings, action, key)))].map(
    (other) => definition(other).label,
  );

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
  const { label } = definition(action);
  const { keys, mac, add, shared, change, replace } = useKeyRow(props);

  return (
    <li className="keybind-row" {...{ [VIM.item]: true }} tabIndex={-1}>
      <span className="keybind-label" data-setting-label>
        {label}
      </span>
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
          full={keys.length >= MAX_KEYS}
          triggerRef={add}
          onKey={(key) =>
            change((current) =>
              current.includes(key) || current.length >= MAX_KEYS ? current : [...current, key],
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

const matches = (action: KeyAction, bindings: Keybindings, query: string, mac: boolean) =>
  [
    definition(action).label,
    KEY_GROUPS[definition(action).group].label,
    ...keysOf(bindings, action).map((key) => keyLabelOf(key, mac) ?? key),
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

const updateBinding = (current: Keybindings, action: KeyAction, change: KeysChange) => {
  const keys = change([...keysOf(current, action)]);
  const next = { ...current };

  if (keys) next[action] = keys;
  else delete next[action];

  return next;
};

// Saves as it goes, apart from the Settings draft, and every device on this instance follows.
type KeyGroupsOptions = {
  bindings: Keybindings;
  query: string;
  mac: boolean;
  /** Keys of views turned off in Settings, Sidebar, which leave with them. */
  hidden: ReadonlySet<string>;
};

const keyGroups = ({ bindings, query, mac, hidden }: KeyGroupsOptions) =>
  GROUPS.map((group) => ({
    group,
    actions: keyActions().filter(
      (action) =>
        definition(action).group === group &&
        !hidden.has(action) &&
        (!query || matches(action, bindings, query, mac)),
    ),
  })).filter(({ actions }) => actions.length);

export const KeyboardSettings: FC = () => {
  const dashboard = useDashboard().data;
  const bindings = parseKeybindings(dashboard?.keybindings) ?? {};
  const hidden = offActions(sidebarLayout(dashboard?.sidebar).off);
  const save = useSaveKeybindings();
  const [filter, setFilter] = useState('');
  const query = filter.trim().toLowerCase();
  const mac = isMac();
  // The owner's own Vim mappings live here too, but in Settings, Editor, with their own controls.
  const { vimMappings, ...actionKeys } = bindings;
  const changed = Object.keys(actionKeys).length;

  const onChange = (action: KeyAction, change: KeysChange) =>
    save.mutate((current) => updateBinding(current, action, change));

  const groups = keyGroups({ bindings, query, mac, hidden });
  const list = useRef<HTMLDivElement>(null);

  usePinnedKeys(list);

  return (
    <fieldset className="settings-section settings-keyboard" data-setting-id="keyboard.keys">
      <legend>Keyboard</legend>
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
              onChange={onChange}
            />
          ))}
          {!groups.length && <p className="capability-empty">Nothing matches “{filter}”.</p>}
        </div>
      </SettingsPanel>
    </fieldset>
  );
};
