import { cssVars } from '@visor/shared/appearance/css-vars';
import type { FC } from 'react';
import { Meter, ProgressBar } from 'react-aria-components';
import type { MeterProps, ProgressBarProps } from 'react-aria-components';

import './assets/segmented-bar.css';

type BarLook = {
  size?: 'regular' | 'large';
  color?: string;
  className?: string;
};

const barClass = (className?: string) =>
  className ? `segmented-bar ${className}` : 'segmented-bar';

const Fill: FC<{ percent: number }> = ({ percent }) => (
  <span className="segmented-bar-fill" style={cssVars({ '--bar-fill': `${percent}%` })} />
);

type SegmentedMeterProps = BarLook & Omit<MeterProps, 'children' | 'className' | 'style'>;

export const SegmentedMeter: FC<SegmentedMeterProps> = ({ size, color, className, ...meter }) => (
  <Meter {...meter} className={barClass(className)} data-size={size} style={{ color }}>
    {({ percentage }) => <Fill percent={percentage} />}
  </Meter>
);

type SegmentedProgressProps = BarLook & Omit<ProgressBarProps, 'children' | 'className' | 'style'>;

export const SegmentedProgress: FC<SegmentedProgressProps> = ({
  size,
  color,
  className,
  ...progress
}) => (
  <ProgressBar {...progress} className={barClass(className)} data-size={size} style={{ color }}>
    {({ percentage, isIndeterminate }) => (
      <Fill percent={isIndeterminate ? 100 : (percentage ?? 0)} />
    )}
  </ProgressBar>
);

type SegmentedTrackProps = BarLook & { percent?: number };

export const SegmentedTrack: FC<SegmentedTrackProps> = ({ size, color, className, percent }) => (
  <span className={barClass(className)} data-size={size} style={{ color }} aria-hidden="true">
    {percent !== undefined && <Fill percent={Math.min(100, Math.max(0, percent))} />}
  </span>
);
