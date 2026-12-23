import { CodeRenderable } from '@opentui/core';
import type { DiffRenderable, Renderable } from '@opentui/core';
import { patchColors } from '@visor/cli-shared/code/Patch';
import { mix } from '@visor/cli-shared/theme/blend';
import type { CliColors } from '@visor/cli-shared/theme/colors';

import type { DiffLine } from './diff-lines';

const codeIn = (renderable: Renderable): CodeRenderable | undefined => {
  if (renderable instanceof CodeRenderable) return renderable;

  for (const child of renderable.getChildren()) {
    const code = codeIn(child);

    if (code) return code;
  }

  return undefined;
};

export const drawnLines = (diff: DiffRenderable) => codeIn(diff)?.lineInfo.lineSources ?? [];

type PaintOptions = {
  hex: CliColors;
  lines: readonly DiffLine[];
  picked: (index: number) => boolean;
  commented: (line: DiffLine) => boolean;
};

const PICKED = 0.22;
const MARKED = 0.55;

const lineColor = (hex: CliColors, line: DiffLine) => {
  const { contextBg, addedBg, removedBg } = patchColors(hex);

  if (line.old === undefined) return addedBg;

  return line.new === undefined ? removedBg : contextBg;
};

export const paintLines = (
  diff: DiffRenderable,
  { hex, lines, picked, commented }: PaintOptions,
) => {
  const colors = lines.map((line, index) => {
    const color = lineColor(hex, line);
    const content = picked(index) ? mix(color, hex.text, PICKED) : color;

    const gutter = commented(line)
      ? mix(color, hex.info, MARKED)
      : picked(index)
        ? mix(color, hex.primary, MARKED)
        : 'transparent';

    return [index, { gutter, content }] as const;
  });

  diff.setLineColors(new Map(colors));
};
