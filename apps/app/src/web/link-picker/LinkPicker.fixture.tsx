import { QueryClient } from '@tanstack/react-query';
import { createRootRoute } from '@tanstack/react-router';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import type { LinkChoice } from '@visor/shared/link-picker/link-choice';
import { linkedId } from '@visor/shared/link-picker/offer';
import type { Linked, LinkOffer } from '@visor/shared/link-picker/offer';
import { useState } from 'react';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { openPage } from '~/web/testing/page.fixture';
import { useVimNavigation } from '~/web/vim/useVimNavigation';

import { LinkPicker } from './LinkPicker';

const OFFER: LinkOffer = new URLSearchParams(location.search).has('pulls')
  ? { work: true, web: true }
  : { work: true, pulls: false, events: true, projects: true, web: true };

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: Infinity } },
});

client.setQueryData(DASHBOARD_KEY, {
  ...dashboard,
  projects: [
    { path: '/repos/visor', name: 'visor', icon: 'code' },
    { path: '/repos/site', name: 'site', icon: 'globe' },
  ],
});

if (new URLSearchParams(location.search).has('vim')) setVimMode(true);

const Fixture = () => {
  const [linked, setLinked] = useState<Linked>({ project: ['/repos/site'] });

  const toggle = (choice: LinkChoice, set: boolean) => {
    const value = linkedId(choice).slice(`${choice.kind}:`.length);
    const one = choice.kind === 'ticket' || choice.kind === 'project';
    const others = one ? [] : (linked[choice.kind] ?? []).filter((item) => item !== value);

    setLinked({ ...linked, [choice.kind]: set ? [...others, value] : others });
  };

  useVimNavigation();

  return (
    <main id="main-content">
      <header>
        <h1>Fix the login redirect loop</h1>
        <LinkPicker
          offer={OFFER}
          linked={linked}
          onLink={(choice) => toggle(choice, true)}
          onUnlink={(choice) => toggle(choice, false)}
          single={['ticket', 'project']}
          className="chip"
          placement="bottom start"
        />
      </header>
      <output>{JSON.stringify(linked)}</output>
    </main>
  );
};

const root = createRootRoute({ component: Fixture });

await openPage(root, { client });
