import { useQuery } from '@tanstack/react-query';
import type { Message } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { Check, Users } from 'lucide-react';
import { type FC, useState } from 'react';
import { Checkbox } from 'react-aria-components';

import { useMessageQuote } from '~/web/conversation/QuoteContext';
import { snapshotOptions } from '~/web/data/snapshots';
import { Markdown } from '~/web/shared/markdown/Markdown';

import { CouncilCompare } from './CouncilCompare';
import { type Finding, fixMessage, parseReport, reportFindings, severityTone } from './findings';
import { ReviewTabs } from './ReviewTabs';
import '~/web/settings/assets/checkbox.css';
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

// The run as the snapshot keeps it, if it's at hand, and the branch its changes would land on.
const useRun = (run: string, ticketKey?: string) =>
  useQuery({
    ...snapshotOptions(ticketKey ?? ''),
    select: (snapshot) => ({
      run: snapshot.council?.runs.find((item) => item.id === run),
      branch: snapshot.ticket?.branch,
    }),
  }).data;

type CouncilReportProps = {
  ticketKey?: string;
  message: Message;
  council: NonNullable<Message['council']>;
};

/**
 * A council's report in the transcript: what its reviewers kept, findings first to tick and fix,
 * or for a council that made changes, its workers side by side and the owner's pick of what lands.
 * Without the reviewers' answers, like when every worker failed, the message shows as it arrived,
 * its note for the model already left out.
 */
export const CouncilReport: FC<CouncilReportProps> = ({ ticketKey, message, council }) => {
  const { run, branch } = useRun(council.run, ticketKey) ?? {};
  const reviews = run?.reviews.length ? run.reviews : [{ number: 1, text: message.text }];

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
          {run?.mode === 'changes' && ticketKey ? (
            <CouncilCompare ticketKey={ticketKey} run={run} branch={branch} reviews={reviews} />
          ) : (
            <ReviewTabs reviews={reviews}>
              {(text) => <Review council={council.name} text={text} />}
            </ReviewTabs>
          )}
        </div>
      </div>
    </div>
  );
};
