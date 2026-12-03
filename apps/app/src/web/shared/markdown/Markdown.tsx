import { Markdown as MarkdownRenderer } from '@tanstack/markdown/react';
import { ticketDescription } from '@visor/shared/jira/ticket-description';
import { IconButton } from '@visor/ui/controls/controls';
import { useCopy } from '@visor/ui/controls/useCopy';
import { Clipboard, ClipboardCheck } from 'lucide-react';
import type * as React from 'react';
import { Children, createElement, useContext } from 'react';

import {
  MarkdownImage,
  MarkdownImageProvider,
  MarkdownLink,
} from '~/web/shared/markdown/MarkdownImage';

import { CodeOutput } from './CodeOutput';
import { InlineCode } from './FileReference';
import { sanitizedHtml } from './html';
import { MarkdownMore } from './markdown-more';
import { CURSOR_MARK, StreamRun, withoutCursor } from './stream-cursor';
import { parseOptions } from './syntax';

import '~/web/shared/assets/typed-text.css';
import './assets/markdown.css';

export type MentionChipProps = { token?: string; file?: string; children?: React.ReactNode };

type MarkdownProps = {
  text: string;
  highlightCode?: boolean;
  /** GitHub comments mix in HTML tables and details; it renders through GitHub's sanitizer schema. */
  html?: boolean;
  /** GitHub attachments resolve through that pull request's authenticated API read. */
  imagePolicy?: React.ComponentProps<typeof MarkdownImageProvider>['policy'];
  breaks?: boolean;
  /** Still arriving: an empty heading, quote or list item stays hidden and the cursor's mark draws as the cursor. */
  streaming?: boolean;
  mentions?: { files: readonly string[]; Chip: React.FC<MentionChipProps> };
  className?: string;
};

const CodeBlock: React.FC<{ text: string; language: string }> = ({ text, language }) => {
  const { copied, copy } = useCopy();

  return (
    <div className="markdown-code">
      <CodeOutput text={text} language={language} />
      <IconButton
        label={copied ? 'Copied' : 'Copy code'}
        className="markdown-code-copy"
        placement="left"
        onPress={() => copy(text)}
      >
        {copied ? (
          <ClipboardCheck size={14} aria-hidden="true" />
        ) : (
          <Clipboard size={14} aria-hidden="true" />
        )}
      </IconButton>
    </div>
  );
};

type CodeProps = React.ComponentProps<'code'>;

const codeText = (children: React.ReactNode) =>
  Children.toArray(children)
    .map((child) => (typeof child === 'string' || typeof child === 'number' ? String(child) : ''))
    .join('');

// Fenced code uses the same highlighter and theme as tool output; GitHub HTML's unlabelled `<pre>`
// is the block that spans lines without a language class.
const HIGHLIGHTED_CODE = {
  pre: ({ children }: React.ComponentProps<'pre'>) => <>{children}</>,
  code: ({ className, children }: CodeProps) => {
    const text = codeText(children);

    return className?.startsWith('language-') || text.includes('\n') ? (
      <CodeBlock text={text.replace(/\n$/, '')} language={className?.slice(9) ?? 'text'} />
    ) : (
      <InlineCode>{children}</InlineCode>
    );
  },
};

const COMPONENTS = {
  code: ({ className, children }: CodeProps) => (
    <InlineCode className={className}>{children}</InlineCode>
  ),
  img: ({ src, alt }: React.ComponentProps<'img'>) => (
    <MarkdownImage src={typeof src === 'string' ? src : undefined} alt={alt} />
  ),
  a: ({ href, children }: React.ComponentProps<'a'>) => (
    <MarkdownLink href={href}>{children}</MarkdownLink>
  ),
  table: ({ children }: React.ComponentProps<'table'>) => (
    <div className="markdown-table" tabIndex={0} role="region" aria-label="Table">
      <table>{children}</table>
    </div>
  ),
};

const HIGHLIGHTED_COMPONENTS = { ...COMPONENTS, ...HIGHLIGHTED_CODE };

export const StreamCursor = () => <span className="stream-cursor" aria-hidden="true" />;

const TypingRun = ({ before }: { before: string }) => {
  const run = useContext(StreamRun);

  return run ? <span ref={run(before)} /> : before;
};

const marked = (children: React.ReactNode) =>
  Children.map(children, (child) => {
    if (typeof child !== 'string' || !child.includes(CURSOR_MARK)) return child;

    const [before, after] = child.split(CURSOR_MARK);

    return [<TypingRun key="run" before={before ?? ''} />, <StreamCursor key="cursor" />, after];
  });

const CURSOR_TAGS = [
  'p',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'td',
  'th',
  'strong',
  'em',
  'del',
];

type MarkedProps = { children?: React.ReactNode };

const STREAMING_CURSOR = {
  ...Object.fromEntries(
    CURSOR_TAGS.map((tag) => [
      tag,
      ({ children, ...props }: MarkedProps) => createElement(tag, props, marked(children)),
    ]),
  ),
  a: ({ href, children }: React.ComponentProps<'a'>) => (
    <MarkdownLink href={href && withoutCursor(href)}>{marked(children)}</MarkdownLink>
  ),
  // The cursor goes after the code, so what's in it stays as written.
  code: ({ className, children }: CodeProps) => {
    const text = codeText(children);

    if (!text.includes(CURSOR_MARK)) {
      return <InlineCode className={className}>{children}</InlineCode>;
    }

    return (
      <>
        <InlineCode className={className && withoutCursor(className)}>
          {withoutCursor(text)}
        </InlineCode>
        <StreamCursor />
      </>
    );
  },
};

export const MarkdownBlocks: React.FC<Omit<MarkdownProps, 'className'>> = ({
  text,
  highlightCode = false,
  html = false,
  imagePolicy = 'local',
  breaks = false,
  streaming = false,
  mentions,
}) => {
  const more = useContext(MarkdownMore);
  const added = streaming || html ? undefined : more;
  const parsed = parseOptions({ breaks, streaming, html, mentions: mentions?.files });
  const blocks = highlightCode ? HIGHLIGHTED_COMPONENTS : COMPONENTS;
  const shown = streaming ? { ...blocks, ...STREAMING_CURSOR } : blocks;
  const components = mentions ? { ...shown, 'pi-mention': mentions.Chip } : shown;

  const options = added
    ? { ...parsed, extensions: [...(parsed.extensions ?? []), ...added.extensions] }
    : parsed;

  return (
    <MarkdownImageProvider policy={imagePolicy}>
      {html ? (
        sanitizedHtml(text, options, components)
      ) : (
        <MarkdownRenderer
          {...options}
          components={added ? added.components(components) : components}
        >
          {text}
        </MarkdownRenderer>
      )}
    </MarkdownImageProvider>
  );
};

export const Markdown: React.FC<MarkdownProps> = ({ className, ...props }) => (
  <div className={className ? `markdown-body ${className}` : 'markdown-body'}>
    <MarkdownBlocks {...props} />
  </div>
);

type TicketDescriptionProps = { raw: string };

export const TicketDescription: React.FC<TicketDescriptionProps> = ({ raw }) => {
  const description = ticketDescription(raw);

  return (
    <>
      <Markdown text={description.text || 'No description provided.'} />
      {description.raw && (
        <details className="payload-details">
          <summary>Original ticket document</summary>
          <pre>{description.raw}</pre>
        </details>
      )}
    </>
  );
};
