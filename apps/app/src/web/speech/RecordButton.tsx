import { IconButton } from '@visor/ui/controls';
import { LoaderCircle, Mic, Square } from 'lucide-react';
import type { FC } from 'react';

import type { useVoiceInput } from './useVoiceInput';
import './assets/voice.css';

const LABELS = {
  idle: 'Record a voice message',
  recording: 'Stop and send the voice message',
  hearing: 'Hearing your voice message',
} as const;

/** Records a voice message and sends it as soon as Whisper has heard it, like Discord. */
export const RecordButton: FC<{ voice: ReturnType<typeof useVoiceInput> }> = ({ voice }) => (
  <IconButton
    label={LABELS[voice.state]}
    className="composer-attach composer-record"
    placement="top"
    isDisabled={voice.state === 'hearing'}
    onPress={voice.toggle}
    data-state={voice.state}
  >
    {voice.state === 'idle' && <Mic size={18} />}
    {voice.state === 'recording' && <Square size={14} fill="currentColor" />}
    {voice.state === 'hearing' && <LoaderCircle size={18} className="spin" />}
  </IconButton>
);
