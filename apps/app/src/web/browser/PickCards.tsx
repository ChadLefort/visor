import {
  parsePickDetails,
  pickDetailLabel,
  pickFileName,
  pickHost,
  selectorName,
} from '@visor/shared/browser/browser-pick';
import type { MessagePick, ParsedPickDetails } from '@visor/shared/browser/browser-pick';
import { imageUrl, isImageReference } from '@visor/shared/images/attachments';
import type { MessageImage } from '@visor/shared/images/attachments';
import { ChevronRight, Monitor } from 'lucide-react';
import type { FC } from 'react';

import { ImagePreview } from '~/web/shared/attachments/ImageAttachments';

import './assets/picks.css';

type Pick = MessagePick & { image?: MessageImage };

const DetailValue: FC<{ label: string; value: string }> = ({ label, value }) => {
  if (label === 'Styles') {
    return (
      <dd className="mono">
        {value.split('; ').map((style) => (
          <span key={style}>{style}</span>
        ))}
      </dd>
    );
  }

  return <dd className={label === 'Selector' ? 'mono' : undefined}>{value}</dd>;
};

const PickDetails: FC<{ details: ParsedPickDetails }> = ({ details }) => (
  <details className="pick-card-details">
    <summary>
      <ChevronRight size={14} aria-hidden="true" />
      Details
    </summary>
    <dl>
      {details.visibleRows.map((row) => (
        <div key={row.label}>
          <dt>{pickDetailLabel(row.label)}</dt>
          <DetailValue label={row.label} value={row.value} />
        </div>
      ))}
    </dl>
    {details.html && <pre>{details.html}</pre>}
  </details>
);

const PickMeta: FC<{ pick: Pick; element: boolean; framework?: string }> = ({
  pick,
  element,
  framework,
}) => {
  const parts = element ? [pickFileName(pick.source), framework].filter(Boolean) : ['Whole page'];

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
  const details = element ? parsePickDetails(pick.details) : undefined;

  return (
    <li className="pick-card">
      {pick.image ? (
        <ImagePreview
          image={pick.image}
          index={index}
          label={`Open the screenshot of ${title}`}
          className="pick-card-shot"
        >
          <img
            src={imageUrl(pick.image)}
            alt=""
            width={isImageReference(pick.image) ? pick.image.width : undefined}
            height={isImageReference(pick.image) ? pick.image.height : undefined}
          />
        </ImagePreview>
      ) : (
        <span className="pick-card-shot pick-card-shot-empty" aria-hidden="true">
          <Monitor size={18} />
        </span>
      )}
      <div className="pick-card-body">
        <strong className={element ? 'mono' : undefined}>{title}</strong>
        <PickMeta pick={pick} element={Boolean(element)} framework={details?.framework} />
        <span className="pick-card-page">{pickHost(pick.page)}</span>
        {details && <PickDetails details={details} />}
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
