import { CONNECTOR_WORDS } from '@visor/shared/integrations/connector-words';
import type { DiscordSettingsView } from '@visor/shared/integrations/discord';
import { Input } from '@visor/ui/controls/controls';
import { DiscordIcon } from '@visor/ui/marks/BrandIcons';
import type { FC } from 'react';
import { Label, Text, TextField } from 'react-aria-components';

import type { DiscordDraft } from './connectors-draft';
import { ConnectorSection } from './ConnectorSection';
import type { ConnectorForm } from './ConnectorSection';
import { TokenField } from './TokenField';

const { about, fields } = CONNECTOR_WORDS.discord;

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
    state={saved.connection.state}
    status={saved.connection.text}
    facts={facts(saved)}
    problem={saved.status?.error}
    description={about}
  >
    <TokenField
      label={fields.token.title}
      saved={saved.tokenSet}
      value={value}
      onChange={onChange}
      disabled={disabled}
      description={fields.token.note}
    />
    <TextField
      className="field field-mono"
      value={value.channel}
      onChange={(channel) => onChange({ channel })}
      isDisabled={disabled}
    >
      <Label>{fields.homeChannel.title}</Label>
      <Input />
      <Text slot="description">{fields.homeChannel.note}</Text>
    </TextField>
  </ConnectorSection>
);
