import { useApp } from '@visor/cli-shared/app/context';
import { useSyntaxTheme } from '@visor/cli-shared/theme/colors';
import { useMarkdownSyntaxStyle } from '@visor/cli-shared/theme/markdown';
import { useMemo } from 'react';

import { CodeColors } from './code-colors';
import type { CodeKind } from './code-colors';

export const useCodeColors = (kind: CodeKind) => {
  const { chats } = useApp();
  const theme = useSyntaxTheme();
  const syntaxStyle = useMarkdownSyntaxStyle();

  // oxlint-disable-next-line visor/comments -- OpenTUI highlights again whenever the client it is given changes
  // The same client each render, or every render would color the code again.
  const treeSitterClient = useMemo(
    () => new CodeColors({ chats, theme, style: syntaxStyle, kind }),
    [chats, theme, syntaxStyle, kind],
  );

  return { syntaxStyle, treeSitterClient };
};
