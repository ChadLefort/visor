import type { ReactNode } from 'react';

/** An icon's frame: a 24 by 24 Lucide grid, stroked or filled in the text's color. */
export const Glyph = ({
  size,
  strokeWidth = 2,
  filled = false,
  children,
}: {
  size: number;
  /** Thinner for a large icon, so it keeps the weight of the small ones. */
  strokeWidth?: number;
  filled?: boolean;
  children: ReactNode;
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill={filled ? 'currentColor' : 'none'}
    stroke={filled ? 'none' : 'currentColor'}
    strokeWidth={strokeWidth}
    // Its size follows the owner's scale with the text beside it.
    style={{ width: `calc(${size}px * var(--scale))`, height: `calc(${size}px * var(--scale))` }}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    {children}
  </svg>
);
