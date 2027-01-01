import { useQuery } from '@tanstack/react-query';
import { CHECK_STATE } from '@visor/shared/ci/checks';
import type { GithubCheck } from '@visor/shared/github/github';
import { pullStatusLabel } from '@visor/shared/github/github-stage';
import type { FC } from 'react';
import { Link } from 'react-aria-components';

import { CiStatusIcon } from '~/web/github/CiStatusIcon';
import { PullStateIcon } from '~/web/github/parts';
import { pullOptions } from '~/web/github/queries';

import { PeekHeading, PeekRead } from './PeekParts';

const SHOWN = 5;

const Checks: FC<{ checks: readonly GithubCheck[] }> = ({ checks }) => {
  const more = checks.length - SHOWN;

  return (
    <ul className="peek-checks" aria-label="Checks">
      {checks
        .toSorted((a, b) => CHECK_STATE[a.state].order - CHECK_STATE[b.state].order)
        .slice(0, SHOWN)
        .map((check) => (
          <li key={check.url ?? check.name}>
            <CiStatusIcon state={check.state} size={14} />
            <span>{check.name}</span>
          </li>
        ))}
      {more > 0 && <li>{`${more} more ${more === 1 ? 'check' : 'checks'}`}</li>}
    </ul>
  );
};

export const PullPeek: FC<{ id: string }> = ({ id }) => {
  const at = id.lastIndexOf('#');
  const repository = id.slice(0, at);
  const number = id.slice(at + 1);
  const { data, error } = useQuery(pullOptions(repository, Number(number)));

  if (!data) return <PeekRead error={error} />;

  const { pull, checks } = data;

  return (
    <>
      <PeekHeading
        mark={<PullStateIcon pull={pull} size={16} />}
        title={pull.title}
        facts={[repository, `#${number}`, pullStatusLabel(pull)]}
      />
      {checks.length > 0 && <Checks checks={checks} />}
      <div className="peek-end">
        <Link className="button" href={pull.url} target="_blank" rel="noreferrer">
          Open on GitHub
        </Link>
        <span className="mono peek-changes">
          <ins>+{pull.additions}</ins> <del>−{pull.deletions}</del>
        </span>
      </div>
    </>
  );
};
