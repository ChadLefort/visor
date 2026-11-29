import type { ReactNode } from 'react';

export const Glyph = ({
  size,
  strokeWidth = 2,
  filled = false,
  children,
}: {
  size: number;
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
