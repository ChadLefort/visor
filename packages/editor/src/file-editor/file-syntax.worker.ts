import type { LiveTokenizer, ThemedToken } from '@pierre/highlights';

import {
  createLiveTokenizer,
  highlightHtml,
  highlightTokens,
  loadHighlightTheme,
} from '../code-view/highlights';
import type { CompactRun, SyntaxRequest, SyntaxResult } from './file-syntax';

type OpenDocument = {
  tokenizer: LiveTokenizer;
  foreground: string;
};

const documents = new Map<number, OpenDocument>();

const packLines = (
  foreground: string,
  tokenLines: readonly (readonly ThemedToken[])[],
): { colors: string[]; lines: CompactRun[][] } => {
  const colors = [foreground];
  const colorIndex = new Map<string, number>([[foreground.toLowerCase(), 0]]);

  const indexOf = (color?: string) => {
    if (!color) {
      return 0;
    }

    const key = color.toLowerCase();
    const existing = colorIndex.get(key);

    if (existing !== undefined) {
      return existing;
    }

    const next = colors.length;

    colorIndex.set(key, next);
    colors.push(color);

    return next;
  };

  const lines = tokenLines.map((line) =>
    line.map((token): CompactRun => [token.content.length, indexOf(token.color)]),
  );

  return { colors, lines };
};

const readRange = (
  id: number,
  { tokenizer, foreground }: OpenDocument,
  startLine: number,
  endLine: number,
): SyntaxResult => {
  const total = tokenizer.lineCount;
  const start = Math.max(0, Math.min(startLine, total));
  const end = Math.max(start, Math.min(endLine, total));

  tokenizer.flush(end);
  tokenizer.pause();

  const tokenLines: ThemedToken[][] = [];

  for (let line = start; line < end; line += 1) {
    tokenLines.push(tokenizer.getLineTokens(line).tokens);
  }

  return {
    type: 'lines',
    id,
    foreground,
    startLine: start,
    ...packLines(foreground, tokenLines),
  };
};

const closeDocument = (docId: number) => {
  const existing = documents.get(docId);

  if (!existing) {
    return;
  }

  existing.tokenizer.dispose();
  documents.delete(docId);
};

const handle = async (request: SyntaxRequest): Promise<SyntaxResult | undefined> => {
  switch (request.type) {
    case 'warm': {
      await loadHighlightTheme(request.theme);

      return undefined;
    }

    case 'close': {
      closeDocument(request.docId);

      return undefined;
    }

    case 'open': {
      closeDocument(request.docId);

      const opened = await createLiveTokenizer(request.code, {
        lang: request.language,
        theme: request.theme,
        renderRange: [request.startLine, request.endLine],
      });

      documents.set(request.docId, opened);

      return readRange(request.id, opened, request.startLine, request.endLine);
    }

    case 'edit': {
      const opened = documents.get(request.docId);

      if (!opened) {
        return {
          type: 'lines',
          id: request.id,
          foreground: '',
          colors: [],
          startLine: request.startLine,
          lines: [],
        };
      }

      opened.tokenizer.applyEdits(request.edits, {
        renderRange: [request.startLine, request.endLine],
      });

      return readRange(request.id, opened, request.startLine, request.endLine);
    }

    case 'viewport': {
      const opened = documents.get(request.docId);

      if (!opened) {
        return {
          type: 'lines',
          id: request.id,
          foreground: '',
          colors: [],
          startLine: request.startLine,
          lines: [],
        };
      }

      return readRange(request.id, opened, request.startLine, request.endLine);
    }

    case 'snippet': {
      const { tokens, fg = '' } = await highlightTokens(request.code, {
        lang: request.language,
        theme: request.theme,
      });

      return {
        type: 'lines',
        id: request.id,
        foreground: fg,
        startLine: 0,
        ...packLines(fg, tokens),
      };
    }

    case 'html': {
      const html = await highlightHtml(request.code, {
        lang: request.language,
        theme: request.theme,
      });

      return { type: 'html', id: request.id, html };
    }
  }
};

const emptyResult = (request: SyntaxRequest): SyntaxResult | undefined => {
  if (!('id' in request)) {
    return undefined;
  }

  if (request.type === 'html') {
    return { type: 'html', id: request.id, html: '' };
  }

  return {
    type: 'lines',
    id: request.id,
    foreground: '',
    colors: [],
    startLine: 'startLine' in request ? request.startLine : 0,
    lines: [],
  };
};

let queue: Promise<void> = Promise.resolve();

self.onmessage = (event: MessageEvent<SyntaxRequest>) => {
  const request = event.data;

  queue = queue.then(async () => {
    try {
      const result = await handle(request);

      if (result) {
        self.postMessage(result);
      }
    } catch {
      const fallback = emptyResult(request);

      if (fallback) {
        self.postMessage(fallback);
      }
    }
  });
};
