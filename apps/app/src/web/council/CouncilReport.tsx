import { useQuery } from '@tanstack/react-query';
import type { CouncilRun } from '@visor/shared/council';
import type { Message } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { Check, Users } from 'lucide-react';
import { type FC, useState } from 'react';
import { Checkbox, Tab, TabList, TabPanel, Tabs } from 'react-aria-components';

import { useMessageQuote } from '@/web/conversation/QuoteContext';
import { snapshotOptions } from '@/web/data/snapshots';
import { Markdown } from '@/web/shared/markdown/Markdown';

import { type Finding, fixMessage, parseReport, reportFindings, severityTone } from './findings';
import '@/web/settings/assets/checkbox.css';
import './assets/council.css';

const BADGE_TONES = {
  danger: 'badge badge-danger',
  warning: 'badge badge-warning',
  muted: 'badge',
};

type FindingRowProps = { finding: Finding; ticked: boolean; onTick: (ticked: boolean) => void };

const FindingRow: FC<FindingRowProps> = ({ finding, ticked, onTick }) => (
  <li className="council-finding">
    <Checkbox className="settings-checkbox" isSelected={ticked} onChange={onTick}>
      <span className="settings-check-indicator" aria-hidden="true">
        <Check size={14} />
      </span>
      <span className="council-finding-text">
        <span className={BADGE_TONES[severityTone(finding.severity)]}>{finding.severity}</span>
        {finding.path && <code className="council-finding-path">{finding.path}</code>}
        <span>{finding.text}</span>
        {finding.source && <span className="council-finding-source">{finding.source}</span>}
      </span>
    </Checkbox>
  </li>
);

type ReviewProps = { council: string; text: string };

// One reviewer's answer: its findings to tick, each ticked to start with, and Markdown around them.
const Review: FC<ReviewProps> = ({ council, text }) => {
  const quote = useMessageQuote();
  const [unticked, setUnticked] = useState<ReadonlySet<number>>(new Set());
  const blocks = parseReport(text);
  const ticked = reportFindings(blocks).filter((finding) => !unticked.has(finding.index));

  const tick = (index: number, on: boolean) =>
    setUnticked((current) => {
      const next = new Set(current);

      if (on) next.delete(index);
      else next.add(index);

      return next;
    });

  return (
    <div className="council-review">
      {blocks.map((block) =>
        block.kind === 'markdown' ? (
          <Markdown key={block.at} text={block.text} highlightCode />
        ) : (
          <ul key={block.at} className="council-findings" aria-label="Findings">
            {block.findings.map((finding) => (
              <FindingRow
                key={finding.index}
                finding={finding}
                ticked={!unticked.has(finding.index)}
                onTick={(on) => tick(finding.index, on)}
              />
            ))}
          </ul>
        ),
      )}
      {reportFindings(blocks).length > 0 && quote && (
        <Button
          className="button button-primary council-fix"
          isDisabled={!ticked.length}
          onPress={() => quote.write(fixMessage(council, ticked))}
        >
          Fix {ticked.length} {ticked.length === 1 ? 'finding' : 'findings'}
        </Button>
      )}
    </div>
  );
};

// The reviewers' answers as the run kept them, or the message as it arrives, its note for the
// model already left out, when there are none, like when every worker failed, or the run isn't at
// hand.
const useReviews = (message: Message, run: string, ticketKey?: string) => {
  const reviews = useQuery({
    ...snapshotOptions(ticketKey ?? ''),
    select: (snapshot) => snapshot.council?.runs.find((item) => item.id === run)?.reviews,
  }).data;

  return reviews?.length ? reviews : [{ number: 1, text: message.text }];
};

type ReviewsProps = { council: string; reviews: CouncilRun['reviews'] };

// One tab per reviewer when there are several.
const Reviews: FC<ReviewsProps> = ({ council, reviews }) => {
  const [first] = reviews;

  if (reviews.length === 1 && first) return <Review council={council} text={first.text} />;

  return (
    <Tabs>
      <TabList className="segmented" aria-label="Reviewers">
        {reviews.map((review) => (
          <Tab key={review.number} id={String(review.number)} className="segment">
            Reviewer {review.number}
          </Tab>
        ))}
      </TabList>
      {reviews.map((review) => (
        <TabPanel key={review.number} id={String(review.number)}>
          <Review council={council} text={review.text} />
        </TabPanel>
      ))}
    </Tabs>
  );
};

type CouncilReportProps = {
  ticketKey?: string;
  message: Message;
  council: NonNullable<Message['council']>;
};

/** A council's report in the transcript: what its reviewers kept, findings first to tick and fix. */
export const CouncilReport: FC<CouncilReportProps> = ({ ticketKey, message, council }) => {
  const reviews = useReviews(message, council.run, ticketKey);

  return (
    <div className="message message-agent-report">
      <span className="message-avatar agent-avatar">
        <Users size={18} />
      </span>
      <div className="message-body">
        <div className="message-heading">
          <strong>Council: {council.name}</strong>
          <span className="badge">Council report</span>
        </div>
        <div className="message-text">
          <Reviews council={council.name} reviews={reviews} />
        </div>
      </div>
    </div>
  );
};
