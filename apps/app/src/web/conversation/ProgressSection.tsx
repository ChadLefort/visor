import { Button, IconButton } from '@visor/ui/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight, X } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { Disclosure, DisclosurePanel, Heading } from 'react-aria-components';
import { useStore } from 'zustand';

import { choose, preferences } from '@/web/preferences/store';

type ProgressSectionProps = {
  id: string;
  label: string;
  title: ReactNode;
  /** Open until the owner folds it, for a section they act in, like an orchestrator's runs. */
  openByDefault?: boolean;
  /** A control beside the heading, like Add a run. */
  action?: ReactNode;
  children: ReactNode;
};

// The checklist, agents and review start folded under their heading; opening one holds across
// conversations. Its X closes it on this device until `/progress` brings it back.
export const ProgressSection: FC<ProgressSectionProps> = ({
  id,
  label,
  title,
  openByDefault = false,
  action,
  children,
}) => {
  const expanded = useStore(preferences, (state) => state.progress[id] ?? openByDefault);
  const closed = useStore(preferences, (state) => state.closed[id] === true);

  if (closed) return null;

  return (
    <Disclosure
      className="progress-group"
      aria-label={label}
      isExpanded={expanded}
      onExpandedChange={(open) => choose('progress', id, open)}
      // Folded, it's still a pane, so Ctrl+J lands on its toggle to open it.
      {...{ [VIM.pane]: true }}
    >
      <Heading level={3} className="progress-heading">
        <Button slot="trigger" className="progress-toggle" {...{ [VIM.section]: true }}>
          <ChevronRight size={14} aria-hidden="true" />
          {title}
        </Button>
        {action}
        <IconButton
          className="progress-close"
          label={`Close ${label}; /progress brings it back`}
          onPress={() => choose('closed', id, true)}
        >
          <X size={14} aria-hidden="true" />
        </IconButton>
      </Heading>
      <DisclosurePanel>{children}</DisclosurePanel>
    </Disclosure>
  );
};
