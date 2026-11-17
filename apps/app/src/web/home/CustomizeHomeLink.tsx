import { Link } from '@tanstack/react-router';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { Pencil } from 'lucide-react';
import type { FC } from 'react';
import { Focusable } from 'react-aria-components';

/** Opens Customize Home, from the corner of Home. */
export const CustomizeHomeLink: FC = () => (
  <TooltipTrigger>
    <Focusable>
      <Link to="/settings/home" className="icon-button home-customize" aria-label="Customize Home">
        <Pencil size={18} aria-hidden="true" />
      </Link>
    </Focusable>
    <Tooltip placement="bottom">Customize Home</Tooltip>
  </TooltipTrigger>
);
