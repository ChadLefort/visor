import { Zap } from 'lucide-react';
import type { FC } from 'react';
import { ToggleButton } from 'react-aria-components';

type FastToggleProps = {
  isSelected: boolean;
  isDisabled?: boolean;
  onChange: (fast: boolean) => void;
};

export const FastToggle: FC<FastToggleProps> = ({ isSelected, isDisabled, onChange }) => (
  <span
    className="runtime-segment runtime-select runtime-fast"
    data-selected={isSelected || undefined}
    title="Fast mode answers sooner for about twice the usage."
  >
    <ToggleButton
      className="runtime-control"
      isSelected={isSelected}
      isDisabled={isDisabled}
      onChange={onChange}
    >
      <Zap size={17} fill={isSelected ? 'currentColor' : 'none'} aria-hidden="true" />
      fast
    </ToggleButton>
  </span>
);
