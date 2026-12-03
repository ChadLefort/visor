import { Button } from '@visor/ui/controls/controls';
import { CircleHelp } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { Dialog, DialogTrigger, Popover } from 'react-aria-components';
import './assets/help-tip.css';

type HelpTipProps = { label: string; children: ReactNode };

export const HelpTip: FC<HelpTipProps> = ({ label, children }) => (
  <DialogTrigger>
    <Button className="help-tip-trigger" aria-label={label}>
      <CircleHelp size={16} aria-hidden="true" />
    </Button>
    <Popover className="help-tip-popover" placement="top" offset={8}>
      <Dialog className="help-tip" aria-label={label}>
        {children}
      </Dialog>
    </Popover>
  </DialogTrigger>
);
