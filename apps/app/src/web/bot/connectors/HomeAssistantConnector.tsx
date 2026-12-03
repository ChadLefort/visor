import type { HomeAssistantSettingsView } from '@visor/shared/integrations/home-assistant';
import type { AgentSettings } from '@visor/shared/types';
import { Button, Input } from '@visor/ui/controls/controls';
import { HomeAssistantIcon } from '@visor/ui/marks/BrandIcons';
import { toast } from '@visor/ui/toasts/toast';
import type { FC } from 'react';
import { Label, Text, TextField } from 'react-aria-components';

import { CopyCode } from '~/web/shared/CopyCode';

import { VoiceModel } from '../VoiceModel';
import type { HomeDraft } from './connectors-draft';
import { ConnectorSection } from './ConnectorSection';
import type { ConnectorForm } from './ConnectorSection';
import { useRemoveVoiceKey, useVoiceSetup } from './home-assistant-hooks';
import { TokenField } from './TokenField';
import { VoicePeRingSettings } from './VoicePeRingSettings';

const connection = ({ tokenSet, status }: HomeAssistantSettingsView) => {
  if (!tokenSet || !status) return { state: 'off', status: 'Not set up' } as const;

  if (!status.connected) return { state: 'error', status: "Can't reach it" } as const;

  return { state: 'on', status: `Connected to ${status.location ?? 'Home Assistant'}` } as const;
};

const facts = ({ tokenSet, status, voiceKeySet }: HomeAssistantSettingsView) => {
  if (!tokenSet) return [];

  return [
    ...(status?.version ? [`Home Assistant ${status.version}`] : []),
    voiceKeySet ? 'Voice is on' : 'Voice is off',
  ];
};

const SetupCode: FC<{ code: string }> = ({ code }) => (
  <div className="voice-setup">
    <CopyCode
      label="Setup code"
      code={code}
      description="It's shown once. It holds Visor's address, a key for Home Assistant and the certificate to trust."
    />
    <ol className="voice-steps">
      <li>
        Copy <code>apps/home-assistant/custom_components/visor</code> from Visor's repository into
        Home Assistant's <code>custom_components</code> folder, or run{' '}
        <code>bun run home-assistant:copy -- host:/path/to/config</code> from a checkout. Then
        restart Home Assistant.
      </li>
      <li>
        In Home Assistant, open Settings, Devices &amp; services, Add integration, and choose Visor.
      </li>
      <li>Paste the setup code.</li>
      <li>In Settings, Voice assistants, pick Visor as an assistant's conversation agent.</li>
    </ol>
  </div>
);

type VoiceSettingsProps = {
  saved: HomeAssistantSettingsView;
  model: AgentSettings | null;
  fast: boolean;
  onChange: (patch: { model?: AgentSettings | null; fast?: boolean }) => void;
  disabled: boolean;
};

const VoiceSettings: FC<VoiceSettingsProps> = ({ saved, model, fast, onChange, disabled }) => {
  const setup = useVoiceSetup();
  const remove = useRemoveVoiceKey();
  const busy = setup.isPending || remove.isPending;

  return (
    <section className="connector-voice" aria-labelledby="voice-title">
      <h4 id="voice-title">Voice</h4>
      <p className="bot-muted">
        Talk to Visor through Home Assistant's voice assistants. Each day's requests share one chat,
        and Visor answers in a sentence or two.
      </p>
      {!saved.address && (
        <p className="bot-muted">
          Voice needs Share on this network, in Settings, Instances, so Home Assistant can reach
          Visor. Set a password in Settings first.
        </p>
      )}
      {/* Home Assistant waits on every answer, so its chats can run on a quicker model than the rest. */}
      <VoiceModel
        value={model}
        fast={fast}
        onChange={(next) => onChange({ model: next })}
        onFastChange={(next) => onChange({ fast: next })}
        disabled={disabled}
        purpose="For Home Assistant chats"
        chosen="Home Assistant chats start on this model. Saving moves today’s chat to it too."
        fallback="Home Assistant chats use your default model."
      />
      {setup.data && <SetupCode code={setup.data.setupCode} />}
      <div className="bot-card-footer">
        {saved.voiceKeySet && (
          <Button
            className="button button-quiet connector-remove"
            isDisabled={busy}
            onPress={() => {
              setup.reset();
              remove.mutate(undefined, {
                onError: (error) => toast.error("Couldn't turn off voice", { error }),
              });
            }}
          >
            Turn off voice
          </Button>
        )}
        <Button
          className={saved.voiceKeySet ? 'button' : 'button button-primary'}
          isDisabled={busy || !saved.address}
          onPress={() =>
            setup.mutate(undefined, {
              onError: (error) => toast.error("Couldn't make a voice setup code", { error }),
            })
          }
        >
          {saved.voiceKeySet ? 'New setup code' : 'Set up voice'}
        </Button>
      </div>
    </section>
  );
};

type HomeAssistantConnectorProps = {
  saved: HomeAssistantSettingsView;
  value: HomeDraft;
  onChange: (patch: Partial<HomeDraft>) => void;
  disabled: boolean;
  form: ConnectorForm;
};

export const HomeAssistantConnector: FC<HomeAssistantConnectorProps> = ({
  saved,
  value,
  onChange,
  disabled,
  form,
}) => (
  <ConnectorSection
    form={form}
    name="Home Assistant"
    icon={<HomeAssistantIcon size={20} colored />}
    {...connection(saved)}
    facts={facts(saved)}
    problem={saved.status?.error}
    description="Visor can see and control your home in chats without a project, on Discord and in crons."
  >
    <TextField
      className="field field-mono"
      value={value.url}
      onChange={(url) => onChange({ url })}
      isDisabled={disabled}
      data-setting-field
    >
      <Label>Address</Label>
      <Input placeholder="http://homeassistant.local:8123" inputMode="url" />
      <Text slot="description">Where Home Assistant opens in your browser.</Text>
    </TextField>
    <TokenField
      label="Access token"
      saved={saved.tokenSet}
      value={value}
      onChange={onChange}
      disabled={disabled}
      description="Make a long-lived access token at the bottom of the Security tab of your Home Assistant profile. Visor keeps it in its database and never shows it again."
    />
    <VoiceSettings
      saved={saved}
      model={value.model}
      fast={value.fast}
      onChange={onChange}
      disabled={disabled}
    />
    <VoicePeRingSettings
      value={value.voicePe}
      onChange={(voicePe) => onChange({ voicePe })}
      disabled={disabled || !saved.tokenSet}
    />
  </ConnectorSection>
);
