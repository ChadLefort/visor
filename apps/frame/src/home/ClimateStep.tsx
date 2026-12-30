import { Icon } from '../ui/Icon';

export const ClimateStep = ({
  by,
  off,
  nudge,
  size,
  className = 'round',
}: {
  by: 1 | -1;
  off: boolean;
  nudge: (by: 1 | -1) => void;
  size: number;
  className?: string;
}) => (
  <button
    type="button"
    className={className}
    aria-label={by < 0 ? 'Lower target' : 'Raise target'}
    disabled={off}
    onClick={() => nudge(by)}
  >
    <Icon name={by < 0 ? 'minus' : 'plus'} size={size} />
  </button>
);
