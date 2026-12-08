import { IconButton } from '@visor/ui/controls/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { FC, ReactNode } from 'react';
import { Button, Disclosure, DisclosurePanel, Heading } from 'react-aria-components';
import { useStore } from 'zustand';

import { choose, preferences } from '~/web/preferences/store';

type ProgressSectionProps = {
  id: string;
  label: string;
  title: ReactNode;
  openByDefault?: boolean;
  action?: ReactNode;
  children: ReactNode;
};

const parseIds = (ids: string) => new Set(ids ? ids.split(',') : []);

type ReopenProgressSectionProps = { id: string; activeKey: string };

export const ReopenProgressSection: FC<ReopenProgressSectionProps> = ({ id, activeKey }) => {
  const seen = useRef(activeKey);

  useEffect(() => {
    const previous = parseIds(seen.current);
    const current = parseIds(activeKey);

    seen.current = activeKey;

    if ([...current].some((item) => !previous.has(item)) && preferences.getState().closed[id]) {
      choose('closed', id, false);
    }
  }, [id, activeKey]);

  return null;
};

export const ProgressSection: FC<ProgressSectionProps> = ({
  id,
  label,
  title,
  openByDefault = false,
  action,
  children,
}) => {
  const expanded = useStore(preferences, (state) => state.progress[id] ?? openByDefault);
  const closed = useStore(preferences, (state) => state.closed[id] ?? false);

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
