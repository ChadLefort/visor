import type { MarkdownExtension } from '@tanstack/markdown';
import type { MarkdownComponents } from '@tanstack/markdown/react';
import { createContext } from 'react';

export type MarkdownAddition = {
  extensions: MarkdownExtension[];
  components: (shown: MarkdownComponents) => MarkdownComponents;
};

/** Markdown inside draws with this too, once its text has finished arriving. */
export const MarkdownMore = createContext<MarkdownAddition | undefined>(undefined);
