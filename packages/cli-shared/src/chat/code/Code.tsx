import { useHex } from '@visor/cli-shared/theme/colors';

import { useCodeColors } from './useCodeColors';

type CodeProps = { text: string; source: { language: string } | { path: string } };

export const Code = ({ text, source }: CodeProps) => {
  const hex = useHex();
  const isFile = 'path' in source;
  const colors = useCodeColors(isFile ? 'path' : 'language');

  return (
    <code
      content={text}
      filetype={isFile ? source.path : source.language}
      fg={hex.secondary}
      flexGrow={1}
      flexShrink={1}
      {...colors}
    />
  );
};
