import { useEffect, useRef, useState } from 'react';

import { DotCanvas } from '../dither/DotCanvas';
import { inksOf } from '../dither/inks';
import type { Inks } from '../dither/inks';
import panes from '../media/panes.webp';
import { cellsOf } from '../pictures/cells';
import type { Cells } from '../pictures/cells';
import { cellsIn, developer } from '../pictures/develop';
import { edgeOf } from '../pictures/edge';
import { arrangePanes } from './pane-dots';
import { layoutAt, sharpAt } from './panes-timeline';

interface Ready {
  cells: Cells;
  inks: Inks;
  draw: ReturnType<typeof developer>;
}

const GLOW = edgeOf({ corner: 4 });

export const PanesPicture = ({ t }: { t: number }) => {
  const image = useRef<HTMLImageElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState<Ready>();

  useEffect(() => {
    const picture = image.current;

    if (!picture) return;

    const measure = async () => {
      await picture.decode();

      if (!canvas.current) return;

      const { columns, rows } = cellsIn(picture);
      const cells = cellsOf(picture, columns, rows);

      setReady({
        cells,
        inks: inksOf(canvas.current),
        draw: developer(canvas.current, picture, cells),
      });
    };

    const resized = new ResizeObserver(() => {
      measure().catch(() => setReady(undefined));
    });

    resized.observe(picture);

    return () => resized.disconnect();
  }, []);

  const sharp = sharpAt(t);
  const { drag, browser, terminal } = layoutAt(t);

  useEffect(() => {
    if (!ready) return;

    ready.draw(
      { dotted: 1, sharp },
      arrangePanes(ready.cells, ready.inks, { drag, browser, terminal }),
    );
  }, [ready, sharp, drag, browser, terminal]);

  return (
    <div className="picture" data-seen="true">
      <DotCanvas className="picture-edge" scene={GLOW} />
      <img
        ref={image}
        className={sharp === 1 ? 'sharp' : ''}
        src={panes.src}
        alt="A chat, a browser and a terminal side by side in Visor"
        crossOrigin="anonymous"
        width={panes.width}
        height={panes.height}
      />
      <canvas ref={canvas} className="picture-dots" aria-hidden="true" />
    </div>
  );
};
