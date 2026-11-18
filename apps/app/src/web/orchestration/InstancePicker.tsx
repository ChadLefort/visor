import type { SplitLine } from '@visor/shared/orchestration';
import type { Ticket } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { InstanceBadge } from '@visor/ui/InstanceBadge';
import { ResponsiveSelectPopover } from '@visor/ui/ResponsivePopover';
import { ChevronDown, Monitor } from 'lucide-react';
import type { FC } from 'react';
import {
  ListBox,
  ListBoxItem,
  type PopoverProps,
  Select,
  SelectValue,
} from 'react-aria-components';

import { type InstanceChoice, useInstanceChoices } from './instances';
import './assets/instances.css';

/** An instance as a list offers it: its badge, its name, and what it can do with the work. */
export const InstanceOption: FC<{ choice: InstanceChoice }> = ({ choice }) => (
  <>
    <InstanceBadge name={choice.name} color={choice.color} icon={choice.icon} />
    <span className="instance-option-text">
      <span>{choice.name}</span>
      <span className="instance-option-status">{choice.status}</span>
    </span>
  </>
);

const HERE = 'here';

type InstanceSelectProps = {
  choices: readonly InstanceChoice[];
  /** The linked instance chosen, by its address; unset is this one. */
  value: string | undefined;
  onChange: (instance: string | undefined) => void;
  isDisabled?: boolean;
  /** Where the list opens, below the chip unless it says. */
  placement?: PopoverProps['placement'];
};

/** This instance or a linked one, each with what it can do, those that can't take it disabled. */
export const InstanceSelect: FC<InstanceSelectProps> = ({
  choices,
  value,
  onChange,
  isDisabled,
  placement,
}) => {
  const chosen = choices.find((choice) => choice.url === value);

  return (
    <Select
      aria-label="Instance"
      className="split-choice"
      selectedKey={chosen ? chosen.url : HERE}
      isDisabled={isDisabled}
      disabledKeys={choices.filter((choice) => !choice.pickable).map((choice) => choice.url)}
      onSelectionChange={(key) => {
        if (key !== null) onChange(key === HERE ? undefined : String(key));
      }}
    >
      <Button className="filter-chip split-chip">
        {chosen ? (
          <InstanceBadge name={chosen.name} color={chosen.color} icon={chosen.icon} />
        ) : (
          <Monitor size={14} aria-hidden="true" />
        )}
        <SelectValue>{chosen?.name ?? 'This instance'}</SelectValue>
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
      <ResponsiveSelectPopover
        title="Instance"
        className="popover instance-options"
        placement={placement}
      >
        <ListBox aria-label="Instances">
          <ListBoxItem id={HERE} textValue="This instance">
            This instance
          </ListBoxItem>
          {choices.map((choice) => (
            <ListBoxItem
              key={choice.url}
              id={choice.url}
              textValue={choice.name}
              className="instance-option"
            >
              <InstanceOption choice={choice} />
            </ListBoxItem>
          ))}
        </ListBox>
      </ResponsiveSelectPopover>
    </Select>
  );
};

type InstancePickerProps = {
  line: SplitLine;
  orchestrator: Pick<Ticket, 'repository'>;
  onChange: (change: Pick<SplitLine, 'instance'>) => void;
};

/**
 * Where a line runs: this instance, or one of the owner's linked ones that can take its project.
 * Shown only while this instance is linked. Another instance follows its own workflow there.
 */
export const InstancePicker: FC<InstancePickerProps> = ({ line, orchestrator, onChange }) => {
  const { choices } = useInstanceChoices(line.project ?? orchestrator.repository);
  const chosen = choices.find((choice) => choice.url === line.instance);

  if (!choices.length) return null;

  return (
    <>
      <InstanceSelect
        choices={choices}
        value={line.instance}
        onChange={(instance) => onChange({ instance })}
      />
      {chosen && (
        <p className="split-line-hint">{chosen.name} uses its own workflow for this project.</p>
      )}
    </>
  );
};
