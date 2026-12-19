/* oxlint-disable react-doctor/only-export-components -- The skeleton helpers sit beside the skeleton parts. */
import { cssVars } from '@visor/shared/appearance/css-vars';
import type { CSSProperties, FC } from 'react';

import { SegmentedTrack } from './SegmentedBar';
import './assets/loading.css';

const WIDTHS = ['74%', '52%', '88%', '63%', '41%', '80%', '58%', '92%', '35%', '69%'];

export const lineWidth = (index: number) => WIDTHS[index % WIDTHS.length];

export const range = (count: number) => Array.from({ length: count }, (_, index) => index);

type BoneProps = {
  width?: number | string;
  height?: number | string;
  className?: string;
  style?: CSSProperties;
};

export const Bone = ({ width, height, className, style }: BoneProps) => (
  <span
    className={className ? `bone ${className}` : 'bone'}
    style={{ ...style, width, height }}
    aria-hidden="true"
  />
);

export const Lines = ({ count, offset = 0 }: { count: number; offset?: number }) =>
  range(count).map((index) => (
    <Bone
      key={index}
      width={count > 1 && index === count - 1 ? '42%' : lineWidth(index + offset)}
    />
  ));

export const skeleton = (label: string) =>
  ({ role: 'status', 'aria-label': label, 'aria-busy': true, 'data-skeleton': '' }) as const;

export const wave = (index: number) => cssVars({ '--i': index });

/**
 * A bone exactly as wide as `text` sets, for a fixed word like a tab's or a button's, or a value
 * remembered from the last visit: the text is laid out unseen under the bone.
 */
export const TextBone: FC<{ text: string }> = ({ text }) => (
  <span className="bone bone-text" aria-hidden="true">
    {text}
  </span>
);

export const BarBone: FC<{ className?: string }> = ({ className }) => (
  <SegmentedTrack className={className ? `bone ${className}` : 'bone'} />
);

type ButtonBoneProps = {
  label: string;
  /** Its icon's place before the label. */
  icon?: boolean;
  /** The button's own classes, so the bone takes its size; drawn quiet whatever its kind. */
  className?: string;
};

/** A button on its way: its outline at the size its label gives it, with bones for its content. */
export const ButtonBone: FC<ButtonBoneProps> = ({ label, icon = false, className = 'button' }) => (
  <span className={`${className} button-bone`} aria-hidden="true">
    {icon && <Bone width={16} height={16} className="bone-icon" />}
    <TextBone text={label} />
  </span>
);
