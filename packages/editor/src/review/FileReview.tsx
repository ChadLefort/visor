import { Button, IconButton } from '@visor/ui/controls';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { FC } from 'react';
import { createPortal } from 'react-dom';

import './assets/file-review.css';

import { reviewHost } from '../comments/file-comments';
import type { FileEditorStatus, FileSession } from '../file-editor/session';
import { acceptAll, acceptChange, rejectAll, rejectChange, stopCompare } from './actions';
import { walkReview } from './commands';
import type { ReviewStatus } from './field';

// A whole file's worth of old text doesn't help anyone. Rejecting still puts all of it back.
const MAX_OLD_LINES = 2_000;

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const barText = ({ gone, review }: FileEditorStatus) => {
  if (gone) return 'Deleted on disk';

  if (review?.mode === 'compare') return 'Comparing with the disk';

  return review?.by ? `Changed by ${review.by}` : 'Changed on disk';
};

const countText = ({ mode, regions }: ReviewStatus) =>
  mode === 'compare'
    ? plural(regions.length, 'difference', 'differences')
    : plural(regions.length, 'change', 'changes');

const LABELS = {
  review: { accept: 'Accept', reject: 'Reject', acceptAll: 'Accept all', rejectAll: 'Reject all' },
  compare: {
    accept: 'Keep mine',
    reject: 'Take the disk’s',
    acceptAll: 'Keep mine for all',
    rejectAll: 'Take the disk’s for all',
  },
};

// Its button goes with what it did, so focus goes back for Vim's keys.
const andFocus = (session: FileSession, run: () => void) => () => {
  run();
  session.view?.focus();
};

type BarProps = { session: FileSession; status: FileEditorStatus };

const AllButtons: FC<BarProps> = ({ session, status: { gone, review } }) => {
  const labels = LABELS[review?.mode ?? 'review'];

  return (
    <>
      {review?.mode === 'compare' && (
        <Button
          className="button button-quiet"
          onPress={andFocus(session, () => stopCompare(session))}
        >
          Stop comparing
        </Button>
      )}
      {!session.readOnly && (
        <Button
          className="button button-quiet"
          onPress={andFocus(session, () => rejectAll(session))}
        >
          {gone ? 'Restore' : labels.rejectAll}
        </Button>
      )}
      <Button className="button button-quiet" onPress={andFocus(session, () => acceptAll(session))}>
        {gone ? 'Close' : labels.acceptAll}
      </Button>
    </>
  );
};

/** What's changed on disk and what to do about all of it, at the top of the file. */
export const FileReviewBar: FC<BarProps> = ({ session, status }) => {
  const { review, gone } = status;

  if (!review && !gone) return null;

  return (
    <div className="file-review-bar" role="group" aria-label="Changes on disk">
      <span className="file-review-text" role="status">
        {barText(status)}
        {review && <span className="file-review-count">{countText(review)}</span>}
      </span>
      {review && (
        <>
          <IconButton
            label="Previous change"
            onPress={andFocus(session, () => walkReview(session, 'previous'))}
          >
            <ChevronUp size={15} aria-hidden="true" />
          </IconButton>
          <IconButton
            label="Next change"
            onPress={andFocus(session, () => walkReview(session, 'next'))}
          >
            <ChevronDown size={15} aria-hidden="true" />
          </IconButton>
        </>
      )}
      <AllButtons session={session} status={status} />
    </div>
  );
};

type RegionProps = {
  session: FileSession;
  review: ReviewStatus;
  region: ReviewStatus['regions'][number];
  gone?: boolean;
};

const Region: FC<RegionProps> = ({ session, review, region: { id, old }, gone }) => {
  const labels = LABELS[review.mode];
  const hidden = old.length - MAX_OLD_LINES;

  return (
    <div className="file-review-change">
      {old.length > 0 && (
        <pre className="file-review-old">
          {old.slice(0, MAX_OLD_LINES).join('\n')}
          {hidden > 0 && `\n${plural(hidden, 'more line', 'more lines')}`}
        </pre>
      )}
      {!gone && (
        <div className="file-review-actions">
          {!session.readOnly && (
            <Button
              className="button button-quiet"
              onPress={andFocus(session, () => rejectChange(session, id))}
            >
              {labels.reject}
            </Button>
          )}
          <Button
            className="button button-quiet"
            onPress={andFocus(session, () => acceptChange(session, id))}
          >
            {labels.accept}
          </Button>
        </div>
      )}
    </div>
  );
};

/** Each change's old text and buttons, drawn among the file's lines. */
export const FileReviewRegions: FC<BarProps> = ({ session, status: { review, gone } }) =>
  review?.regions.map((region) =>
    createPortal(
      <Region session={session} review={review} region={region} gone={gone} />,
      reviewHost(session, region.id),
      region.id,
    ),
  );
