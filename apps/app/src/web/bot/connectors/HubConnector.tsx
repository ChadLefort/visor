import { Button, Input } from '@visor/ui/controls';
import type { FC, ReactNode } from 'react';
import { Label, Text, TextField } from 'react-aria-components';

import { ConnectorSection } from './ConnectorSection';
import { TokenField } from './TokenField';

/** A hub's address and its write-only secret: empty keeps the saved one; `remove` disconnects. */
export type HubDraft = { url: string; secret: string; remove: boolean };

type HubConnectorProps = {
  name: string;
  icon: ReactNode;
  description: ReactNode;
  /** The saved address, if any, which offers Disconnect. */
  url: string | undefined;
  secretSet: boolean;
  /** What Visor last read from it, if it's set up. */
  status: { connected: boolean; error?: string | undefined } | undefined;
  facts: string[];
  placeholder: string;
  secretLabel: string;
  secretDescription: string;
  value: HubDraft;
  onChange: (patch: Partial<HubDraft>) => void;
  disabled: boolean;
};

const connection = (secretSet: boolean, status: HubConnectorProps['status']) => {
  if (!secretSet || !status) return { state: 'off', status: 'Not set up' } as const;

  if (!status.connected) return { state: 'error', status: "Can't reach it" } as const;

  return { state: 'on', status: 'Connected' } as const;
};

/** A service Visor reads at an address with a key, like Immich or Beszel. */
export const HubConnector: FC<HubConnectorProps> = (props) => {
  const { name, value, onChange, disabled } = props;

  return (
    <ConnectorSection
      name={name}
      icon={props.icon}
      {...connection(props.secretSet, props.status)}
      facts={props.facts}
      problem={props.status?.error}
      description={props.description}
    >
      <TextField
        className="field field-mono"
        value={value.url}
        onChange={(url) => onChange({ url })}
        isDisabled={disabled || value.remove}
        data-setting-field
      >
        <Label>Address</Label>
        <Input placeholder={props.placeholder} inputMode="url" />
        <Text slot="description">Where {name} opens in your browser.</Text>
      </TextField>
      <TokenField
        label={props.secretLabel}
        saved={props.secretSet}
        value={{ token: value.secret, removeToken: value.remove }}
        onChange={({ token }) => {
          if (token !== undefined) onChange({ secret: token });
        }}
        disabled={disabled}
        removable={false}
        description={props.secretDescription}
      />
      {props.url && (
        <div className="bot-card-footer">
          <Button
            className="button button-quiet connector-remove"
            isDisabled={disabled}
            onPress={() => onChange({ remove: !value.remove })}
          >
            {value.remove ? 'Keep it' : 'Disconnect'}
          </Button>
        </div>
      )}
    </ConnectorSection>
  );
};
