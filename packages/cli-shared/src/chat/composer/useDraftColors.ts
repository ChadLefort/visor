import type { TextareaRenderable } from '@opentui/core';
import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { readCodeSpans } from '@visor/cli-shared/code/code-colors';
import { useHex, useSyntaxTheme } from '@visor/cli-shared/theme/colors';
import { useMarkdownSyntaxStyle } from '@visor/cli-shared/theme/markdown';
import type { FileMention } from '@visor/shared/code/file-mentions';
import { useEffect } from 'react';
import type { RefObject } from 'react';

import { codeColorsKey } from '../backend/query-keys';
import type { SuggestionSources } from '../suggestions/suggestions';
import { draftCode, draftMarks, paintDraft } from './draft-colors';

type DraftColorsOptions = {
  box: RefObject<TextareaRenderable | null>;
  text: string;
  sources: SuggestionSources;
  files: readonly FileMention[];
};

export const useDraftColors = ({ box, text, sources, files }: DraftColorsOptions) => {
  const { chats } = useApp();
  const hex = useHex();
  const theme = useSyntaxTheme();
  const syntaxStyle = useMarkdownSyntaxStyle();
  const { code, language } = draftCode(text);
  const marks = draftMarks({ text, sources, files, hex });

  const { data: spans, isFetching } = useQuery({
    queryKey: codeColorsKey(theme, language, code),
    queryFn: () => readCodeSpans(chats, theme, code, 'language', language),
    enabled: code.trim() !== '',
    gcTime: 0,
    retry: false,
  });

  useEffect(() => {
    if (!box.current || isFetching) return;

    const colored = spans?.filter(({ plain }) => !plain) ?? [];

    paintDraft(box.current, text, syntaxStyle, [...colored, ...marks]);
  }, [box, isFetching, marks, spans, syntaxStyle, text]);

  return syntaxStyle;
};
