import { isBundledLanguage } from '@visor/editor/code-view/highlight-language';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';
import { withoutTerminalColors } from '@visor/shared/terminal/terminal-colors';
import { useSyntaxTheme } from '@visor/ui/themes/syntax';
import { LRUCache } from 'lru-cache';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import './assets/code-output.css';

const MAX_HIGHLIGHT_CHARS = 100_000;

const htmlCache = new LRUCache<string, string>({
  maxSize: 4 * 1024 * 1024,
  sizeCalculation: (html, key) => Math.max(1, html.length + key.length),
});

const inFlight = new Map<string, Promise<string>>();

type CodeOutputProps = {
  text: string;
  language: string;
  plain?: boolean;
  startLine?: number;
};

// The numbers are drawn by CSS, so they stay out of what's selected and copied.
const numberedStyle = (text: string, startLine: number) => ({
  counterReset: `tool-line ${startLine - 1}`,
  '--tool-line-digits': String(startLine + text.split('\n').length).length,
});

const numberedLines = (text: string, start: number) =>
  text.split('\n').map((line, index) => ({ number: start + index, line }));

const cacheKey = (theme: SyntaxTheme, lang: string, text: string) => `${theme}\0${lang}\0${text}`;

const highlightBlock = (key: string, text: string, lang: string, theme: SyntaxTheme) => {
  const running = inFlight.get(key);

  if (running) {
    return running;
  }

  const job = import('@visor/editor/file-editor/file-syntax')
    .then(({ highlightHtmlInWorker }) => highlightHtmlInWorker(text, lang, theme))
    .then((html) => {
      if (html) {
        htmlCache.set(key, html);
      }

      return html;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, job);

  return job;
};

const useNearViewport = (enabled: boolean) => {
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    if (!enabled || visible) {
      return;
    }

    const node = host.current;

    if (!node) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '400px 0px' },
    );

    observer.observe(node);

    return () => {
      observer.disconnect();
    };
  }, [enabled, visible]);

  return { host, visible };
};

export const CodeOutput = ({ text, language, plain = false, startLine }: CodeOutputProps) => {
  const lang = language === 'ansi' || isBundledLanguage(language) ? language : 'text';
  const { theme } = useSyntaxTheme();
  const key = cacheKey(theme, lang, text);
  const cached = !plain && text.length <= MAX_HIGHLIGHT_CHARS ? htmlCache.get(key) : undefined;
  const shouldHighlight = !plain && !cached && text.length <= MAX_HIGHLIGHT_CHARS;
  const { host, visible } = useNearViewport(shouldHighlight);
  const [highlighted, setHighlighted] = useState<{ key: string; html: string }>();

  useEffect(() => {
    let active = true;

    if (shouldHighlight && visible) {
      void highlightBlock(key, text, lang, theme).then(
        (html) => {
          if (active && html) {
            setHighlighted({ key, html });
          }
        },
        () => {},
      );
    }

    return () => {
      active = false;
    };
  }, [shouldHighlight, visible, key, text, lang, theme]);

  const numbered =
    startLine === undefined
      ? {}
      : { 'data-numbered': '', style: numberedStyle(text, startLine) as CSSProperties };

  const readyHtml = cached ?? (highlighted?.key === key ? highlighted.html : undefined);

  if (!plain && readyHtml) {
    return (
      <div
        ref={host}
        className="tool-code"
        {...numbered}
        dangerouslySetInnerHTML={{ __html: readyHtml }}
      />
    );
  }

  // Terminal colors only mean something once highlighted, so plain text drops them.
  const shown = lang === 'ansi' ? withoutTerminalColors(text) : text;

  return (
    <div ref={host} className="tool-code" {...numbered}>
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
