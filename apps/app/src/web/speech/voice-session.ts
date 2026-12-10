import { DICTATION, pushLevel } from '@visor/shared/speech/dictation';
import { errorText } from '@visor/ui/api';

import { microphoneError, openMicrophone } from './microphone';
import type { Microphone, Recording } from './microphone';
import { speechActivity } from './speech-activity';
import { transcribe } from './transcribe';
import { LEVEL_MS } from './useDictation';
import type { VoicePhase } from './useVoiceMode';

type Listening = {
  microphone: Microphone;
  recording?: Recording;
  heard: ReturnType<typeof speechActivity>;
  since: number;
};

export type Callbacks = {
  setPhase: (phase: VoicePhase) => void;
  setLevels: (update: (levels: number[]) => number[]) => void;
  setError: (error: string | undefined) => void;
  onTurn: (text: string) => void;
};

const seconds = (since: number) => (performance.now() - since) / 1000;

const listen = (microphone: Microphone, live: () => boolean, callbacks: Callbacks) => {
  const state: Listening = { microphone, heard: speechActivity(), since: performance.now() };

  const next = () => {
    state.recording = microphone.record();
    state.heard = speechActivity();
    state.since = performance.now();
    callbacks.setPhase('listening');
  };

  const send = async (recording: Recording) => {
    callbacks.setPhase('transcribing');

    try {
      const text = await transcribe(await recording.stop());

      if (text && live()) callbacks.onTurn(text);
    } catch (error) {
      callbacks.setError(errorText(error));
    }

    if (live()) next();
  };

  next();

  const meter = setInterval(() => {
    const level = microphone.level();
    const { recording } = state;

    callbacks.setLevels((levels) => pushLevel(levels, level));

    if (!recording) return;

    const heard = state.heard(level, seconds(state.since));

    if (heard === 'ended') {
      state.recording = undefined;
      void send(recording);
    } else if (heard === 'waiting' && seconds(state.since) > DICTATION.turn.maxSeconds) {
      recording.discard();
      next();
    }
  }, LEVEL_MS);

  return () => {
    clearInterval(meter);
    state.recording?.discard();
    microphone.close();
  };
};

export const startVoiceSession = async (live: () => boolean, callbacks: Callbacks) => {
  const microphone = await openMicrophone();

  if (!live()) {
    microphone?.close();

    return undefined;
  }

  if (!microphone) {
    callbacks.setError(microphoneError());

    return undefined;
  }

  callbacks.setError(undefined);

  return listen(microphone, live, callbacks);
};
