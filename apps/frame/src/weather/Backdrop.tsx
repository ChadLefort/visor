import type { FrameIconElement } from '@visor/shared/frame-icons';
import { backdropParts, type FrameBackdropArt } from '@visor/shared/frame-weather';
import { createElement } from 'react';

// SVG's attribute names as React spells them: `stroke-width` is `strokeWidth`.
const props = (attributes: Readonly<Record<string, string>>) =>
  Object.fromEntries(
    Object.entries(attributes).map(([name, value]) => [
      name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()),
      value,
    ]),
  );

const draw = (elements: readonly FrameIconElement[]) =>
  // The art is fixed and never reorders, so a shape's place is its key.
  elements.map(([tag, attributes], index) =>
    createElement(tag, { key: index, ...props(attributes) }),
  );

/**
 * The sky behind the temperature, flat shapes on the condition's color: the ground across the
 * whole band, the rest at its top right, `width` px across, so the words at the left always read.
 * Nothing in it moves.
 */
export const Backdrop = ({ art, width }: { art: FrameBackdropArt; width: number }) => {
  const { shapes, ground } = backdropParts(art);

  return (
    <div className="weather-backdrop" aria-hidden="true">
      {ground.length > 0 && (
        <svg className="weather-ground" viewBox="0 0 296 200" preserveAspectRatio="none">
          {draw(ground)}
        </svg>
      )}
      <svg
        className="weather-shapes"
        viewBox="0 0 296 200"
        preserveAspectRatio="xMaxYMin meet"
        style={{ width: `calc(${Math.round(width)}px * var(--scale))` }}
      >
        {draw(shapes)}
      </svg>
    </div>
  );
};
