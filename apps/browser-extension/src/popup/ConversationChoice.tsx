import { useForm } from '@tanstack/react-form';
import type { ExtensionInstance } from '@visor/shared/browser/browser-extension';
import { Button } from '@visor/ui/controls/controls';
import { InstanceBadge } from '@visor/ui/marks/InstanceBadge';
import { ChevronsUpDown } from 'lucide-react';
import type { FC } from 'react';
import {
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  RadioButton,
  RadioField,
  RadioGroup,
  Select,
  SelectValue,
} from 'react-aria-components';

import type { DiscoveredConversation } from '../popup-protocol';
import { conversationTitle } from '../protocol';

const AVAILABILITY = {
  available: { label: 'Online', state: 'online' },
  unavailable: { label: 'Offline', state: 'offline' },
  unknown: { label: 'Not checked', state: 'checking' },
};

type InstanceStatusProps = { availability: ExtensionInstance['availability'] };

const InstanceStatus: FC<InstanceStatusProps> = ({ availability }) => {
  const status = AVAILABILITY[availability];

  if (availability === 'available') {
    return (
      <span
        className="instance-status"
        data-state={status.state}
        role="img"
        aria-label={status.label}
        title={status.label}
      />
    );
  }

  return (
    <span className="instance-status-text">
      {status.label}
      <span className="instance-status" data-state={status.state} aria-hidden="true" />
    </span>
  );
};

type InstanceChoiceProps = {
  instances: ExtensionInstance[];
  origin: string;
  pairedOrigin: string;
  disabled: boolean;
  onChange: (origin: string) => void;
};

export const InstanceChoice: FC<InstanceChoiceProps> = ({
  instances,
  origin,
  pairedOrigin,
  disabled,
  onChange,
}) => (
  <Select
    className="field"
    placeholder={instances.length === 0 ? 'No instances' : 'Choose an instance'}
    value={origin || null}
    onChange={(key) => {
      if (typeof key === 'string') onChange(key);
    }}
    isDisabled={disabled || instances.length === 0}
  >
    <Label>Instance</Label>
    <Button className="select-trigger">
      <SelectValue className="instance-value" />
      <ChevronsUpDown size={14} aria-hidden="true" />
    </Button>
    <Popover className="popover instance-popover">
      <ListBox items={instances}>
        {(instance) => {
          const local = instance.url === pairedOrigin;

          return (
            <ListBoxItem
              id={instance.url}
              textValue={instance.name}
              aria-label={`${instance.name}${local ? ' (This system)' : ''}, ${AVAILABILITY[instance.availability].label}`}
              isDisabled={instance.availability === 'unavailable'}
            >
              <InstanceBadge {...instance} />
              <span className="instance-label">
                <span className="instance-name" title={instance.name}>
                  {instance.name}
                </span>
                {local && <span className="instance-local">(This system)</span>}
              </span>
              <InstanceStatus availability={instance.availability} />
            </ListBoxItem>
          );
        }}
      </ListBox>
    </Popover>
  </Select>
);

type ConversationRadiosProps = {
  conversations: DiscoveredConversation[];
  value: string;
  disabled: boolean;
  onChange: (key: string) => void;
};

const ConversationRadios: FC<ConversationRadiosProps> = ({
  conversations,
  value,
  disabled,
  onChange,
}) => (
  <RadioGroup
    className="conversation-choices field"
    // React Aria treats an empty string as a chosen value, which leaves Tab nowhere to land.
    value={value || null}
    onChange={onChange}
    isDisabled={disabled}
  >
    <Label>Conversation</Label>
    <div className="conversation-list">
      {conversations.map((item) => (
        <RadioField key={item.key} value={item.key}>
          <RadioButton className="radio-row conversation-choice">
            <span className="radio-indicator" aria-hidden="true" />
            <span className="conversation-title" title={conversationTitle(item.title)}>
              {conversationTitle(item.title)}
            </span>
          </RadioButton>
        </RadioField>
      ))}
    </div>
  </RadioGroup>
);

type ConversationChoiceProps = {
  conversations: DiscoveredConversation[];
  disabled: boolean;
  connect: (target: DiscoveredConversation) => void;
};

export const ConversationChoice: FC<ConversationChoiceProps> = ({
  conversations,
  disabled,
  connect,
}) => {
  const form = useForm({ defaultValues: { target: '' } });

  if (conversations.length === 0) {
    return (
      <p className="secondary" role="status">
        No conversations available. Open or create one in the desktop app.
      </p>
    );
  }

  return (
    <form.Field name="target">
      {(field) => {
        const target = conversations.find((item) => item.key === field.state.value);

        return (
          <>
            <ConversationRadios
              conversations={conversations}
              value={field.state.value}
              disabled={disabled}
              onChange={field.handleChange}
            />
            <Button
              className="button button-primary"
              isDisabled={disabled || !target}
              onPress={() => {
                if (target) connect(target);
              }}
            >
              Use conversation
            </Button>
          </>
        );
      }}
    </form.Field>
  );
};
