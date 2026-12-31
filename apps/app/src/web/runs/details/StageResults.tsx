import { Link } from '@tanstack/react-router';
import { conciseResult } from '@visor/shared/chats/result-summary';
import { stageNameOf } from '@visor/shared/chats/ticket';
import type { PullRequest, Ticket } from '@visor/shared/chats/ticket';
import { parsePullPrefix } from '@visor/shared/github/github';
import { displayTime } from '@visor/shared/time/display-time';
import { GithubIcon } from '@visor/ui/marks/BrandIcons';
import { Check, ChevronRight, Minus, TriangleAlert, Undo2 } from 'lucide-react';
import { useState } from 'react';

import { isGithubUrl } from '~/web/github/links';
import { Markdown } from '~/web/shared/markdown/Markdown';

const RESULT_ICONS = {
  completed: Check,
  skipped: Minus,
  blocked: TriangleAlert,
  returned: Undo2,
} as const;

type ResultCardProps = {
  result: Ticket['results'][number];
  stages: Ticket['stages'];
  open: boolean;
};

const ResultCard = ({ result, stages, open }: ResultCardProps) => {
  const Icon = RESULT_ICONS[result.outcome];
  const [fullOpen, setFullOpen] = useState(false);

  return (
    <details className="result-card" data-state={result.outcome} open={open}>
      <summary>
        <span className="result-check">
          <Icon size={15} />
        </span>
        <span>
          {stageNameOf({ stages }, result.stage)}
          {result.returnedTo && ` → ${stageNameOf({ stages }, result.returnedTo)}`}
        </span>
        <ChevronRight size={14} />
      </summary>
      <div className="result-content">
        <p>{conciseResult(result.summary)}</p>
        {result.part?.pullRequest && (
          <p>
            Finished part: <PartPull pull={result.part.pullRequest} />
          </p>
        )}
        {result.blockers?.map((blocker) => (
          <p key={blocker}>{blocker}</p>
        ))}
        <details
          className="result-details"
          onToggle={(event) => {
            if (event.currentTarget.open && !fullOpen) setFullOpen(true);
          }}
        >
          <summary>Full result</summary>
          {fullOpen && <Markdown text={result.summary} className="result-markdown" />}
        </details>
        <time dateTime={result.recordedAt}>{displayTime(result.recordedAt)}</time>
      </div>
    </details>
  );
};

type PartPullProps = { pull: PullRequest };

const PartPull = ({ pull }: PartPullProps) => {
  const target = parsePullPrefix(pull.url);

  if (target) {
    return (
      <Link to="/github/$owner/$repo/pull/$number" params={target}>
        pull request #{pull.number}
      </Link>
    );
  }

  return (
    <a href={pull.url} target="_blank" rel="noreferrer">
      {isGithubUrl(pull.url) && <GithubIcon size={14} />} pull request #{pull.number}
    </a>
  );
};

type StageResultsProps = { ticket: Ticket };

export const StageResults = ({ ticket: { results, stages } }: StageResultsProps) => (
  <details className="stage-results">
    <summary>
      {results.length === 1 ? '1 stage result' : `${results.length} stage results`}
      <ChevronRight size={14} aria-hidden="true" />
    </summary>
    {results.map((result, index) => (
      <ResultCard
        key={`${result.stage}-${result.recordedAt}`}
        result={result}
        stages={stages}
        open={index === results.length - 1}
      />
    ))}
  </details>
);
