import { type MessagePick, selectorName } from '@visor/shared/browser-pick';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import { ChevronRight, Monitor } from 'lucide-react';
import type { FC } from 'react';

import { ImagePreview } from '@/web/shared/attachments/ImageAttachments';

import './assets/picks.css';

type Pick = MessagePick & { image?: ImageAttachment };

const host = (page: string) => {
  try {
    const url = new URL(page);

    return `${url.host}${url.pathname === '/' ? '' : url.pathname}`;
  } catch {
    return page;
  }
};

const detailRows = (details: string) => {
  const lines = details.split('\n');
  const html = lines.indexOf('HTML:');
  const head = html === -1 ? lines : lines.slice(0, html);

  return {
    rows: head.flatMap((line) => {
      const split = line.indexOf(': ');

      return split > 0 ? [{ label: line.slice(0, split), value: line.slice(split + 2) }] : [];
    }),
    html: html === -1 ? undefined : lines.slice(html + 1).join('\n'),
  };
};

// Shown on the card itself, so the details leave it out.
const ON_CARD = new Set(['Source']);

const COMPONENTS = /^Components \((\w+)\)$/;

/** The framework a pick's components came from, like React, from their row's label. */
const framework = (details: string) =>
  detailRows(details)
    .rows.map((row) => COMPONENTS.exec(row.label)?.[1])
    .find(Boolean);

const DetailValue: FC<{ label: string; value: string }> = ({ label, value }) => {
  if (label === 'Styles')
    return (
      <dd className="mono">
        {value.split('; ').map((style) => (
          <span key={style}>{style}</span>
        ))}
      </dd>
    );

  return <dd className={label === 'Selector' ? 'mono' : undefined}>{value}</dd>;
};

const PickDetails: FC<{ details: string }> = ({ details }) => {
  const { rows, html } = detailRows(details);

  return (
    <details className="pick-card-details">
      <summary>
        <ChevronRight size={14} aria-hidden="true" />
        Details
      </summary>
      <dl>
        {rows
          .filter((row) => !ON_CARD.has(row.label))
          .map((row) => (
            <div key={row.label}>
              <dt>{COMPONENTS.test(row.label) ? 'Components' : row.label}</dt>
              <DetailValue label={row.label} value={row.value} />
            </div>
          ))}
      </dl>
      {html && <pre>{html}</pre>}
    </details>
  );
};

const fileName = (source?: string) => source?.split('/').pop();

// Where it lives in the code, when the page told us; a page capture says so instead.
const PickMeta: FC<{ pick: Pick; element: boolean }> = ({ pick, element }) => {
  const parts = element
    ? [fileName(pick.source), framework(pick.details)].filter(Boolean)
    : ['Whole page'];

  if (!parts.length) return null;

  return (
    <span className="pick-card-meta">
      {parts.map((part, index) => (
        <span key={part} className={index === 0 && element ? 'mono' : undefined}>
          {part}
        </span>
      ))}
    </span>
  );
};

const PickCard: FC<{ pick: Pick; index: number }> = ({ pick, index }) => {
  const element = pick.kind === 'element' && pick.selector;
  const title = element ? selectorName(pick.selector ?? '') : pick.title || 'Page';

  return (
    <li className="pick-card">
      {pick.image ? (
        <ImagePreview
          image={pick.image}
          index={index}
          label={`Open the screenshot of ${title}`}
          className="pick-card-shot"
        >
          <img src={`data:${pick.image.mimeType};base64,${pick.image.data}`} alt="" />
        </ImagePreview>
      ) : (
        <span className="pick-card-shot pick-card-shot-empty" aria-hidden="true">
          <Monitor size={18} />
        </span>
      )}
      <div className="pick-card-body">
        <strong className={element ? 'mono' : undefined}>{title}</strong>
        <PickMeta pick={pick} element={Boolean(element)} />
        <span className="pick-card-page">{host(pick.page)}</span>
        {element && <PickDetails details={pick.details} />}
      </div>
    </li>
  );
};

export const PickCards: FC<{ picks: Pick[] }> = ({ picks }) => (
  <ul className="pick-cards" aria-label="Picked from the browser">
    {picks.map((pick, index) => (
      // oxlint-disable-next-line react-doctor/no-array-index-as-key -- A sent message's picks never change.
      <PickCard key={index} pick={pick} index={index} />
    ))}
  </ul>
);
