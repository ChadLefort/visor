import type { DiscordSettingsView } from '@visor/shared/integrations/discord';
import { Input } from '@visor/ui/controls/controls';
import { DiscordIcon } from '@visor/ui/marks/BrandIcons';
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

const facts = ({ tokenSet, homeChannel }: DiscordSettingsView) => {
  if (!tokenSet) return [];

  return [
    'Answers only the bot’s owner',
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
    description="DM Visor, or mention it in a server channel to start a thread. It answers only you, the bot's owner on Discord. Each DM or thread is a chat you can open here too, and /new in a DM starts a fresh one."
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
