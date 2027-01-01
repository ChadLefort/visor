import { Link } from '@tanstack/react-router';
import { stageNameOf } from '@visor/shared/chats/ticket';
import type { PullRequest, Ticket } from '@visor/shared/chats/ticket';
import { parsePullPrefix } from '@visor/shared/github/github';
import { displayTime } from '@visor/shared/time/display-time';
import { GithubIcon } from '@visor/ui/marks/BrandIcons';
import type { FC } from 'react';

import { isGithubUrl } from '~/web/github/links';
import { Markdown } from '~/web/shared/markdown/Markdown';

const PartPull: FC<{ pull: PullRequest }> = ({ pull }) => {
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

type StageResultProps = { result: Ticket['results'][number]; stages: Ticket['stages'] };

export const StageResult: FC<StageResultProps> = ({ result, stages }) => (
  <div className="stage-result">
    {result.returnedTo && (
      <p className="stage-result-returned">
        Sent back to {stageNameOf({ stages }, result.returnedTo)}
      </p>
    )}
    <Markdown
      text={result.summary || 'Not required for this ticket.'}
      className="result-markdown"
    />
    {result.part?.pullRequest && (
      <p>
        Finished part: <PartPull pull={result.part.pullRequest} />
      </p>
    )}
    {result.blockers?.map((blocker) => (
      <p key={blocker} className="stage-result-blocker">
        {blocker}
      </p>
    ))}
    <time dateTime={result.recordedAt}>{displayTime(result.recordedAt)}</time>
  </div>
);
