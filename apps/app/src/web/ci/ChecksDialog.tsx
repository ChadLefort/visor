import { useQueries, useQueryClient } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/chats/ticket';
import { overallCiState, pullsCiState } from '@visor/shared/ci/checks';
import { parsePullUrl } from '@visor/shared/github/github';
import { ticketPulls } from '@visor/shared/home/dashboard';
import type * as React from 'react';
import { lazy, Suspense, useState } from 'react';
import { Button } from 'react-aria-components';

import { CiStatusIcon } from '~/web/github/CiStatusIcon';
import { pullOptions, refreshPull } from '~/web/github/queries';

import './assets/ci.css';

const ChecksModal = lazy(() =>
  import('./ChecksModal').then((module) => ({ default: module.ChecksModal })),
);

const checkedPulls = (ticket: Ticket) =>
  ticketPulls(ticket).flatMap((pull) => {
    const target = parsePullUrl(pull.url);

    return target ? [{ ...pull, repository: `${target.owner}/${target.repo}` }] : [];
  });

export const ChecksButton: React.FC<{ ticket: Ticket }> = ({ ticket }) => {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [picked, setPicked] = useState<string>();
  const client = useQueryClient();
  const pulls = checkedPulls(ticket);

  const details = useQueries({
    queries: pulls.map(({ repository, number }) => pullOptions(repository, number)),
  });

  const indexOf = (url: string | undefined) => pulls.findIndex((pull) => pull.url === url);

  const index = [indexOf(picked), indexOf(ticket.pullRequest?.url), pulls.length - 1].find(
    (found) => found >= 0,
  );

  const shown = index === undefined ? undefined : pulls[index];
  const detail = index === undefined ? undefined : details[index];

  if (!shown || !detail) return null;

  const states = details.map(({ isPending, data }) =>
    isPending ? 'running' : overallCiState((data?.checks ?? []).map(({ state }) => state)),
  );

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
          state={details.some(({ isPending }) => isPending) ? 'running' : pullsCiState(states)}
        />
        Checks
      </Button>
      {mounted && (
        <Suspense fallback={null}>
          <ChecksModal
            isOpen={open}
            onOpenChange={setOpen}
            pulls={pulls}
            states={states}
            shown={shown.url}
            detail={detail}
            onPick={setPicked}
            onRefresh={() => void refreshPull(client, shown.repository, shown.number)}
          />
        </Suspense>
      )}
    </>
  );
};
