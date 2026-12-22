import { TextAttributes } from '@opentui/core';
import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { codeColorsKey } from '@visor/cli-shared/chat/backend/query-keys';
import { useSyntaxTheme } from '@visor/cli-shared/theme/colors';
import type { ReactNode } from 'react';

import { isBold, isItalic, isUnderlined, readCodeSpans } from './code-colors';

const LANGUAGE = 'bash';

const attributesOf = (style: number) =>
  (isBold(style) ? TextAttributes.BOLD : 0) |
  (isItalic(style) ? TextAttributes.ITALIC : 0) |
  (isUnderlined(style) ? TextAttributes.UNDERLINE : 0);

type ShellLineProps = { command: string; children: ReactNode };

export const ShellLine = ({ command, children }: ShellLineProps) => {
  const { chats } = useApp();
  const theme = useSyntaxTheme();

  const { data: spans } = useQuery({
    queryKey: codeColorsKey(theme, LANGUAGE, command),
    queryFn: () => readCodeSpans(chats, theme, command, 'language', LANGUAGE),
    staleTime: Infinity,
    retry: false,
  });

  if (!spans?.length) return children;

  return spans.map(({ start, end, color, style }) => (
    <span key={start} fg={color} attributes={attributesOf(style)}>
      {command.slice(start, end)}
    </span>
  ));
};
