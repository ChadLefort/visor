import { useQuery } from '@tanstack/react-query';
import type { CouncilRun } from '@visor/shared/agents/council';
import {
  fixMessage,
  parseReport,
  reportFindings,
  severityTone,
} from '@visor/shared/agents/council-findings';
import type { Finding } from '@visor/shared/agents/council-findings';
import type { Message } from '@visor/shared/chats/transcript';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { Check, Users } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Button, CheckboxButton, CheckboxField } from 'react-aria-components';

import { useMessageQuote } from '~/web/conversation/QuoteContext';
import { snapshotOptions } from '~/web/data/snapshots';
import { Markdown } from '~/web/shared/markdown/Markdown';

import { CouncilCompare } from './CouncilCompare';
import { ReviewTabs } from './ReviewTabs';
import '@visor/ui/controls/assets/checkbox.css';
import './assets/council.css';

const BADGE_TONES = {
  danger: 'badge badge-danger',
  warning: 'badge badge-warning',
  muted: 'badge',
};

type FindingRowProps = { finding: Finding; ticked: boolean; onTick: (ticked: boolean) => void };

const FindingRow: FC<FindingRowProps> = ({ finding, ticked, onTick }) => (
  <li className="council-finding">
    <CheckboxField isSelected={ticked} onChange={onTick}>
      <CheckboxButton className="checkbox">
        <span className="checkbox-indicator" aria-hidden="true">
          <Check size={14} />
        </span>
        <span className="council-finding-text">
          <span className={BADGE_TONES[severityTone(finding.severity)]}>{finding.severity}</span>
          {finding.path && <code className="council-finding-path">{finding.path}</code>}
          <span>{finding.text}</span>
          {finding.source && <span className="council-finding-source">{finding.source}</span>}
        </span>
      </CheckboxButton>
    </CheckboxField>
  </li>
);

type ReviewProps = { council: string; text: string };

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

const Notes: FC<Pick<CouncilRun, 'notes'>> = ({ notes }) =>
  notes?.length ? (
    <div className="council-notes">
      <p>{VM_WORDS.council}</p>
      <ul>
        {notes.map((note, index) => (
          // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Two members can have the same note, and the order is fixed.
          <li key={index}>{note}</li>
        ))}
      </ul>
    </div>
  ) : null;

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

export const CouncilReport: FC<CouncilReportProps> = ({ ticketKey, message, council }) => {
  const { run, branch } = useRun(council.run, ticketKey) ?? {};
  const answered = run?.reviews.length ? run : undefined;
  const reviews = answered?.reviews ?? [{ number: 1, text: message.text }];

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
          <Notes notes={answered?.notes} />
        </div>
      </div>
    </div>
  );
};
