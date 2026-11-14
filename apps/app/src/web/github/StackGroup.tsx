import { pullsCiState } from '@visor/shared/ci/checks';
import { ChevronRight, GitBranch, Layers } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { Button, Disclosure, DisclosurePanel, Heading } from 'react-aria-components';

import { CiStatusIcon } from './CiStatusIcon';
import type { PullEntry } from './stacks';

type StackGroupProps = {
  stack: Extract<PullEntry, { kind: 'stack' }>;
  /** Its pull requests as rows of the list it sits in, in the stack's order, top first. */
  rows: ReactNode[];
  /** Opens at first, for a stack holding the pull request on screen or a part that needs work. */
  defaultExpanded?: boolean;
  className?: string;
};

/**
 * A stack's pull requests under one heading with the layers mark, folded by default. Opened, they
 * hang on a timeline, top of the stack first, each with its place in the stack, down to the base.
 */
export const StackGroup: FC<StackGroupProps> = ({
  stack,
  rows,
  defaultExpanded = false,
  className,
}) => (
  <Disclosure className={`pull-stack-group ${className ?? ''}`} defaultExpanded={defaultExpanded}>
    <Heading level={3} className="pull-stack-heading">
      <Button slot="trigger" className="pull-stack-toggle">
        <ChevronRight size={14} aria-hidden="true" className="pull-stack-chevron" />
        <Layers size={15} aria-hidden="true" />
        <span>Stack #{stack.number}</span>
        <span className="subtle-count">
          {stack.pulls.length === stack.size
            ? stack.size
            : `${stack.pulls.length} of ${stack.size}`}
        </span>
        {/* How the whole stack's checks stand, so a failing part shows while it's folded. */}
        <CiStatusIcon state={pullsCiState(stack.pulls.map((pull) => pull.checks))} size={14} />
      </Button>
    </Heading>
    <DisclosurePanel>
      <ol className="pull-stack-timeline" aria-label={`Stack #${stack.number}, top first`}>
        {stack.pulls.map((pull, index) => (
          <li key={pull.url}>
            <span
              className="pull-stack-step"
              aria-label={`Part ${pull.stack?.position} of ${stack.size}`}
            >
              {pull.stack?.position}
            </span>
            {rows[index]}
          </li>
        ))}
        {/* With its first part in view, the line ends at the branch the stack targets. */}
        {stack.pulls.at(-1)?.stack?.position === 1 && (
          <li className="pull-stack-base">
            <span className="pull-stack-step">
              <GitBranch size={12} aria-hidden="true" />
            </span>
            <code className="branch-chip">{stack.pulls.at(-1)?.base}</code>
          </li>
        )}
      </ol>
    </DisclosurePanel>
  </Disclosure>
);
