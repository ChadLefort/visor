import { isBundledLanguage } from '@visor/editor/code-view/highlight-language';
import { useSyntaxTheme } from '@visor/ui/themes/syntax';
import { type CSSProperties, useEffect, useState } from 'react';

import './assets/code-output.css';

// Terminal colors only mean something once highlighted, so plain text drops them.
const ANSI_COLORS = /\p{Control}\[[0-9;]*m/gu;

type CodeOutputProps = {
  text: string;
  language: string;
  /** Still growing, like a running tool's output, so it waits to be highlighted until it's done. */
  plain?: boolean;
  /** The file's line number for the first line here, for output that's part of a file. */
  startLine?: number;
};

// The numbers are drawn by CSS, so they stay out of what's selected and copied.
const numberedStyle = (text: string, startLine: number) => ({
  counterReset: `tool-line ${startLine - 1}`,
  '--tool-line-digits': String(startLine + text.split('\n').length).length,
});

const numberedLines = (text: string, start: number) =>
  text.split('\n').map((line, index) => ({ number: start + index, line }));

// Code shows plain until it's highlighted, so the highlighter loads with the first block to need it.
const codeToHtml = async (text: string, options: { lang: string; theme: string }) => {
  const shiki = await import('@visor/editor/code-view/shiki');

  return shiki.codeToHtml(text, options);
};

export const CodeOutput = ({ text, language, plain = false, startLine }: CodeOutputProps) => {
  const [highlighted, setHighlighted] = useState<{
    text: string;
    language: string;
    html: string;
  }>();

  const lang = language === 'ansi' || isBundledLanguage(language) ? language : 'text';
  const { theme } = useSyntaxTheme();

  useEffect(() => {
    let active = true;

    if (!plain && text.length <= 100_000) {
      void codeToHtml(text, { lang, theme }).then(
        (html) => {
          if (active) setHighlighted({ text, language: lang, html });
        },
        () => {},
      );
    }

    return () => {
      active = false;
    };
  }, [text, lang, theme, plain]);

  const numbered =
    startLine === undefined
      ? {}
      : { 'data-numbered': '', style: numberedStyle(text, startLine) as CSSProperties };

  if (!plain && highlighted?.text === text && highlighted.language === lang)
    return (
      <div
        className="tool-code"
        {...numbered}
        dangerouslySetInnerHTML={{ __html: highlighted.html }}
      />
    );

  const shown = lang === 'ansi' ? text.replace(ANSI_COLORS, '') : text;

  return (
    <div className="tool-code" {...numbered}>
      <pre>
        <code>
          {startLine === undefined
            ? shown
            : numberedLines(shown, startLine).map(({ number, line }) => (
                <span key={number} className="line">
                  {line}
                  {'\n'}
                </span>
              ))}
        </code>
      </pre>
    </div>
  );
};
