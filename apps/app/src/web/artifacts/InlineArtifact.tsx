import { inlineArtifactPath } from '@visor/shared/chats/artifacts';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Maximize2 } from 'lucide-react';
import type * as React from 'react';
import { useRef, useState } from 'react';
import { Button } from 'react-aria-components';

import { useDesktopBridge } from '~/web/shared/desktop-bridge';

import { useArtifactCheck } from './artifact-load';
import { keepsVersion, useArtifacts } from './artifacts-context';
import { ArtifactCard } from './ArtifactsContext';
import { forgetFreeze, frozeLastTime, useMarkRunning } from './frozen-pages';
import { useOpenPage } from './open-pages';
import type { OpenPages } from './open-pages';
import { heldHeight, useInlineReport } from './useInlineReport';

import './assets/inline-artifact.css';

const OPENS_LINKS = 'allow-popups allow-popups-to-escape-sandbox';

type PageProps = {
  title: string;
  src: string;
  attempt: number;
  near: boolean;
  opensLinks: string;
  onHeight: (height: number) => void;
  onRetry: () => void;
  onOpen: () => void;
};

const InlinePage: React.FC<PageProps> = ({
  title,
  src,
  attempt,
  near,
  opensLinks,
  onHeight,
  onRetry,
  onOpen,
}) => {
  const frame = useRef<HTMLIFrameElement>(null);

  const { reported, cut, tooTall, frameHeight, held } = useInlineReport(frame, src, {
    near,
    onHeight,
  });

  const [loaded, setLoaded] = useState(false);

  useMarkRunning(src, loaded);

  const check = useArtifactCheck(src, { attempt, enabled: loaded && !reported });

  return (
    <>
      {check.error ? (
        <ErrorNotice retry={onRetry}>{errorText(check.error)}</ErrorNotice>
      ) : (
        <div style={{ minBlockSize: held }}>
          <iframe
            ref={frame}
            className="inline-artifact-page"
            title={title}
            src={src}
            sandbox={`allow-scripts ${opensLinks}`}
            referrerPolicy="no-referrer"
            style={{ blockSize: frameHeight }}
            data-cut={tooTall || undefined}
            data-shown={reported || check.isSuccess || undefined}
            onLoad={() => setLoaded(true)}
          />
        </div>
      )}
      <InlineFooter title={title} cut={cut} onOpen={onOpen} />
    </>
  );
};

type FooterProps = { title: string; cut?: boolean; onOpen: () => void };

const InlineFooter: React.FC<FooterProps> = ({ title, cut = false, onOpen }) => (
  <figcaption>
    <span title={title}>{title}</span>
    <Button
      className="button button-quiet"
      aria-label={cut ? `See the rest of ${title}` : `Open ${title}`}
      onPress={onOpen}
    >
      <Maximize2 size={14} aria-hidden="true" />
      {cut ? 'See the rest' : 'Open'}
    </Button>
  </figcaption>
);

type ClosedProps = { title: string; height: number; onOpen: () => void };

const ClosedPage: React.FC<ClosedProps> = ({ title, height, onOpen }) => (
  <>
    <div style={{ blockSize: height }} />
    <InlineFooter title={title} onOpen={onOpen} />
  </>
);

type FigureProps = { title: string; src: string; pages: OpenPages; onOpen: () => void };

const RunningFigure: React.FC<FigureProps> = ({ title, src, pages, onOpen }) => {
  const figure = useRef<HTMLElement>(null);
  const { open, near } = useOpenPage(figure, pages);
  const [attempt, setAttempt] = useState(0);
  const [height, setHeight] = useState(() => heldHeight(src));

  // oxlint-disable-next-line visor/comments -- Electrobun lets a page's script open a window without a click
  // The desktop app hands every new window to the owner's browser, so there a page gets none. On
  // Linux the app says so only after the chat loads, and a frame keeps the rights it began with.
  const opensLinks = useDesktopBridge() ? '' : OPENS_LINKS;

  return (
    <figure ref={figure} className="inline-artifact">
      {open ? (
        <InlinePage
          key={`${attempt} ${opensLinks}`}
          title={title}
          src={src}
          attempt={attempt}
          near={near}
          opensLinks={opensLinks}
          onHeight={setHeight}
          onRetry={() => setAttempt(attempt + 1)}
          onOpen={onOpen}
        />
      ) : (
        <ClosedPage title={title} height={height} onOpen={onOpen} />
      )}
    </figure>
  );
};

const InlineFigure: React.FC<FigureProps> = (props) => {
  const { title, src, onOpen } = props;
  const [frozen, setFrozen] = useState(() => frozeLastTime(src));

  if (!frozen) return <RunningFigure {...props} />;

  const runAgain = () => {
    forgetFreeze(src);
    setFrozen(false);
  };

  return (
    <figure className="inline-artifact">
      <ErrorNotice retry={runAgain}>This page stopped responding the last time it ran.</ErrorNotice>
      <InlineFooter title={title} onOpen={onOpen} />
    </figure>
  );
};

type InlineArtifactProps = { id: string; title: string; version: number };

export const InlineArtifact: React.FC<InlineArtifactProps> = ({ id, title, version }) => {
  const shown = useArtifacts();
  const summary = shown?.artifacts.find((item) => item.id === id);

  if (!shown || !keepsVersion(summary, version)) {
    return <ArtifactCard id={id} title={title} version={version} />;
  }

  const src = inlineArtifactPath(shown.ticketKey, id, version);

  return (
    <InlineFigure
      key={src}
      title={title}
      src={src}
      pages={shown.pages}
      onOpen={() => shown.open({ id, version })}
    />
  );
};
