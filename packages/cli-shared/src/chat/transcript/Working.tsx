import { FRAME_MS, spinnerAt, useFrame } from '@visor/cli-shared/components/frames';
import { mix } from '@visor/cli-shared/theme/blend';
import { useHex } from '@visor/cli-shared/theme/colors';
import { WORKING_SHIMMER } from '@visor/shared/appearance/working-shimmer';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

const { periodMs, staggerMs, peak, rise, fall } = WORKING_SHIMMER;

const shine = (at: number) => {
  if (at < 0 || at > fall) return 0;

  return at < rise ? (peak * at) / rise : (peak * (fall - at)) / (fall - rise);
};

const elapsedText = (since: string) => {
  const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(since)) / 1000));

  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};

type WorkingProps = {
  activity: NonNullable<ConversationSnapshot['responseActivity']>;
  council?: boolean;
};

const workingLabel = ({ activity, council = false }: WorkingProps) => {
  if (activity.retryAt) return 'retrying';

  return council ? 'waiting for the council' : 'thinking';
};

export const Working = (props: WorkingProps) => {
  const { activity } = props;
  const hex = useHex();
  const frame = useFrame();
  const label = workingLabel(props);

  return (
    <text fg={hex.muted}>
      <span fg={hex.info}>{`${spinnerAt(frame)}  `}</span>
      {Array.from(label).map((letter, index) => (
        <span
          key={`${index}-${letter}`}
          fg={mix(
            hex.muted,
            hex.text,
            shine(((frame * FRAME_MS - index * staggerMs) % periodMs) / periodMs),
          )}
        >
          {letter}
        </span>
      ))}
      {activity.since && `  ${elapsedText(activity.since)}`}
    </text>
  );
};
