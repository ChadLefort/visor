import type { GithubCheckState } from '@visor/shared/github/github';
import { Button } from '@visor/ui/controls/controls';
import { ChevronRight } from 'lucide-react';
import type * as React from 'react';
import { useState } from 'react';
import { Disclosure, DisclosurePanel, Heading } from 'react-aria-components';

import { CiStatusIcon } from './CiStatusIcon';

type StepDisclosureProps = {
  name: string;
  state: GithubCheckState;
  count?: number;
  open: boolean;
  onToggle: (open: boolean) => void;
  children: React.ReactNode;
};

export const StepDisclosure: React.FC<StepDisclosureProps> = ({
  name,
  state,
  count,
  open,
  onToggle,
  children,
}) => {
  // Once opened, the log stays drawn so it shrinks away as it closes.
  const [opened, setOpened] = useState(open);

  if (open && !opened) setOpened(true);

  return (
    <Disclosure className="step-log-step" isExpanded={open} onExpandedChange={onToggle}>
      <Heading level={4}>
        <Button slot="trigger" className="step-log-row">
          <ChevronRight size={14} className="step-log-chevron" aria-hidden="true" />
          <CiStatusIcon state={state} size={15} />
          <span className="step-log-name">{name}</span>
          <span className="step-log-meta">
            {count !== undefined && `${count} ${count === 1 ? 'line' : 'lines'}`}
          </span>
        </Button>
      </Heading>
      <DisclosurePanel className="step-log-panel">{(open || opened) && children}</DisclosurePanel>
    </Disclosure>
  );
};
