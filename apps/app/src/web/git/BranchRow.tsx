import type { GitAction, GitDistance, GitStatus } from '@visor/shared/git';
import { Button } from '@visor/ui/controls';
import { ArrowDown, ArrowUp, ChevronDown, GitBranch, GitPullRequestArrow } from 'lucide-react';
import type { FC } from 'react';
import { Dialog, DialogTrigger, Heading, Popover } from 'react-aria-components';

type DistanceProps = { distance: GitDistance };

const Distance: FC<DistanceProps> = ({ distance }) => (
  <span
    className="git-distance mono"
    aria-label={`${distance.ahead} ahead, ${distance.behind} behind`}
  >
    <span className="git-distance-count" data-way="ahead" data-none={!distance.ahead || undefined}>
      <ArrowUp size={12} aria-hidden="true" />
      {distance.ahead}
    </span>
    <span
      className="git-distance-count"
      data-way="behind"
      data-none={!distance.behind || undefined}
    >
      <ArrowDown size={12} aria-hidden="true" />
      {distance.behind}
    </span>
  </span>
);

type BranchActionsProps = { status: GitStatus; run: (action: GitAction) => unknown };

type BranchRowProps = BranchActionsProps;

/** Pull, Push and Rebase onto the default branch, as the branch stands: a branch with all of it can't. */
const BranchActions: FC<BranchActionsProps> = ({ status, run }) => {
  const { branch, upstream, defaultBranch, remotes } = status;
  const remote = upstream?.name.split('/')[0] ?? remotes[0];

  return (
    <div className="git-branch-actions">
      <Button className="button" isDisabled={!upstream} onPress={() => run({ kind: 'pull' })}>
        <ArrowDown size={15} aria-hidden="true" />
        Pull
      </Button>
      <Button
        className="button button-primary"
        isDisabled={!branch || !remote}
        onPress={() => branch && remote && run({ kind: 'push', branch, remote, force: false })}
      >
        <ArrowUp size={15} aria-hidden="true" />
        Push{upstream?.ahead ? ` ${upstream.ahead}` : ''}
      </Button>
      {defaultBranch && branch !== defaultBranch && (
        <Button
          className="button"
          isDisabled={status.main?.behind === 0}
          onPress={() => run({ kind: 'rebase', onto: defaultBranch })}
        >
          <GitPullRequestArrow size={15} aria-hidden="true" />
          Rebase onto {defaultBranch}
        </Button>
      )}
    </div>
  );
};

/** The checked-out branch, opening where it stands against its upstream and the default branch. */
export const BranchRow: FC<BranchRowProps> = ({ status, run }) => {
  const name = status.branch ?? `Detached at ${status.head?.slice(0, 7) ?? 'nothing'}`;

  return (
    <DialogTrigger>
      <Button className="git-branch-row" aria-label={`${name}, where it stands`}>
        <GitBranch size={15} aria-hidden="true" />
        <span className="mono git-branch-name">{name}</span>
        {status.upstream && <Distance distance={status.upstream} />}
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
      <Popover className="popover git-branch-popover" placement="bottom start">
        <Dialog aria-label="Where this branch stands">
          {({ close }) => (
            <>
              <Heading slot="title" className="mono git-branch-name">
                {name}
              </Heading>
              <dl className="git-branch-distances">
                {[status.upstream, status.main].map(
                  (distance) =>
                    distance && (
                      <div key={distance.name}>
                        <dt className="mono">{distance.name}</dt>
                        <dd>
                          <Distance distance={distance} />
                        </dd>
                      </div>
                    ),
                )}
              </dl>
              {!status.upstream && <p>This branch has no upstream yet. Push sets one.</p>}
              {/* The popover gives way to the action's own preview or toast. */}
              <BranchActions
                status={status}
                run={(action) => {
                  close();

                  return run(action);
                }}
              />
            </>
          )}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
};
