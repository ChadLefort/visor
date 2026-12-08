import type { Connection } from '@visor/shared/integrations/connection';
import { Input } from '@visor/ui/controls/controls';
import type { FC, ReactNode } from 'react';
import { Button, Label, Text, TextField } from 'react-aria-components';

import { ConnectorSection } from './ConnectorSection';
import type { ConnectorForm } from './ConnectorSection';
import { TokenField } from './TokenField';

export type HubDraft = { url: string; secret: string; remove: boolean };

type HubConnectorProps = {
  name: string;
  icon: ReactNode;
  description: ReactNode;
  url: string | undefined;
  secretSet: boolean;
  connection: Connection;
  problem: string | undefined;
  facts: string[];
  placeholder: string;
  secretLabel: string;
  secretDescription: string;
  value: HubDraft;
  onChange: (patch: Partial<HubDraft>) => void;
  disabled: boolean;
  form: ConnectorForm;
};

export const HubConnector: FC<HubConnectorProps> = (props) => {
  const { name, value, onChange, disabled } = props;

  return (
    <ConnectorSection
      name={name}
      icon={props.icon}
      state={props.connection.state}
      status={props.connection.text}
      facts={props.facts}
      problem={props.problem}
      description={props.description}
      form={props.form}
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
