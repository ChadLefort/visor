import { useLocation } from '@tanstack/react-router';
import { GLOW_DOT } from '@visor/brand/dither/glow';
import loose from '@visor/brand/dither/loose-dots.json';
import { StillDots } from '@visor/ui/marks/StillDots';
import type { FC } from 'react';

import './window-dots.css';

const width = loose.columns * GLOW_DOT;
const height = loose.rows * GLOW_DOT;

export const CoverDots: FC = () => (
  <svg className="window-dots" shapeRendering="crispEdges" focusable="false" aria-hidden="true">
    <use href="#loose-dots" />
  </svg>
);

export const PageDots: FC = () => {
  const code = useLocation({ select: ({ pathname }) => pathname.startsWith('/code') });

  if (code) return null;

  return (
    <svg className="window-dots" shapeRendering="crispEdges" focusable="false" aria-hidden="true">
      <StillDots id="loose-dots" paths={loose.paths} />
      <use href="#loose-dots" x={width} />
      <use href="#loose-dots" y={height} />
      <use href="#loose-dots" x={width} y={height} />
    </svg>
  );
};
