import type { FrameHomeCall } from '@visor/frame-shared/wire/frame';

import { Icon } from '../ui/Icon';

export const PlayPause = ({
  id,
  playing,
  send,
  className = 'round is-primary',
  size = 22,
}: {
  id: string;
  playing: boolean;
  send: (call: FrameHomeCall, optimistic?: string) => Promise<unknown>;
  className?: string;
  size?: number;
}) => (
  <button
    type="button"
    className={className}
    aria-label={playing ? 'Pause' : 'Play'}
    onClick={() =>
      void send({ entity: id, service: 'media_play_pause' }, playing ? 'paused' : 'playing')
    }
  >
    <Icon name={playing ? 'pause' : 'play'} size={size} />
  </button>
);
