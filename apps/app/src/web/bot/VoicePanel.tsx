import { DICTATION } from '@visor/shared/speech/dictation';
import type { DictationModelId } from '@visor/shared/speech/dictation';
import type { SpeechStatus, VoiceId, VoiceInfo } from '@visor/shared/speech/speech';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Bone, skeleton } from '@visor/ui/feedback/Skeleton';
import { AudioLines, ChevronDown } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import {
  Button,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  SwitchButton,
  SwitchField,
} from 'react-aria-components';

import { mutateWithRetry } from '~/web/shared/mutate-with-retry';
import { useRememberedHeights, useRememberHeights } from '~/web/shared/remembered-heights';
import {
  useDownloadDictation,
  useSaveDictation,
  useSaveListen,
  useSaveVoice,
  useSpeech,
  useSpeechReady,
  useSpokenClip,
} from '~/web/speech/hooks';
import { VoicePlayer } from '~/web/speech/VoicePlayer';

const Preview: FC<{ voice: VoiceInfo }> = ({ voice }) => {
  const spoken = useSpokenClip(voice.sample, voice.id);

  if (spoken.error) return <p className="bot-muted">{errorText(spoken.error)}</p>;

  if (!spoken.data) {
    return (
      <p className="bot-muted" role="status">
        {voice.installed ? 'Warming up…' : `Downloading ${voice.name}…`}
      </p>
    );
  }

  return <VoicePlayer clip={spoken.data} label={`${voice.name} sample`} autoPlay />;
};

type VoicePickerProps = {
  voices: VoiceInfo[];
  value: VoiceId;
  onChange: (voice: VoiceId) => void;
  disabled: boolean;
};

const VoicePicker: FC<VoicePickerProps> = ({ voices, value, onChange, disabled }) => (
  <Select
    className="field voice-picker"
    value={value}
    onChange={(key) => {
      const chosen = voices.find((voice) => voice.id === key);

      if (chosen) onChange(chosen.id);
    }}
    isDisabled={disabled}
  >
    <Label>Visor speaks as</Label>
    <Button className="select-trigger">
      <SelectValue />
      <ChevronDown size={16} aria-hidden="true" />
    </Button>
    <Popover className="popover">
      <ListBox>
        {voices.map((voice) => (
          <ListBoxItem key={voice.id} id={voice.id}>
            {voice.name}
          </ListBoxItem>
        ))}
      </ListBox>
    </Popover>
  </Select>
);

const VoiceCard: FC<{ status: SpeechStatus }> = ({ status }) => {
  const [previewing, setPreviewing] = useState(false);
  const save = useSaveVoice();
  // The streamed dashboard, which every reply speaks from, so a change elsewhere shows here too.
  const chosen = useSpeechReady()?.voice ?? status.voice;
  const selected = save.isPending ? save.variables : chosen;
  const voice = status.voices.find((option) => option.id === selected);

  if (!voice) return null;

  return (
    <div className="bot-card voice-option">
      <div className="voice-about">
        <VoicePicker
          voices={status.voices}
          value={voice.id}
          onChange={(chosen) => mutateWithRetry(save.mutate, chosen, "Couldn't change the voice")}
          disabled={!status.speaking}
        />
        <span>{voice.description}</span>
        {!voice.installed && (
          <span className="voice-download">
            Downloads the first time Visor speaks as {voice.name}
          </span>
        )}
      </div>
      {previewing ? (
        <Preview key={voice.id} voice={voice} />
      ) : (
        <Button
          className="voice-listen"
          onPress={() => setPreviewing(true)}
          isDisabled={!status.speaking}
        >
          <AudioLines size={14} aria-hidden="true" />
          Preview
        </Button>
      )}
    </div>
  );
};

const modelState = (status: SpeechStatus, id: DictationModelId) => {
  if (status.dictation.installed.includes(id)) return 'downloaded';

  return status.dictation.installing.includes(id) ? 'downloading' : 'missing';
};

const MODEL_STATES = {
  downloaded: 'Downloaded',
  downloading: 'Downloading…',
  missing: 'Downloads the first time you dictate',
} as const;

const DictationCard: FC<{ status: SpeechStatus }> = ({ status }) => {
  const save = useSaveDictation();
  const download = useDownloadDictation();
  const chosen = save.isPending ? save.variables : status.dictation.model;
  const model = DICTATION.models.find((option) => option.id === chosen);
  const unavailable = status.dictation.state === 'unavailable';

  if (!model) return null;

  return (
    <div className="bot-card voice-option">
      <div className="voice-about">
        <Select
          className="field voice-picker"
          value={model.id}
          onChange={(key) => {
            const picked = DICTATION.models.find((option) => option.id === key);

            if (picked) mutateWithRetry(save.mutate, picked.id, "Couldn't change the model");
          }}
          isDisabled={unavailable}
        >
          <Label>Dictation model</Label>
          <Button className="select-trigger">
            <SelectValue />
            <ChevronDown size={16} aria-hidden="true" />
          </Button>
          <Popover className="popover">
            <ListBox>
              {DICTATION.models.map((option) => (
                <ListBoxItem key={option.id} id={option.id} textValue={option.name}>
                  {option.name} · {option.sizeLabel}
                </ListBoxItem>
              ))}
            </ListBox>
          </Popover>
        </Select>
        <span>{model.detail}</span>
        <span className="voice-download">{MODEL_STATES[modelState(status, model.id)]}</span>
        {download.error && <ErrorNotice>{errorText(download.error)}</ErrorNotice>}
      </div>
      {modelState(status, model.id) === 'missing' && (
        <Button
          className="voice-listen"
          onPress={() => download.mutate(model.id)}
          isDisabled={unavailable || download.isPending}
        >
          Download {model.sizeLabel}
        </Button>
      )}
    </div>
  );
};

