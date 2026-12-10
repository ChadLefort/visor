import { DICTATION } from '@visor/shared/speech/dictation';

export type Activity = 'waiting' | 'speaking' | 'ended';

// oxlint-disable-next-line visor/comments -- set for the meter's curve on a synthetic tone, not yet tuned on a real mic
// Levels on the bars' scale, where speech fills most of a bar and a quiet room very little.
const MIN_THRESHOLD = 0.2;
const MAX_AMBIENT = 0.35;
const FLOOR_MULTIPLIER = 1.8;
const MIN_SPEECH_SECONDS = 0.15;
const DIP_SECONDS = 0.2;

export const speechActivity = () => {
  let floor: number | undefined;
  let started: number | undefined;
  let lastAbove = 0;
  let lastSpeech = 0;
  let firstSpeech = 0;
  let spoke = false;

  const quiet = (level: number, at: number) => {
    if (at - lastAbove > DIP_SECONDS) started = undefined;

    if (!spoke && floor !== undefined) floor = floor * 0.9 + level * 0.1;
  };

  return (level: number, at: number): Activity => {
    if (floor === undefined && level < MAX_AMBIENT) floor = level;

    if (level >= Math.max(MIN_THRESHOLD, (floor ?? 0) * FLOOR_MULTIPLIER)) {
      started ??= at;
      lastAbove = at;

      if (at - started >= MIN_SPEECH_SECONDS) {
        if (!spoke) firstSpeech = started;

        spoke = true;
        lastSpeech = at;
      }
    } else quiet(level, at);

    if (!spoke) return 'waiting';

    const { pauseSeconds, maxSeconds } = DICTATION.turn;

    return at - lastSpeech >= pauseSeconds || at - firstSpeech >= maxSeconds ? 'ended' : 'speaking';
  };
};
