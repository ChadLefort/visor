import { Link } from '@tanstack/react-router';
import { IconButton, Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { persistedStore } from '@visor/ui/state/persisted';
import { Plus, X } from 'lucide-react';
import type { FC } from 'react';
import { Focusable } from 'react-aria-components';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

const invite = persistedStore<{ closed: boolean }>({
  key: 'visor:home:invite',
  defaults: { closed: false },
  schema: z.object({ closed: z.optional(z.boolean()) }),
});

export const HomeInvite: FC = () => {
  const closed = useStore(invite, (state) => state.closed);

  if (closed) return null;

  return (
    <div className="tool-capsule home-invite">
      <TooltipTrigger>
        <Focusable>
          <Link to="/settings/home">
            <Plus size={16} aria-hidden="true" />
            Add cards
          </Link>
        </Focusable>
        <Tooltip>Show your calendar, todos or running work here</Tooltip>
      </TooltipTrigger>
      <IconButton label="Don't show this again" onPress={() => invite.setState({ closed: true })}>
        <X size={16} aria-hidden="true" />
      </IconButton>
    </div>
  );
};
