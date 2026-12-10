import { DICTATION, pushLevel } from '@visor/shared/speech/dictation';
import { errorText } from '@visor/ui/api';
import { useEffect, useRef, useState } from 'react';

import { microphoneError, openMicrophone } from './microphone';
import type { Microphone, Recording } from './microphone';
import { hush } from './playback';
import { transcribe } from './transcribe';

export type DictationPhase = 'idle' | 'starting' | 'recording' | 'preparing' | 'transcribing';

export const RESTING = Array.from({ length: DICTATION.bars }, () => 0.1);
export const LEVEL_MS = 60;
const NOTHING_HEARD = 'Visor didn’t catch any words. Try again a little closer to the mic.';

type Session = {
  microphone: Microphone;
  recording: Recording;
  meter: ReturnType<typeof setInterval>;
};

const endSession = (session: Session | undefined) => {
  if (!session) return;

  clearInterval(session.meter);
  session.microphone.close();
};

export const useDictation = (onHeard: (text: string) => void) => {
  const [phase, setPhase] = useState<DictationPhase>('idle');
  const [levels, setLevels] = useState<number[]>(RESTING);
  const [problem, setProblem] = useState<string>();
  const session = useRef<Session>(undefined);
  // oxlint-disable-next-line visor/comments -- getUserMedia resolves after its prompt, which can outlast the composer
  // Each start, cancel and unmount moves this on, so a mic that opens late for one that's gone closes.
  const attempt = useRef(0);
  const heard = useRef(onHeard);

  useEffect(() => {
    heard.current = onHeard;
  });

  useEffect(
    () => () => {
      attempt.current += 1;
      session.current?.recording.discard();
      endSession(session.current);
    },
    [],
  );

  const start = async () => {
    const mine = ++attempt.current;

    setPhase('starting');
    setProblem(undefined);
    hush();

    const microphone = await openMicrophone();

    if (mine !== attempt.current) {
      microphone?.close();

      return;
    }

    if (!microphone) {
      setProblem(microphoneError());
      setPhase('idle');

      return;
    }

    session.current = {
      microphone,
      recording: microphone.record(),
      meter: setInterval(() => setLevels((now) => pushLevel(now, microphone.level())), LEVEL_MS),
    };
    setPhase('recording');
  };

  const finish = async () => {
    const current = session.current;

    if (!current) return;

    session.current = undefined;

    const audio = await current.recording.stop();

    endSession(current);
    setLevels(RESTING);
    setPhase('transcribing');

    try {
      const text = await transcribe(audio, (waiting) =>
        setPhase(waiting ? 'preparing' : 'transcribing'),
      );

      if (text) heard.current(text);
      else setProblem(NOTHING_HEARD);
    } catch (error) {
      setProblem(errorText(error));
    }

    setPhase('idle');
  };

  const cancel = () => {
    attempt.current += 1;
    session.current?.recording.discard();
    endSession(session.current);
    session.current = undefined;
    setLevels(RESTING);
    setPhase('idle');
  };

  return {
    phase,
    levels,
    error: problem,
    start: () => void start(),
    finish: () => void finish(),
    cancel,
    toggle: () => {
      if (phase === 'idle') void start();
      else if (phase === 'recording') void finish();
    },
  };
};
