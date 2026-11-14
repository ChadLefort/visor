import type { FrameIconElement } from '@visor/shared/frame-icons';
import type { FrameGlyphParts } from '@visor/shared/frame-weather-glyphs';
import { createElement } from 'react';

// The shapes are fixed and never reorder, so their place is their key.
const draw = (node: readonly FrameIconElement[], from = 0) =>
  node.map(([tag, attributes], index) => createElement(tag, { key: from + index, ...attributes }));

/**
 * An icon's shapes, for `Glyph` to frame: a two-tone one in two groups, each in its tone's color,
 * so partly cloudy draws its sun and its cloud apart.
 */
export const drawGlyph = (node: readonly FrameIconElement[], parts?: FrameGlyphParts) =>
  parts ? (
    <>
      <g className={`icon-${parts.tones[0]}`}>{draw(node.slice(0, parts.at))}</g>
      <g className={`icon-${parts.tones[1]}`}>{draw(node.slice(parts.at), parts.at)}</g>
    </>
  ) : (
    draw(node)
  );
