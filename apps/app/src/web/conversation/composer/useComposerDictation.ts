import { useCommands } from '@visor/ui/commands/registry';
import { Mic } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

import { usePaneCovered } from '~/web/panes/window/usePaneCovered';
import { useSpeechReady } from '~/web/speech/hooks';
import { useDictation } from '~/web/speech/useDictation';
import { useVoiceMode } from '~/web/speech/useVoiceMode';

import type { ComposerField } from './ComposerEditor';

const DICTATE_COMMAND = 'composer.dictate';

export type VoiceModeSwitch = { on: boolean; end: () => void };

// oxlint-disable-next-line visor/comments -- Vim and the page also take Escape, so this hears it first, from anywhere, while the mic listens
const useCancelOnEscape = (listening: boolean, cancel: () => void) => {
  useEffect(() => {
    if (!listening) return;

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;

      event.preventDefault();
      event.stopPropagation();
      cancel();
    };

    window.addEventListener('keydown', onKey, true);

    return () => window.removeEventListener('keydown', onKey, true);
  }, [listening, cancel]);
};

type Options = {
  field: RefObject<ComposerField | null>;
  onVoice?: (content: string) => void;
  voiceMode?: VoiceModeSwitch;
};

export const useComposerDictation = ({ field, onVoice, voiceMode }: Options) => {
  const state = useSpeechReady()?.dictation;
  const available = state !== undefined && state !== 'unavailable';

  const refocus = useRef(false);
  const covered = usePaneCovered();

  const dictation = useDictation((heard) => {
    field.current?.dictate(heard);
    refocus.current = true;
  });

  // oxlint-disable-next-line visor/comments -- a display: none element can't take focus, so the message box takes it once Whisper is done and the box is back
  useEffect(() => {
    if (dictation.phase !== 'idle' || !refocus.current) return;

    refocus.current = false;
    field.current?.focus();
  }, [dictation.phase, field]);

  const talking = Boolean(available && voiceMode?.on && onVoice);
  const voice = useVoiceMode(talking, (heard) => onVoice?.(heard));
  const listening = dictation.phase === 'recording';

  useCancelOnEscape(listening && !covered, dictation.cancel);

  useCommands(
    available
      ? [
          {
            id: DICTATE_COMMAND,
            label: talking ? (voice.muted ? 'Unmute voice mode' : 'Mute voice mode') : 'Dictate',
            icon: Mic,
            keys: 'app.dictate',
            run: talking ? voice.toggleMute : dictation.toggle,
          },
        ]
      : [],
  );

  return {
    available,
    dictation,
    voice: talking && voiceMode ? { ...voice, end: voiceMode.end } : undefined,
    active: talking || dictation.phase !== 'idle',
    error: talking ? voice.error : dictation.error,
  };
};

export type ComposerDictation = ReturnType<typeof useComposerDictation>;
