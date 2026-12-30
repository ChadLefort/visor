import { Link } from '@tanstack/react-router';
import type { ReviewFile } from '@visor/shared/comment-threads/open-threads';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight, MessageSquareCode } from 'lucide-react';
import type { FC } from 'react';
import { Button, Disclosure, DisclosurePanel, Heading } from 'react-aria-components';

import { ProgressSection } from '../ProgressSection';
import './assets/review-threads.css';

const SHOWN = 3;

const FileChip: FC<{ folder: string; review: ReviewFile }> = ({ folder: directory, review }) => (
  <Link
    className="review-thread-link"
    to="/code"
    search={{ folder: directory, file: review.file, line: review.line }}
    aria-label={`${review.file}, ${review.threads} open ${review.threads === 1 ? 'thread' : 'threads'}`}
  >
    <MessageSquareCode size={14} aria-hidden="true" />
    <span className="review-thread-file">{review.file}</span>
    {review.threads > 1 && <span className="subtle-count">{review.threads}</span>}
  </Link>
);

type ReviewProgressProps = { directory: string; files: ReviewFile[] };

export const ReviewProgress: FC<ReviewProgressProps> = ({ directory, files }) => {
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
          <FileChip key={review.file} folder={directory} review={review} />
        ))}
      </div>
      {folded.length > 0 && (
        <Disclosure className="progress-overflow">
          <Heading level={4}>
            <Button slot="trigger" className="progress-more" {...{ [VIM.stop]: true }}>
              <ChevronRight size={13} />+{folded.length} more
            </Button>
          </Heading>
          <DisclosurePanel>
            <div className="review-threads">
              {folded.map((review) => (
                <FileChip key={review.file} folder={directory} review={review} />
              ))}
            </div>
          </DisclosurePanel>
        </Disclosure>
      )}
    </ProgressSection>
  );
};
