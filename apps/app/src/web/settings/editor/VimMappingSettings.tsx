import {
  checkVimMapping,
  VIM_MAPPING_MODES,
  type VimMapping,
  type VimMappingMode,
} from '@visor/shared/code/vim-mappings';
import { definition, parseKeybindings } from '@visor/shared/keybindings';
import { Button, IconButton, Input } from '@visor/ui/controls';
import { keyLabel } from '@visor/ui/keys/keymap';
import { leaderKeysTaken } from '@visor/ui/keys/vim-leader';
import { ChevronDown, X } from 'lucide-react';
import { type FC, type KeyboardEvent, useState } from 'react';
import {
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  TextField,
} from 'react-aria-components';

import { useDashboardPart } from '@/web/data/dashboard';
import { useSaveKeybindings } from '@/web/keys/hooks';

const MODE_LABELS: Record<VimMappingMode, string> = {
  normal: 'Normal',
  insert: 'Insert',
  visual: 'Visual',
};

const isMode = (value: unknown): value is VimMappingMode =>
  VIM_MAPPING_MODES.some((mode) => mode === value);

const sameKeys = (a: VimMapping, b: VimMapping) => a.mode === b.mode && a.from === b.from;

const takeover = (mapping: VimMapping) => {
  const taken = leaderKeysTaken(mapping).map(
    (action) => `${keyLabel(action)}, ${definition(action).label}`,
  );

  return taken.length ? `Takes over ${taken.join('; ')}.` : undefined;
};

type RowProps = { mapping: VimMapping; onRemove: () => void };

const MappingRow: FC<RowProps> = ({ mapping, onRemove }) => {
  const checked = checkVimMapping(mapping);
  const taken = takeover(mapping);

  return (
    <li className="settings-vim-mapping">
      <span>{MODE_LABELS[mapping.mode]}</span>
      <kbd>{mapping.from}</kbd>
      <kbd>{mapping.to}</kbd>
      <IconButton label={`Remove ${mapping.from}`} onPress={onRemove}>
        <X size={14} />
      </IconButton>
      {'problem' in checked && (
        <p className="settings-vim-mapping-note keybind-problem" role="alert">
          {checked.problem}
        </p>
      )}
      {taken && <p className="settings-vim-mapping-note">{taken}</p>}
    </li>
  );
};

type AddProps = { onAdd: (mapping: VimMapping) => void };

// A mapping that would take a leader key waits for a second press, with what it'd take showing.
const useMappingForm = ({ onAdd }: AddProps) => {
  const [mode, setMode] = useState<VimMappingMode>('normal');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [problem, setProblem] = useState<string>();
  const [warned, setWarned] = useState<string>();

  const add = () => {
    const checked = checkVimMapping({ mode, from, to });

    if ('problem' in checked) {
      setProblem(checked.problem);

      return;
    }

    const warning = takeover(checked.mapping);

    setProblem(undefined);
    setWarned(warning);

    if (warning && warning !== warned) return;

    onAdd(checked.mapping);
    setFrom('');
    setTo('');
    setWarned(undefined);
  };

  const changing =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setProblem(undefined);
      setWarned(undefined);
    };

  return {
    mode,
    from,
    to,
    problem,
    warned,
    add,
    setMode: changing(setMode),
    setFrom: changing(setFrom),
    setTo: changing(setTo),
  };
};

type ModeSelectProps = { mode: VimMappingMode; onChange: (mode: VimMappingMode) => void };

const ModeSelect: FC<ModeSelectProps> = ({ mode, onChange }) => (
  <Select
    className="field"
    value={mode}
    onChange={(key) => {
      if (isMode(key)) onChange(key);
    }}
    data-setting-field
  >
    <Label>Mode</Label>
    <Button className="select-trigger">
      <SelectValue />
      <ChevronDown size={16} aria-hidden="true" />
    </Button>
    <Popover className="popover">
      <ListBox>
        {VIM_MAPPING_MODES.map((name) => (
          <ListBoxItem key={name} id={name} textValue={MODE_LABELS[name]}>
            {MODE_LABELS[name]}
          </ListBoxItem>
        ))}
      </ListBox>
    </Popover>
  </Select>
);

const AddMapping: FC<AddProps> = (props) => {
  const { mode, setMode, from, setFrom, to, setTo, problem, warned, add } = useMappingForm(props);

  // Enter would otherwise submit the whole Settings form. The fields take Vim's keys as typed, so
  // jj in Keys stays jj rather than leaving insert mode.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter') return;

    event.preventDefault();
    add();
  };

  return (
    <>
      <div className="settings-vim-mapping-form">
        <ModeSelect mode={mode} onChange={setMode} />
        <TextField className="field" value={from} onChange={setFrom} data-setting-field>
          <Label>Keys</Label>
          <Input noPasswordManager vim={false} placeholder="jk" onKeyDown={onKeyDown} />
        </TextField>
        <TextField className="field" value={to} onChange={setTo} data-setting-field>
          <Label>Do</Label>
          <Input noPasswordManager vim={false} placeholder="<Esc>" onKeyDown={onKeyDown} />
        </TextField>
        <Button className="button button-quiet" onPress={add}>
          {warned ? 'Add anyway' : 'Add'}
        </Button>
      </div>
      {problem && (
        <p className="keybind-problem" role="alert">
          {problem}
        </p>
      )}
      {warned && <p role="status">{warned}</p>}
    </>
  );
};

/** The owner's own Vim keys, saved with the rest of their keys rather than on this device. */
export const VimMappingSettings: FC = () => {
  const saved =
    parseKeybindings(useDashboardPart((dashboard) => dashboard.keybindings).data)?.vimMappings ??
    [];

  const save = useSaveKeybindings();

  const change = (next: (current: readonly VimMapping[]) => VimMapping[]) =>
    save.mutate((bindings) => ({ ...bindings, vimMappings: next(bindings.vimMappings ?? []) }));

  return (
    <div className="settings-vim-mappings" data-setting-id="editor.vimMappings">
      <h3>Vim mappings</h3>
      <p className="settings-section-description">Saved with your keys, for the file editor.</p>
      {saved.length > 0 && (
        <ul className="settings-vim-mapping-list">
          {saved.map((mapping) => (
            <MappingRow
              key={`${mapping.mode} ${mapping.from}`}
              mapping={mapping}
              onRemove={() =>
                change((current) => current.filter((other) => !sameKeys(other, mapping)))
              }
            />
          ))}
        </ul>
      )}
      <AddMapping
        onAdd={(mapping) =>
          change((current) => [...current.filter((other) => !sameKeys(other, mapping)), mapping])
        }
      />
    </div>
  );
};
