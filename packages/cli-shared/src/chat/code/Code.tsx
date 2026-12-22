import { useHex } from '@visor/cli-shared/theme/colors';
import type { CodeSource } from '@visor/shared/transcript/tool-presentation';

import { useCodeColors } from './useCodeColors';

type CodeProps = { text: string; source: CodeSource };

export const Code = ({ text, source }: CodeProps) => {
  const hex = useHex();
  const isFile = 'path' in source;
  const colors = useCodeColors(isFile ? 'path' : 'language');

  return (
    <code
      content={text}
      filetype={isFile ? source.path : source.language}
      fg={hex.secondary}
      {...colors}
    />
  );
};
