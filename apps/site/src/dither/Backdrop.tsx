import './dither.css';

import { useEffect, useRef } from 'react';

import { readColors } from './colors';
import type { Color } from './colors';
import { gridAt } from './dither';
import { FIELDS } from './fields';
import type { FieldName } from './fields';
import { keepPainted } from './keep-painted';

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
  const [page, hot, dust] = [color('--bg-solid'), color('--hot'), color('--dim')];
  const tint = mix(page, hot, TINT);
  const image = context.createImageData(width, height);

  for (let y = 0; y < height; y++) {
    const inside = Math.min(1, y / EDGE, (height - 1 - y) / EDGE);

    for (let x = 0; x < width; x++) {
      const place = gridAt(x, y);

      if (inside <= place) continue;

      const shade = FIELDS[field](x, y, width, height);
      const clear = inside * clearOf(words, x, y);
      const lit = shade && shade.light * clear > place;
      const dot = lit ? mix(page, shade.dust ? dust : hot, TINT + shade.strength * clear) : tint;

      image.data.set([...dot, 255], (y * width + x) * 4);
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
