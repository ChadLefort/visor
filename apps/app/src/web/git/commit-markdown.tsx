import type { MarkdownExtension } from '@tanstack/markdown';
import type { MarkdownComponents } from '@tanstack/markdown/react';
import { COMMIT_IN_TEXT, commitCandidates } from '@visor/shared/commit-ids';
import { type ComponentPropsWithoutRef, createElement, type FC, type ReactNode } from 'react';

import type { MarkdownAddition } from '@/web/shared/markdown/markdown-more';

import { CommitChip } from './CommitChip';

const COMMIT_AT = new RegExp(COMMIT_IN_TEXT.source, 'y');

/** Words that may be commit ids become `pi-commit` elements, which draw as chips. */
const COMMITS: MarkdownExtension = {
  name: 'commits',
  inlineParser: {
    markers: '0123456789abcdef',
    parse: ({ source, index, inLink }) => {
      if (inLink) return;

      COMMIT_AT.lastIndex = index;

      const hash = COMMIT_AT.exec(source)?.[0];

      if (!hash) return;

      return {
        node: {
          type: 'inlineComponent',
          name: 'commit',
          tagName: 'pi-commit',
          attributes: {},
          properties: { hash },
          children: [{ type: 'text', value: hash }],
        },
        length: hash.length,
      };
    },
  },
};

type CodeProps = ComponentPropsWithoutRef<'code'>;

type Code = MarkdownComponents['code'];

// Inline code that's only an id, as replies often write them, draws as its chip too.
const withIds = (conversation: string, code: Code): FC<CodeProps> => {
  const Shown = code ?? 'code';

  return ({ className, children, ...props }) => {
    const text = String(children);
    const shown = createElement(Shown, { className, ...props }, children);

    if (className || commitCandidates(text)[0] !== text) return shown;

    return (
      <CommitChip conversation={conversation} hash={text}>
        {shown}
      </CommitChip>
    );
  };
};

const made = new Map<string, MarkdownAddition>();

/**
 * A conversation's commit ids as chips, once its checkout says which name a commit. Each
 * conversation's components are made once, so its messages keep them from render to render.
 */
export const commitMarkdown = (conversation: string): MarkdownAddition => {
  const known = made.get(conversation);

  if (known) return known;

  const Id: FC<{ hash?: string; children?: ReactNode }> = ({ hash, children }) =>
    hash ? (
      <CommitChip conversation={conversation} hash={hash}>
        {children}
      </CommitChip>
    ) : (
      children
    );

  const codes = new Map<Code, FC<CodeProps>>();

  const addition: MarkdownAddition = {
    extensions: [COMMITS],
    components: (shown) => {
      const code = codes.get(shown.code) ?? withIds(conversation, shown.code);

      codes.set(shown.code, code);

      return { ...shown, code, 'pi-commit': Id };
    },
  };

  made.set(conversation, addition);

  return addition;
};
