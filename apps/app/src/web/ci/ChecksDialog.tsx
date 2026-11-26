import { useQueries, useQueryClient } from '@tanstack/react-query';
import { overallCiState, pullsCiState } from '@visor/shared/ci/checks';
import type { CiView } from '@visor/shared/ci/view';
import { ticketPulls } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { useIsMobile } from '@visor/ui/useIsMobile';
import type * as React from 'react';
import { lazy, Suspense, useState } from 'react';

import { CiStatusIcon } from '@/web/github/CiStatusIcon';

import { ciViewOptions } from './queries';
import './assets/ci.css';

// The checks dialog pulls in logs and re-run actions, so load it only once opened.
const ChecksModal = lazy(() =>
  import('./ChecksModal').then((module) => ({ default: module.ChecksModal })),
);

const runsState = (view: CiView | undefined) =>
  overallCiState((view?.runs ?? []).map((run) => run.state));

const useCheckViews = (ticket: Ticket, pulls: ReturnType<typeof ticketPulls>, refresh: number) => {
  const client = useQueryClient();
  const mobile = useIsMobile();

  return useQueries({
    queries: pulls.map((pull) => ({
      ...ciViewOptions({ ...ticket, pull: pull.url }, refresh),
      placeholderData: mobile
        ? () =>
            client.getQueryData(
              ciViewOptions({ ...ticket, pull: pull.url }, Math.max(0, refresh - 1)).queryKey,
            )
        : undefined,
    })),
  });
};

export const ChecksButton: React.FC<{ ticket: Ticket }> = ({ ticket }) => {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const pulls = ticketPulls(ticket);
  const [picked, setPicked] = useState<string>();

  const shown =
    pulls.find((pull) => pull.url === picked)?.url ?? ticket.pullRequest?.url ?? pulls.at(-1)?.url;

  const views = useCheckViews(ticket, pulls, refresh);

  const view =
    views[
      Math.max(
        0,
        pulls.findIndex((pull) => pull.url === shown),
      )
    ];

  const states = views.map((read) => (read.isPending ? 'running' : runsState(read.data)));

  if (!view) return null;

  return (
    <>
      <Button
        className="button header-link"
        onPress={() => {
          setMounted(true);
          setOpen(true);
        }}
      >
        <CiStatusIcon
          state={views.some((read) => read.isPending) ? 'running' : pullsCiState(states)}
        />
        Checks
      </Button>
      {mounted && (
        <Suspense fallback={null}>
          <ChecksModal
            isOpen={open}
            onOpenChange={setOpen}
            ticket={ticket}
            pulls={pulls}
            states={states}
            shown={shown}
            view={view}
            onPick={setPicked}
            refresh={refresh}
            onRefresh={() => setRefresh((value) => value + 1)}
          />
        </Suspense>
      )}
    </>
  );
};
