import type { MarkdownExtension } from '@tanstack/markdown';
import type { MarkdownComponents } from '@tanstack/markdown/react';
import { createContext } from 'react';

/** What a part of the app adds to the Markdown in it: syntax, and how some of it draws. */
export type MarkdownAddition = {
  extensions: MarkdownExtension[];
  /** The components to draw with, given those Markdown would use. */
  components: (shown: MarkdownComponents) => MarkdownComponents;
};

/** Markdown inside draws with this too, once its text has finished arriving. */
export const MarkdownMore = createContext<MarkdownAddition | undefined>(undefined);
