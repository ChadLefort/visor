import type { DiscordSettingsView } from '@visor/shared/integrations/discord';
import { DiscordIcon } from '@visor/ui/BrandIcons';
import { Input } from '@visor/ui/controls';
import type { FC } from 'react';
import { Label, Text, TextField } from 'react-aria-components';

import type { DiscordDraft } from './connectors-draft';
import { ConnectorSection } from './ConnectorSection';
import type { ConnectorForm } from './ConnectorSection';
import { TokenField } from './TokenField';

const connection = ({ tokenSet, status }: DiscordSettingsView) => {
  if (!tokenSet || !status) return { state: 'off', status: 'Not set up' } as const;

  if (status.error) return { state: 'error', status: "Didn't connect" } as const;

  if (!status.connected) return { state: 'off', status: 'Connecting' } as const;

  return { state: 'on', status: `Connected as ${status.bot}` } as const;
};

const facts = ({ tokenSet, allowedUsers, homeChannel }: DiscordSettingsView) => {
  if (!tokenSet) return [];

  const users = allowedUsers.length;

  return [
    `${users} allowed ${users === 1 ? 'user' : 'users'}`,
    homeChannel ? 'Crons post to the home channel' : 'No home channel',
  ];
};

type DiscordConnectorProps = {
  saved: DiscordSettingsView;
  value: DiscordDraft;
  onChange: (patch: Partial<DiscordDraft>) => void;
  disabled: boolean;
  form: ConnectorForm;
};

export const DiscordConnector: FC<DiscordConnectorProps> = ({
  saved,
  value,
  onChange,
  disabled,
  form,
}) => (
  <ConnectorSection
    form={form}
    name="Discord"
    icon={<DiscordIcon size={20} colored />}
    {...connection(saved)}
    facts={facts(saved)}
    problem={saved.status?.error}
    description="DM Visor, or mention it in a server channel to start a thread. Each DM or thread is a chat you can open here too, and /new in a DM starts a fresh one."
  >
    <TokenField
      label="Bot token"
      saved={saved.tokenSet}
      value={value}
      onChange={onChange}
      disabled={disabled}
      description="From the Bot tab in the Discord developer portal. Visor keeps it in its database and never shows it again."
    />
    <TextField
      className="field field-mono"
      value={value.users}
      onChange={(users) => onChange({ users })}
      isDisabled={disabled}
      data-setting-field
    >
      <Label>Allowed users</Label>
      <Input placeholder="123456789012345678" />
      <Text slot="description">
        Discord user IDs, separated by commas. Only these people reach Visor. With Developer Mode on
        in Discord, right-click a name and choose Copy User ID.
      </Text>
    </TextField>
    <TextField
      className="field field-mono"
      value={value.channel}
      onChange={(channel) => onChange({ channel })}
      isDisabled={disabled}
      data-setting-field
    >
      <Label>Home channel (optional)</Label>
      <Input />
      <Text slot="description">
        Where crons post their replies. Right-click a channel or DM and choose Copy Channel ID.
      </Text>
    </TextField>
  </ConnectorSection>
);
