import { useQuery } from '@tanstack/react-query';
import type {
  HomeAssistantSettingsView,
  HomeAssistantUpdate,
  VoicePeRing,
} from '@visor/shared/integrations/home-assistant';
import { Segment } from '@visor/ui/controls/controls';
import { UnitNumberField } from '@visor/ui/forms/UnitNumberField';
import { useState } from 'react';
import type { FC } from 'react';
import { Button, Label, RadioGroup } from 'react-aria-components';

import { ModelField } from '~/web/runs/model/ModelField';
import { SettingSwitch } from '~/web/settings/SettingSwitch';
import { CopyCode } from '~/web/shared/CopyCode';
import { mutateWithRetry } from '~/web/shared/mutate-with-retry';

import { connectorOptions, useSaveConnector } from './connector-hooks';
import { useRemoveVoiceKey, useVoiceSetup } from './home-assistant-hooks';

const SetupCode: FC<{ code: string }> = ({ code }) => (
  <div className="connector-setup-code">
    <CopyCode
      label="Setup code"
      code={code}
      description="It's shown once. It holds Visor's address, a key for Home Assistant and the certificate to trust."
    />
    <ol className="connector-steps">
      <li>
        Copy <code>apps/home-assistant/custom_components/visor</code> from Visor's repository into
        Home Assistant's <code>custom_components</code> directory, or run{' '}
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

type HomeSettings = Pick<HomeAssistantUpdate, 'model' | 'fast' | 'voicePe'>;

type VoiceProps = {
  saved: HomeAssistantSettingsView;
  onChange: (settings: HomeSettings, failed: string) => void;
};

const Voice: FC<Pick<VoiceProps, 'saved'> & Partial<VoiceProps>> = ({ saved, onChange }) => {
  const setup = useVoiceSetup();
  const remove = useRemoveVoiceKey();
  const busy = setup.isPending || remove.isPending;
  const on = setup.isPending || (saved.voiceKeySet && !remove.isPending);
  const makeCode = () => mutateWithRetry(setup.mutate, undefined, "Couldn't make a setup code");

  return (
    <section className="connector-section" aria-label="Voice">
      <SettingSwitch
        label="Voice"
        description="Home Assistant's voice assistants answer with Visor. Each day's requests share one chat."
        isSelected={on}
        isDisabled={busy || (!on && !saved.address)}
        onChange={(next) => {
          if (next) return makeCode();

          setup.reset();
          mutateWithRetry(remove.mutate, undefined, "Couldn't turn off voice");
        }}
      />
      {!saved.address && (
        <p>
          Voice needs Share on this network, in Settings, Instances, so Home Assistant can reach
          Visor. Set a password in Settings first.
        </p>
      )}
      {setup.data && <SetupCode code={setup.data.setupCode} />}
      {on && (
        <>
          {onChange && (
            <ModelField
              value={saved.model ?? null}
              fast={saved.fast}
              onChange={(model) => onChange({ model }, "Couldn't change the voice model")}
              onFastChange={(fast) => onChange({ fast }, "Couldn't change fast mode")}
              disabled={false}
              purpose="For Home Assistant chats"
              chosen="Home Assistant chats start on this model. Changing it moves today's chat to it too."
              fallback="Home Assistant chats use your default model."
            />
          )}
          <Button
            className="button connector-voice-code"
            isDisabled={busy || !saved.address}
            onPress={makeCode}
          >
            New setup code
          </Button>
        </>
      )}
    </section>
  );
};

const VoicePe: FC<VoiceProps> = ({ saved: { voicePe }, onChange }) => {
  const change = (ring: Partial<VoicePeRing>) =>
    onChange({ voicePe: { ...voicePe, ...ring } }, "Couldn't change the light ring");

  return (
    <section className="connector-section" aria-label="Voice PE light ring">
      <SettingSwitch
        label="Voice PE light ring"
        description="Each Home Assistant Voice PE lights its ring in your theme's accent when it hears you."
        isSelected={voicePe.enabled}
        onChange={(enabled) => change({ enabled })}
      />
      {voicePe.enabled && (
        <>
          <div className="connector-ring">
            <RadioGroup
              className="field"
              value={voicePe.idle}
              orientation="horizontal"
              onChange={(idle) => {
                if (idle === 'off' || idle === 'glow') change({ idle });
              }}
            >
              <Label>While idle</Label>
              <div className="segmented">
                <Segment value="off">Off</Segment>
                <Segment value="glow">Glow</Segment>
              </div>
            </RadioGroup>
            <UnitNumberField
              label="Brightness"
              unit="%"
              minValue={1}
              maxValue={100}
              step={1}
              value={voicePe.brightness}
              onChange={(brightness) => {
                if (Number.isFinite(brightness)) change({ brightness: Math.round(brightness) });
              }}
              isDisabled={false}
              description="The glow and the voice animations both use it."
            />
          </div>
          <p>
            Visor's firmware for the Voice PE also moves the ring like Visor and shows errors in
            your theme's danger color. See Home Assistant voice in Visor's docs.
          </p>
        </>
      )}
    </section>
  );
};

export const HomeAssistantVoice: FC = () => {
  const { data } = useQuery(connectorOptions('home-assistant'));
  const save = useSaveConnector('home-assistant');
  const [hadVoice] = useState(data?.voiceKeySet);
  const unset = data?.connection.state === 'off';

  if (!data || (unset && !hadVoice)) return null;

  const { url } = data;
  const pending: HomeSettings = save.isPending ? save.variables : {};
  const model = pending.model === undefined ? data.model : (pending.model ?? undefined);
  const saved = { ...data, ...pending, model };

  const change: VoiceProps['onChange'] | undefined =
    url === undefined
      ? undefined
      : (settings, failed) => mutateWithRetry(save.mutate, { url, ...settings }, failed);

  return (
    <>
      <Voice saved={saved} onChange={change} />
      {change && !unset && <VoicePe saved={saved} onChange={change} />}
    </>
  );
};
