import { HEARTBEAT_OUTCOME_LABELS, heartbeatNever } from '@visor/shared/crons/heartbeat';
import type { HeartbeatBeat, HeartbeatView } from '@visor/shared/crons/heartbeat';

import { whenSaid } from '~/server/time/when-said';

type StatusOf = Pick<HeartbeatView, 'settings' | 'nextAt'> & { beats: HeartbeatBeat[] };

export const heartbeatStatus = ({ settings, nextAt, beats }: StatusOf, now: Date) => {
  const last = beats[0];

  const lastCheck =
    last &&
    `Last check ${whenSaid(last.at, now, settings.timeZone)}: ${HEARTBEAT_OUTCOME_LABELS[last.outcome].toLowerCase()}`;

  if (!settings.enabled) return lastCheck ?? 'Off';

  if (heartbeatNever(settings)) return 'On, but it never checks without hours or days';

  return (
    [nextAt && `Next check ${whenSaid(nextAt, now, settings.timeZone)}`, lastCheck]
      .filter(Boolean)
      .join(' · ') || 'On'
  );
};

export const beatsSaid = (beats: HeartbeatBeat[], now: Date, timeZone: string) =>
  beats.map((beat) => {
    const when = whenSaid(beat.at, now, timeZone);

    return { ...beat, when: when.charAt(0).toUpperCase() + when.slice(1) };
  });
