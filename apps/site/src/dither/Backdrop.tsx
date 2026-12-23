import './dither.css';

import { useEffect, useRef } from 'react';

import { readColors } from './colors';
import type { Color } from './colors';
import { gridAt } from './dither';
import { shadeAt } from './fields';
import type { FieldName } from './fields';
import { keepPainted } from './keep-painted';
import { spreadAt } from './spread';

const EDGE = 44;
const TINT = 0.06;
const CLEAR = 16;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const wordsIn = (canvas: HTMLCanvasElement, dot: number): Box[] => {
  const around = canvas.getBoundingClientRect();

  return [...(canvas.parentElement?.querySelectorAll('[data-words]') ?? [])].map((words) => {
    const box = words.getBoundingClientRect();

    return {
      left: (box.left - around.left) / dot,
      top: (box.top - around.top) / dot,
      right: (box.right - around.left) / dot,
      bottom: (box.bottom - around.top) / dot,
    };
  });
};

const clearOf = (boxes: Box[], x: number, y: number) =>
  boxes.reduce((least, { left, top, right, bottom }) => {
    const away = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));

    return Math.min(least, away / CLEAR);
  }, 1);

const mix = (from: Color, to: Color, share: number) =>
  from.map((channel, index) => channel + ((to[index] ?? 0) - channel) * share);

const paint = (canvas: HTMLCanvasElement, field: FieldName, words: Box[]) => {
  const context = canvas.getContext('2d');

  if (!context) return;

  const { width, height } = canvas;
  const color = readColors(canvas);
  const [page, hot] = [color('--bg-solid'), color('--hot')];
  const tint = mix(page, hot, TINT);
  const image = context.createImageData(width, height);

  for (let y = 0; y < height; y++) {
    const inside = Math.min(1, y / EDGE, (height - 1 - y) / EDGE);

    for (let x = 0; x < width; x++) {
      if (inside <= gridAt(x, y)) continue;

      const { light, strength } = shadeAt(field, x / width, y / height);
      const clear = inside * clearOf(words, x, y);
      const lit = light * clear > spreadAt(x, y);
      const dot = lit ? mix(page, hot, TINT + strength * clear) : tint;

      const at = (y * width + x) * 4;

      image.data[at] = dot[0] ?? 0;
      image.data[at + 1] = dot[1] ?? 0;
      image.data[at + 2] = dot[2] ?? 0;
      image.data[at + 3] = 255;
    }
  }

  context.putImageData(image, 0, 0);
};

export const Backdrop = ({ field }: { field: FieldName }) => {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;

    if (!canvas) return;

    return keepPainted(canvas, (dot) => paint(canvas, field, wordsIn(canvas, dot)));
  }, [field]);

  return <canvas ref={ref} className="glow" aria-hidden="true" />;
};
