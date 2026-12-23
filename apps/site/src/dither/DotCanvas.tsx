import './dither.css';

import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

import { dither } from './dither';
import type { Dot } from './dither';
import { inksOf } from './inks';
import { keepPainted } from './keep-painted';

export type Scene = (columns: number, rows: number) => (x: number, y: number) => Dot | undefined;

const paint = (canvas: HTMLCanvasElement, scene: Scene) =>
  dither(canvas, inksOf(canvas), scene(canvas.width, canvas.height));

export const DotCanvas = ({
  scene,
  className,
  children,
}: {
  scene: Scene;
  className: string;
  children?: ReactNode;
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const shown = useRef(scene);

  useEffect(() => {
    const canvas = ref.current;

    if (!canvas) return;

    return keepPainted(canvas, () => paint(canvas, shown.current));
  }, []);

  useEffect(() => {
    shown.current = scene;

    if (ref.current?.width) paint(ref.current, scene);
  }, [scene]);

  return (
    <div className={`dots ${className}`}>
      <canvas ref={ref} className="glow" width={0} height={0} aria-hidden="true" />
      {children}
    </div>
  );
};
