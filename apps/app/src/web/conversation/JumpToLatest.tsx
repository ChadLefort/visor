import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { ArrowDown } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import './assets/jump-latest.css';

type JumpToLatestProps = { shown: boolean; onJump: () => void };

export const JumpToLatest: FC<JumpToLatestProps> = ({ shown, onJump }) => (
  <div className="conversation-navigation" data-shown={shown || undefined} inert={!shown}>
    <TooltipTrigger>
      <Button className="jump-latest" aria-label="Jump to latest" onPress={onJump}>
        <ArrowDown size={20} strokeWidth={2.25} aria-hidden="true" />
      </Button>
      <Tooltip placement="left">Jump to latest</Tooltip>
    </TooltipTrigger>
  </div>
);
