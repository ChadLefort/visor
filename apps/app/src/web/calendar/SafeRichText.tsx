import { Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { createElement, type FC, Fragment, type ReactNode } from 'react';
import { Link } from 'react-aria-components';

import {
  DROPPED_TAGS,
  KEPT_TAGS,
  linkTarget,
  namesPlace,
  parseRichText,
  type RichNode,
  type RichTextFormat,
  textOf,
} from './rich-text';
import './assets/rich-text.css';

const BARE_URL = /\bhttps?:\/\/[^\s<>"']+/g;
const TRAILING_PUNCTUATION = /[.,;:!?)\]}'"]+$/;

// A malformed escape, like `mailto:%`, keeps its raw form rather than failing the whole page.
const decoded = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

type SafeLinkProps = { url: URL; text: string; children?: ReactNode };

// The real host shows beside text that names something else, and the full address in a tooltip.
const SafeLink: FC<SafeLinkProps> = ({ url, text, children }) => {
  const place = url.protocol === 'mailto:' ? decoded(url.pathname) || url.href : url.host;

  return (
    <>
      <TooltipTrigger>
        <Link href={url.href} target="_blank" rel="noopener noreferrer nofollow">
          {children}
        </Link>
        <Tooltip>{url.href}</Tooltip>
      </TooltipTrigger>
      {!namesPlace(text, place) && <span className="rich-text-host"> ({place})</span>}
    </>
  );
};

// Children go to createElement one by one, so they're positional and need no keys.
const autolinked = (value: string) => {
  const parts: ReactNode[] = [];
  let last = 0;

  for (const match of value.matchAll(BARE_URL)) {
    const href = match[0].replace(TRAILING_PUNCTUATION, '');
    const url = linkTarget(href);

    if (!url) continue;

    parts.push(value.slice(last, match.index), createElement(SafeLink, { url, text: href }, href));
    last = match.index + href.length;
  }

  return createElement(Fragment, null, ...parts, value.slice(last));
};

const rendered = (nodes: RichNode[], inLink: boolean): ReactNode[] =>
  nodes.map((node) => {
    if (node.type === 'text') return inLink ? node.value : autolinked(node.value);

    if (node.type !== 'element' || DROPPED_TAGS.has(node.tagName)) return null;

    if (node.tagName === 'br') return createElement('br');

    const children = rendered(node.children, inLink || node.tagName === 'a');

    if (node.tagName === 'a') {
      const url = inLink ? undefined : linkTarget(node.properties.href);

      return url
        ? createElement(SafeLink, { url, text: textOf(node) }, ...children)
        : createElement(Fragment, null, ...children);
    }

    return createElement(KEPT_TAGS.has(node.tagName) ? node.tagName : Fragment, null, ...children);
  });

type SafeRichTextProps = {
  text: string;
  format: RichTextFormat;
  className?: string;
};

/**
 * A description from somewhere else, with its links. Only an allowlist of tags comes back as React
 * elements; it's never set as HTML.
 */
export const SafeRichText: FC<SafeRichTextProps> = ({ text, format, className }) => {
  const { html, nodes } = parseRichText(text, format);

  return createElement(
    'div',
    {
      className: className ? `rich-text ${className}` : 'rich-text',
      'data-format': html ? 'html' : 'text',
    },
    ...rendered(nodes, false),
  );
};
