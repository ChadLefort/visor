import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import type { useSidebarLayout } from './useSidebarLayout';
import './assets/sidebar-toggle.css';

type SidebarToggleProps = {
  contentId?: string;
  layout: ReturnType<typeof useSidebarLayout>;
  /** What it collapses, which Code's file tree takes the sidebar's place for. */
  name?: string;
};

export const SidebarToggle: FC<SidebarToggleProps> = ({ contentId, layout, name = 'sidebar' }) => {
  const label = layout.collapsed ? `Show ${name}` : `Collapse ${name}`;

  return (
    <TooltipTrigger>
      <Button
        className="sidebar-toggle"
        aria-label={label}
        aria-expanded={!layout.collapsed}
        aria-controls={contentId}
        onPress={layout.toggle}
      >
        {layout.collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
      </Button>
      <Tooltip>{label}</Tooltip>
    </TooltipTrigger>
  );
};
