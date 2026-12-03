import type { MarkdownExtension } from '@tanstack/markdown';
import type { MarkdownComponents } from '@tanstack/markdown/react';
import { COMMIT_IN_TEXT, commitCandidates } from '@visor/shared/git/commit-ids';
import { createElement } from 'react';
import type { ComponentPropsWithoutRef, FC, ReactNode } from 'react';

import type { MarkdownAddition } from '~/web/shared/markdown/markdown-more';

import { CommitChip } from './CommitChip';

const COMMIT_AT = new RegExp(COMMIT_IN_TEXT.source, 'y');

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

const withIds = (conversation: string, code: Code): FC<CodeProps> => {
  const Shown = code ?? 'code';

  return ({ className, children, ...props }) => {
    const text = typeof children === 'string' ? children : '';
    const shown = createElement(Shown, { className, ...props }, children);

    if (className || commitCandidates(text)[0] !== text) return shown;

    return (
      <CommitChip conversation={conversation} hash={text}>
        {shown}
      </CommitChip>
    );
  };
};

const MAX_CACHED = 500;
const made = new Map<string, MarkdownAddition>();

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

  if (made.size >= MAX_CACHED) made.clear();

  made.set(conversation, addition);

  return addition;
};