const ListenLabel: FC = () => (
  <span className="voice-fast-label">
    <strong>Listen on Visor's replies</strong>
    <span>
      In every conversation, replies get a Listen button and a voice message gets a spoken reply.{' '}
      <code>/voice</code> puts one conversation in voice mode: it listens, sends when you pause and
      reads each reply aloud.
    </span>
  </span>
);

const ListenSetting: FC<{ status: SpeechStatus }> = ({ status }) => {
  const saved = useSpeechReady()?.listen ?? false;
  const save = useSaveListen();

  return (
    <div className="bot-card voice-option">
      <SwitchField
        isSelected={save.isPending ? save.variables : saved}
        onChange={(enabled) =>
          mutateWithRetry(save.mutate, enabled, `Couldn't turn ${enabled ? 'on' : 'off'} Listen`)
        }
        isDisabled={!status.speaking}
      >
        <SwitchButton className="switch voice-fast">
          <ListenLabel />
          <span className="switch-track" aria-hidden="true" />
        </SwitchButton>
      </SwitchField>
    </div>
  );
};

const SpeechSetup: FC<{ status: SpeechStatus }> = ({ status }) => {
  if (!status.missing.length) return null;

  return (
    <div className="bot-card voice-setup">
      <h3>Finish setting up speech</h3>
      <p className="bot-muted">
        Whisper hears voice messages and Piper speaks, both on this Mac. Still missing:
      </p>
      <ul>
        {status.missing.map((item) => (
          <li key={item}>
            <code>{item}</code>
          </li>
        ))}
      </ul>
    </div>
  );
};

const VoiceSkeleton: FC = () => {
  const [setup] = useRememberedHeights('bot:voice-setup') ?? [];

  return (
    <>
      <div className="bot-card voice-option" {...skeleton('Loading voices')}>
        <div className="voice-about">
          <div className="field voice-picker">
            <span className="field-label">Visor speaks as</span>
            <Bone height="var(--control-height)" className="bone-field" />
          </div>
          <span className="skeleton-stack">
            <Bone width="62%" />
            <Bone width="40%" className="bot-phone-line" />
          </span>
          <span className="voice-download skeleton-stack">
            <Bone width="34%" />
            <Bone width="30%" className="bot-phone-line" />
          </span>
        </div>
        <Bone width={78} height={23} className="bone-box" />
      </div>
      <div className="bot-card voice-option" aria-hidden="true" data-skeleton>
        <div className="voice-about">
          <div className="field voice-picker">
            <span className="field-label">Dictation model</span>
            <Bone height="var(--control-height)" className="bone-field" />
          </div>
          <Bone width="40%" />
          <Bone width="56%" className="voice-download" />
        </div>
        <Bone width={118} height={23} className="bone-box" />
      </div>
      <div className="bot-card voice-option" aria-hidden="true" data-skeleton>
        <span className="switch voice-fast">
          <ListenLabel />
          <Bone width={36} height={20} />
        </span>
      </div>
      {setup ? (
        <div
          className="bot-card voice-setup"
          aria-hidden="true"
          data-skeleton
          style={{ blockSize: setup }}
        >
          <h3>Finish setting up speech</h3>
          <span className="skeleton-stack">
            <Bone width="80%" />
            <Bone width="40%" />
          </span>
        </div>
      ) : null}
    </>
  );
};

export const VoicePanel: FC = () => {
  const speech = useSpeech();
  const [panel, setPanel] = useState<HTMLElement | null>(null);

  useRememberHeights('bot:voice-setup', speech.data ? panel : null, { items: '.voice-setup' });

  return (
    <section ref={setPanel} className="bot-panel" aria-labelledby="voice-title">
      <header className="bot-panel-heading">
        <div>
          <h2 id="voice-title">Voice</h2>
          <p>
            Dictate into any message with the mic or the dictation key, or send Visor a voice
            message on Discord, where it answers out loud.
          </p>
        </div>
      </header>
      {speech.error && <ErrorNotice>{errorText(speech.error)}</ErrorNotice>}
      {speech.isPending && <VoiceSkeleton />}
      {/* What's still missing comes last, so whether it shows or not, nothing above it moves. */}
      {speech.data && (
        <>
          <VoiceCard status={speech.data} />
          <DictationCard status={speech.data} />
          <ListenSetting status={speech.data} />
          <SpeechSetup status={speech.data} />
        </>
      )}
    </section>
  );
};
