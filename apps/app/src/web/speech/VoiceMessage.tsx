import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { AudioLines } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useSpokenClip, useVoiceClip } from './hooks';
import { VoicePlayer } from './VoicePlayer';

const BARS = 48;

const VoicePlaceholder: FC<{ label: string }> = ({ label }) => (
  <div className="voice-player" data-loading role="status" aria-label={label}>
    <span className="voice-play" aria-hidden="true" />
    <span className="voice-wave">
      <span className="voice-track">
        <span className="voice-bars" aria-hidden="true">
          {Array.from({ length: BARS }, (_, index) => (
            <span key={index} style={{ height: '20%' }} />
          ))}
        </span>
      </span>
    </span>
    <span className="voice-time">0:00</span>
  </div>
);

const VoiceClip: FC<{ clip: string }> = ({ clip }) => {
  const loaded = useVoiceClip(clip);

  if (loaded.data) return <VoicePlayer clip={loaded.data} label="voice message" />;

  if (loaded.error) {
    return (
      <ErrorNotice retry={() => void loaded.refetch()}>
        The voice message didn’t load. {errorText(loaded.error)}
      </ErrorNotice>
    );
  }

  return <VoicePlaceholder label="Loading voice message" />;
};

export const VoiceMessage: FC<{ clip: string; words: string }> = ({ clip, words }) => (
  <div className="voice-message">
    <VoiceClip clip={clip} />
    <p className="voice-transcript">{words}</p>
  </div>
);

export const SpokenReply: FC<{ text: string; autoPlay?: boolean }> = ({ text, autoPlay }) => {
  const spoken = useSpokenClip(text);

  if (spoken.error) {
    return <ErrorNotice retry={() => void spoken.refetch()}>{errorText(spoken.error)}</ErrorNotice>;
  }

  return spoken.data ? (
    <VoicePlayer clip={spoken.data} label="Visor’s reply" autoPlay={autoPlay} />
  ) : (
    <VoicePlaceholder label="Visor is getting ready to speak" />
  );
};

export const ListenButton: FC<{ onPress: () => void }> = ({ onPress }) => (
  <Button className="voice-listen" onPress={onPress}>
    <AudioLines size={14} aria-hidden="true" />
    Listen
  </Button>
);
