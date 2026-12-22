import type { FrameIconElement } from '@visor/frame-shared/icons/icons';
import { backdropParts, FRAME_BACKDROP_SIZE } from '@visor/frame-shared/weather/weather';
import type { FrameBackdropArt } from '@visor/frame-shared/weather/weather';
import { createElement } from 'react';

const VIEW_BOX = `0 0 ${FRAME_BACKDROP_SIZE.width} ${FRAME_BACKDROP_SIZE.height}`;

// SVG's attribute names as React spells them: `stroke-width` is `strokeWidth`.
const props = (attributes: Readonly<Record<string, string>>) =>
  Object.fromEntries(
    Object.entries(attributes).map(([name, value]) => [
      name.replaceAll(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()),
      value,
    ]),
  );

const draw = (elements: readonly FrameIconElement[]) =>
  elements.map(([tag, attributes], index) =>
    createElement(tag, { key: index, ...props(attributes) }),
  );

export const Backdrop = ({ art, width }: { art: FrameBackdropArt; width: number }) => {
  const { shapes, ground } = backdropParts(art);

  return (
    <div className="weather-backdrop" aria-hidden="true">
      {ground.length > 0 && (
        <svg className="weather-ground" viewBox={VIEW_BOX} preserveAspectRatio="none">
          {draw(ground)}
        </svg>
      )}
      <svg
        className="weather-shapes"
        viewBox={VIEW_BOX}
        preserveAspectRatio="xMaxYMin meet"
        style={{ width: `calc(${Math.round(width)}px * var(--scale))` }}
      >
        {draw(shapes)}
      </svg>
    </div>
  );
};
