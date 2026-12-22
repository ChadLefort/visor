import type { GitAction, GitDistance, GitStatus } from '@visor/shared/git/git';
import { checkoutName, NO_UPSTREAM, panelActions } from '@visor/shared/git/panel-actions';
import { ArrowDown, ArrowUp, ChevronDown, GitBranch, GitPullRequestArrow } from 'lucide-react';
import type { FC } from 'react';
import { Button, Dialog, DialogTrigger, Heading, Popover } from 'react-aria-components';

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

const BranchActions: FC<BranchActionsProps> = ({ status, run }) => {
  const { upstream } = status;
  const { pull, push, rebase } = panelActions(status);

  return (
    <div className="git-branch-actions">
      <Button className="button" isDisabled={!pull} onPress={() => pull && run(pull)}>
        <ArrowDown size={15} aria-hidden="true" />
        Pull
      </Button>
      <Button
        className="button button-primary"
        isDisabled={!push}
        onPress={() => push && run(push)}
      >
        <ArrowUp size={15} aria-hidden="true" />
        Push{upstream?.ahead ? ` ${upstream.ahead}` : ''}
      </Button>
      {rebase && (
        <Button
          className="button"
          isDisabled={!rebase.action}
          onPress={() => rebase.action && run(rebase.action)}
        >
          <GitPullRequestArrow size={15} aria-hidden="true" />
          {rebase.label}
        </Button>
      )}
    </div>
  );
};

export const BranchRow: FC<BranchRowProps> = ({ status, run }) => {
  const name = checkoutName(status);

  return (
    <DialogTrigger>
      <Button className="git-branch-row">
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
              {!status.upstream && <p>{NO_UPSTREAM}</p>}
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
