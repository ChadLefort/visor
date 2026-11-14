import { Link } from '@tanstack/react-router';
import { Button } from '@visor/ui/controls';
import { ChevronRight, MessageSquareCode } from 'lucide-react';
import type { FC } from 'react';
import { Disclosure, DisclosurePanel, Heading } from 'react-aria-components';

import { ProgressSection } from '../ProgressSection';
import type { ReviewFile } from './open-threads';
import './assets/review-threads.css';

/** How many files show before the rest fold under "+N more". */
const SHOWN = 3;

const FileChip: FC<{ folder: string; review: ReviewFile }> = ({ folder, review }) => (
  <Link
    className="review-thread-link"
    to="/code"
    search={{ folder, file: review.file, line: review.line }}
    aria-label={`${review.file}, ${review.threads} open ${review.threads === 1 ? 'thread' : 'threads'}`}
  >
    <MessageSquareCode size={14} aria-hidden="true" />
    <span className="review-thread-file">{review.file}</span>
    {review.threads > 1 && <span className="subtle-count">{review.threads}</span>}
  </Link>
);

type ReviewProgressProps = { folder: string; files: ReviewFile[] };

/**
 * Review threads from the Code view that are still open here, a chip per file that goes back to its
 * lines, so a comment can go back and forth until it's resolved or dismissed.
 */
export const ReviewProgress: FC<ReviewProgressProps> = ({ folder, files }) => {
  const threads = files.reduce((sum, review) => sum + review.threads, 0);
  const shown = files.slice(0, SHOWN);
  const folded = files.slice(SHOWN);

  return (
    <ProgressSection
      id="review"
      label="Review"
      title={
        <>
          Review{' '}
          <span>
            · {threads}
            <span className="progress-wordy"> open {threads === 1 ? 'thread' : 'threads'}</span>
          </span>
        </>
      }
    >
      <div className="review-threads">
        {shown.map((review) => (
          <FileChip key={review.file} folder={folder} review={review} />
        ))}
      </div>
      {folded.length > 0 && (
        <Disclosure className="progress-overflow">
          <Heading level={4}>
            <Button slot="trigger" className="progress-more">
              <ChevronRight size={13} />+{folded.length} more
            </Button>
          </Heading>
          <DisclosurePanel>
            <div className="review-threads">
              {folded.map((review) => (
                <FileChip key={review.file} folder={folder} review={review} />
              ))}
            </div>
          </DisclosurePanel>
        </Disclosure>
      )}
    </ProgressSection>
  );
};
