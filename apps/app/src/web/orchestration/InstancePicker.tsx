import { worksInVm } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { SplitLine } from '@visor/shared/workflow/orchestration';
import { InstanceBadge } from '@visor/ui/marks/InstanceBadge';
import { ResponsiveSelectPopover } from '@visor/ui/responsive/ResponsivePopover';
import { ChevronDown, Monitor } from 'lucide-react';
import type { FC } from 'react';
import { Button, ListBox, ListBoxItem, Select, SelectValue } from 'react-aria-components';
import type { PopoverProps } from 'react-aria-components';

import { useInstanceChoices } from './instances';
import type { InstanceChoice } from './instances';
import './assets/instances.css';

type Offered = Pick<InstanceChoice, 'url' | 'name' | 'color' | 'icon' | 'status' | 'pickable'>;

export const InstanceOption: FC<{ choice: Offered }> = ({ choice }) => (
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
  choices: readonly Offered[];
  value: string | undefined;
  onChange: (instance: string | undefined) => void;
  isDisabled?: boolean;
  placement?: PopoverProps['placement'];
};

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
      value={chosen ? chosen.url : HERE}
      isDisabled={isDisabled}
      disabledKeys={choices.filter((choice) => !choice.pickable).map((choice) => choice.url)}
      onChange={(key) => {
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
  orchestrator: Pick<Ticket, 'repository' | 'workspace'>;
  onChange: (change: Pick<SplitLine, 'instance'>) => void;
};

export const InstancePicker: FC<InstancePickerProps> = ({ line, orchestrator, onChange }) => {
  const { choices } = useInstanceChoices(
    line.project ?? orchestrator.repository,
    worksInVm(orchestrator),
  );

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
