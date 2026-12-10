import { errorText } from '@visor/ui/api';
import { useEffect, useRef, useState } from 'react';

import { useTalking } from './playback';
import { RESTING } from './useDictation';
import { startVoiceSession } from './voice-session';

export type VoicePhase = 'off' | 'starting' | 'listening' | 'transcribing' | 'talking' | 'muted';

export const useVoiceMode = (on: boolean, onTurn: (text: string) => void) => {
  const talking = useTalking();
  // oxlint-disable-next-line visor/comments -- the /voice choice persists, so a chat can open already in voice mode
  // A chat that opens already in voice mode starts muted, so the mic never opens on its own.
  const [muted, setMuted] = useState(on);
  const [wasOn, setWasOn] = useState(on);
  const [phase, setPhase] = useState<VoicePhase>('starting');
  const [levels, setLevels] = useState<number[]>(RESTING);
  const [problem, setProblem] = useState<string>();
  const turn = useRef(onTurn);

  if (on !== wasOn) {
    setWasOn(on);
    setMuted(false);
  }

  useEffect(() => {
    turn.current = onTurn;
  });

  const open = on && !muted && !talking;

  useEffect(() => {
    if (!open) return;

    let live = true;
    let stop: (() => void) | undefined;

    void startVoiceSession(() => live, {
      setPhase,
      setLevels,
      setError: setProblem,
      onTurn: (text) => turn.current(text),
    })
      .then((stopSession) => {
        if (live) stop = stopSession;
        else stopSession?.();
      })
      .catch((error: unknown) => setProblem(errorText(error)));

    return () => {
      live = false;
      stop?.();
      setLevels(RESTING);
      setPhase('starting');
    };
  }, [open]);

  const shown: VoicePhase = !on ? 'off' : muted ? 'muted' : talking ? 'talking' : phase;

  return {
    phase: shown,
    levels,
    error: problem,
    muted,
    toggleMute: () => setMuted((now) => !now),
  };
};
