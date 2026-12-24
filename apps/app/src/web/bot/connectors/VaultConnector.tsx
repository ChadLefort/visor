import { CONNECTOR_WORDS } from '@visor/shared/integrations/connector-words';
import type { VaultSettingsView } from '@visor/shared/integrations/vault';
import { Input } from '@visor/ui/controls/controls';
import { VaultwardenIcon } from '@visor/ui/marks/BrandIcons';
import type { FC } from 'react';
import { Button, Label, Text, TextField } from 'react-aria-components';

import type { VaultDraft } from './connectors-draft';
import { ConnectorSection } from './ConnectorSection';
import type { ConnectorForm } from './ConnectorSection';
import { TokenField } from './TokenField';

const { about, fields } = CONNECTOR_WORDS.vault;

type VaultConnectorProps = {
  saved: VaultSettingsView;
  value: VaultDraft;
  onChange: (patch: Partial<VaultDraft>) => void;
  disabled: boolean;
  form: ConnectorForm;
};

const VaultCredentials: FC<Omit<VaultConnectorProps, 'form'>> = ({
  saved,
  value,
  onChange,
  disabled,
}) => (
  <>
    <TokenField
      label={fields.clientSecret.title}
      saved={saved.secretSet}
      value={{ token: value.secret, removeToken: value.remove }}
      onChange={({ token }) => {
        if (token !== undefined) onChange({ secret: token });
      }}
      disabled={disabled}
      removable={false}
      description={fields.clientSecret.note}
    />
    <TokenField
      label={fields.password.title}
      saved={saved.passwordSet}
      value={{ token: value.password, removeToken: value.remove }}
      onChange={({ token }) => {
        if (token !== undefined) onChange({ password: token });
      }}
      disabled={disabled}
      removable={false}
      description={fields.password.note}
    />
  </>
);

export const VaultConnector: FC<VaultConnectorProps> = ({
  saved,
  value,
  onChange,
  disabled,
  form,
}) => (
  <ConnectorSection
    form={form}
    name="Vaultwarden"
    icon={<VaultwardenIcon size={20} colored />}
    state={saved.connection.state}
    status={saved.connection.text}
    facts={saved.facts}
    problem={saved.status?.error}
    description={about}
  >
    <TextField
      className="field field-mono"
      value={value.url}
      onChange={(url) => onChange({ url })}
      isDisabled={disabled || value.remove}
    >
      <Label>{fields.url.title}</Label>
      <Input placeholder={fields.url.prompt} inputMode="url" />
      <Text slot="description">{fields.url.note}</Text>
    </TextField>
    <TextField
      className="field field-mono"
      value={value.clientId}
      onChange={(clientId) => onChange({ clientId })}
      isDisabled={disabled || value.remove}
      autoComplete="off"
    >
      <Label>{fields.clientId.title}</Label>
      <Input placeholder={fields.clientId.prompt} />
      <Text slot="description">{fields.clientId.note}</Text>
    </TextField>
    <VaultCredentials saved={saved} value={value} onChange={onChange} disabled={disabled} />
    <TextField
      className="field"
      value={value.collection}
      onChange={(collection) => onChange({ collection })}
      isDisabled={disabled || value.remove}
    >
      <Label>{fields.collection.title}</Label>
      <Input placeholder={fields.collection.prompt} />
      <Text slot="description">{fields.collection.note}</Text>
    </TextField>
    {saved.url && (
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
