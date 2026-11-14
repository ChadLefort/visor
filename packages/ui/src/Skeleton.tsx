/* oxlint-disable react-doctor/only-export-components -- The skeleton helpers sit beside the skeleton parts. */
import type { CSSProperties } from 'react';

import './assets/loading.css';

/*
 * Skeletons are built from the real page's own classes with bones in place of the text, so they
 * take the exact shape of what's loading and the content lands where its placeholder was. A bone is
 * as tall as a line of the text it stands in for, sized from the font it inherits.
 */

// Widths that read like lines of text without lining up.
const WIDTHS = ['74%', '52%', '88%', '63%', '41%', '80%', '58%', '92%', '35%', '69%'];

export const lineWidth = (index: number) => WIDTHS[index % WIDTHS.length];

export const range = (count: number) => Array.from({ length: count }, (_, index) => index);

type BoneProps = {
  /** Fills its line when left out, except in a row, which needs one. */
  width?: number | string;
  /** For a shape rather than a line of text, like an avatar or a field. */
  height?: number | string;
  className?: string;
};

export const Bone = ({ width, height, className }: BoneProps) => (
  <span
    className={className ? `bone ${className}` : 'bone'}
    style={{ width, height }}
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

/** A skeleton's root: announced as loading, and shown only after a beat so a quick load never flashes. */
export const skeleton = (label: string) =>
  ({ role: 'status', 'aria-label': label, 'aria-busy': true, 'data-skeleton': '' }) as const;

/** Staggers a group's breathing, so a wave runs down the skeleton. */
export const wave = (index: number) => ({ '--i': index }) as CSSProperties;
