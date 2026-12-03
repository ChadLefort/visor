import type { VaultSettingsView } from '@visor/shared/integrations/vault';
import { Button, Input } from '@visor/ui/controls/controls';
import { VaultwardenIcon } from '@visor/ui/marks/BrandIcons';
import type { FC } from 'react';
import { Label, Text, TextField } from 'react-aria-components';

import type { VaultDraft } from './connectors-draft';
import { ConnectorSection } from './ConnectorSection';
import type { ConnectorForm } from './ConnectorSection';
import { TokenField } from './TokenField';

// Until the key and password are both saved there's nothing to unlock, as with a missing token.
const connection = ({ status, clientId, secretSet, passwordSet }: VaultSettingsView) => {
  if (!status || !clientId || !secretSet || !passwordSet) {
    return { state: 'off', status: 'Not set up' } as const;
  }

  if (!status.connected) return { state: 'error', status: "Can't unlock it" } as const;

  return { state: 'on', status: `Signed in as ${status.account ?? 'the agent'}` } as const;
};

const facts = ({ status }: VaultSettingsView) =>
  status?.logins === undefined
    ? []
    : [`${status.logins} ${status.logins === 1 ? 'login' : 'logins'}`];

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
      label="Client secret"
      saved={saved.secretSet}
      value={{ token: value.secret, removeToken: value.remove }}
      onChange={({ token }) => {
        if (token !== undefined) onChange({ secret: token });
      }}
      disabled={disabled}
      removable={false}
      description="Shown beside the client ID. Visor keeps it in its database and never shows it again."
    />
    <TokenField
      label="Master password"
      saved={saved.passwordSet}
      value={{ token: value.password, removeToken: value.remove }}
      onChange={({ token }) => {
        if (token !== undefined) onChange({ password: token });
      }}
      disabled={disabled}
      removable={false}
      description="The agent account's, so Visor can unlock the vault on its own, in crons and on Discord too."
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
    {...connection(saved)}
    facts={facts(saved)}
    problem={saved.status?.error}
    description="Visor signs in to sites with the agent's own Vaultwarden account in chats without a project. It fills passwords into the page without ever seeing them, and saves new logins it makes."
  >
    <TextField
      className="field field-mono"
      value={value.url}
      onChange={(url) => onChange({ url })}
      isDisabled={disabled || value.remove}
    >
      <Label>Address</Label>
      <Input placeholder="https://vault.example.com" inputMode="url" />
      <Text slot="description">Where the Vaultwarden web vault opens.</Text>
    </TextField>
    <TextField
      className="field field-mono"
      value={value.clientId}
      onChange={(clientId) => onChange({ clientId })}
      isDisabled={disabled || value.remove}
      autoComplete="off"
    >
      <Label>Client ID</Label>
      <Input placeholder="user.…" />
      <Text slot="description">
        From the agent account's Account settings, Security, Keys, View API key.
      </Text>
    </TextField>
    <VaultCredentials saved={saved} value={value} onChange={onChange} disabled={disabled} />
    <TextField
      className="field"
      value={value.collection}
      onChange={(collection) => onChange({ collection })}
      isDisabled={disabled || value.remove}
    >
      <Label>Shared collection</Label>
      <Input placeholder="Optional" />
      <Text slot="description">
        The collection you share with the agent. Logins it makes go there, so you see them too.
      </Text>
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
