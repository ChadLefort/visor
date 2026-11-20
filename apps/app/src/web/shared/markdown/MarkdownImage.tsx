import type { GithubPull } from '@visor/shared/github';
import { githubImageUrl } from '@visor/shared/images/github-images';
import { localImagePath } from '@visor/shared/images/local-images';
import { jiraAttachmentId, jiraAttachmentPath } from '@visor/shared/jira-attachments';
import type * as React from 'react';
import { createContext, useContext, useState } from 'react';

import { InsideLink } from './inside-link';
import { LinkOpener } from './link-opener';

type MarkdownImageProviderProps = {
  /**
   * `none` is for a file's own text, whose images could otherwise reach outside its folder, and
   * `jira` for a Jira issue's, which shows only the issue's own attachments.
   */
  policy: 'local' | 'none' | 'jira' | Pick<GithubPull, 'repository' | 'number'>;
  children: React.ReactNode;
};

const ImagePolicy = createContext<MarkdownImageProviderProps['policy']>('local');

export const MarkdownImageProvider: React.FC<MarkdownImageProviderProps> = ({
  policy,
  children,
}) => <ImagePolicy value={policy}>{children}</ImagePolicy>;

type MarkdownLinkProps = { href?: string; children: React.ReactNode };

// Where the page is, or a stand-in while rendering on the server, where only the comparison matters.
const here = () => (typeof location === 'undefined' ? 'http://visor.invalid/' : location.href);

// A link that leaves for another site opens beside Visor, never in its place. The address is read
// the way a browser reads it, which trims spaces, drops tabs and takes `//host` and `/\host` as
// another site's, so a written address can't look local and leave anyway.
const leaves = (href: string) => {
  const address = URL.parse(href, here());

  return Boolean(
    address && /^https?:$/.test(address.protocol) && address.origin !== new URL(here()).origin,
  );
};

// A modified or middle click still asks the browser for a new tab or window.
const plainClick = (event: React.MouseEvent) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

export const MarkdownLink: React.FC<MarkdownLinkProps> = ({ href, children }) => {
  const open = useContext(LinkOpener);

  if (!href) return <span>{children}</span>;

  return (
    <InsideLink value={true}>
      <a
        href={href}
        rel="noreferrer noopener"
        {...(leaves(href) ? { target: '_blank' } : {})}
        onClick={(event) => {
          if (plainClick(event) && open(href)) event.preventDefault();
        }}
      >
        {children}
      </a>
    </InsideLink>
  );
};

type GithubImageProps = {
  source: string;
  alt?: string;
  pull: Pick<GithubPull, 'repository' | 'number'>;
};

const GithubImage: React.FC<GithubImageProps> = ({ source, alt, pull }) => {
  const [failed, setFailed] = useState(false);
  const insideLink = useContext(InsideLink);
  const link = `https://github.com/${pull.repository}/pull/${pull.number}`;

  if (failed) {
    return (
      <span className="markdown-image">
        Image unavailable{alt ? `: ${alt}` : ''}.{' '}
        {!insideLink && <MarkdownLink href={link}>View on GitHub</MarkdownLink>}
      </span>
    );
  }

  return (
    <img
      className="markdown-github-image"
      src={`/api/github/pulls/${pull.repository}/${pull.number}/image?source=${encodeURIComponent(source)}`}
      alt={alt ?? ''}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
};

type MarkdownImageProps = {
  src?: string;
  alt?: string;
};

// GitHub content can't request local files; other Markdown keeps remote images off to prevent tracking.
export const MarkdownImage: React.FC<MarkdownImageProps> = ({ src, alt }) => {
  const policy = useContext(ImagePolicy);
  const pull = typeof policy === 'object' ? policy : undefined;
  const source = pull && src ? githubImageUrl(src) : undefined;

  if (source && pull) {
    return (
      <GithubImage
        key={`${pull.repository}/${pull.number}/${source}`}
        source={source}
        alt={alt}
        pull={pull}
      />
    );
  }

  const attachment = policy === 'jira' && src ? jiraAttachmentId(src) : undefined;

  if (attachment) {
    return (
      <img
        className="markdown-local-image"
        src={jiraAttachmentPath(attachment)}
        alt={alt ?? ''}
        loading="lazy"
      />
    );
  }

  const path = policy === 'local' && src ? localImagePath(src) : undefined;

  if (!path) {
    return <span className="markdown-image">[Image not loaded{alt ? `: ${alt}` : ''}]</span>;
  }

  return (
    <img
      className="markdown-local-image"
      src={`/api/local-image?path=${encodeURIComponent(path)}`}
      alt={alt ?? ''}
      loading="lazy"
    />
  );
};
