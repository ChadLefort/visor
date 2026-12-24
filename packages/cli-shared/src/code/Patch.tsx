import type { DiffRenderable } from '@opentui/core';
import { mix } from '@visor/cli-shared/theme/blend';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import { TERMINAL_LINE_TINT } from '@visor/shared/appearance/code-surfaces';
import type { Ref } from 'react';

import { useCodeColors } from './useCodeColors';

export const patchColors = ({ inputBg, success, error }: CliColors) => ({
  contextBg: inputBg,
  addedBg: mix(inputBg, success, TERMINAL_LINE_TINT),
  removedBg: mix(inputBg, error, TERMINAL_LINE_TINT),
});

type PatchProps = {
  patch: string;
  path: string;
  lineNumbers?: boolean;
  digits?: number;
  ref?: Ref<DiffRenderable>;
};

export const Patch = ({ patch, path, lineNumbers = true, digits, ref }: PatchProps) => {
  const hex = useHex();
  const colors = useCodeColors('path');

  return (
    <diff
      ref={ref}
      diff={patch}
      view="unified"
      filetype={path}
      {...colors}
      showLineNumbers={lineNumbers}
      gutter={{ minDigits: digits }}
      lineNumberFg={hex.muted}
      wrapMode="char"
      {...patchColors(hex)}
      addedSignColor={hex.success}
      removedSignColor={hex.error}
      width="100%"
    />
  );
};
