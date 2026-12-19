import { IconButton } from '@visor/ui/controls/controls';
import type { MascotState } from '@visor/ui/marks/mascot-life';
import { Check, Mic, MicOff, X } from 'lucide-react';
import { ToggleButton } from 'react-aria-components';

import { DictationBar } from '~/web/speech/DictationBar';
import type { DictationPhase } from '~/web/speech/useDictation';
import type { VoicePhase } from '~/web/speech/useVoiceMode';

import type { ComposerDictation as Dictating } from './useComposerDictation';

const TRANSCRIBING = 'Transcribing (Whisper)...';

const DICTATION_LABELS: Record<DictationPhase, string> = {
  idle: '',
  starting: 'Opening the mic...',
  recording: 'Dictating...',
  preparing: 'Getting Whisper ready...',
  transcribing: TRANSCRIBING,
};

const VOICE_LABELS: Record<VoicePhase, string> = {
  off: '',
  starting: 'Opening the mic...',
  listening: 'Listening...',
  transcribing: TRANSCRIBING,
  talking: 'Visor is talking...',
  muted: 'Muted',
};

const DICTATION_MASCOT: Record<DictationPhase, MascotState> = {
  idle: 'idle',
  starting: 'idle',
  recording: 'listening',
  preparing: 'thinking',
  transcribing: 'thinking',
};

const VOICE_MASCOT: Record<VoicePhase, MascotState> = {
  off: 'idle',
  starting: 'idle',
  listening: 'listening',
  transcribing: 'thinking',
  talking: 'speaking',
  muted: 'idle',
};

const VoiceModeBar = ({ voice }: { voice: NonNullable<Dictating['voice']> }) => (
  <DictationBar
    levels={voice.levels}
    label={VOICE_LABELS[voice.phase]}
    state={voice.error ? 'error' : VOICE_MASCOT[voice.phase]}
    working={voice.phase === 'starting' || voice.phase === 'transcribing'}
  >
    <ToggleButton
      className="dictation-cancel"
      aria-label={voice.muted ? 'Unmute voice mode' : 'Mute voice mode'}
      isSelected={voice.muted}
      onChange={voice.toggleMute}
    >
      {voice.muted ? <MicOff size={16} /> : <Mic size={16} />}
    </ToggleButton>
    <IconButton label="End voice mode" className="dictation-cancel" onPress={voice.end}>
      <X size={16} />
    </IconButton>
  </DictationBar>
);

export const ComposerDictation = ({ dictating }: { dictating: Dictating }) => {
  const { dictation, voice } = dictating;

  if (voice) return <VoiceModeBar voice={voice} />;

  const recording = dictation.phase === 'recording';

  return (
    <DictationBar
      levels={dictation.levels}
      label={DICTATION_LABELS[dictation.phase]}
      state={DICTATION_MASCOT[dictation.phase]}
      working={!recording}
    >
      {recording && (
        <>
          <IconButton
            label="Cancel dictation"
            className="dictation-cancel"
            onPress={dictation.cancel}
          >
            <X size={16} />
          </IconButton>
          <IconButton
            label="Finish dictation"
            className="dictation-finish"
            onPress={dictation.finish}
          >
            <Check size={16} />
          </IconButton>
        </>
      )}
    </DictationBar>
  );
};
