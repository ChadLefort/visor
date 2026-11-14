import { Button, Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { CircleHelp } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import './assets/help-tip.css';

type HelpTipProps = { label: string; children: ReactNode };

export const HelpTip: FC<HelpTipProps> = ({ label, children }) => (
  <TooltipTrigger>
    <Button className="help-tip-trigger" aria-label={label}>
      <CircleHelp size={16} aria-hidden="true" />
    </Button>
    <Tooltip className="help-tip" placement="top" offset={6}>
      {children}
    </Tooltip>
  </TooltipTrigger>
);
