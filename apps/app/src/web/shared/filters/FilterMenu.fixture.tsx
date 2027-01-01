import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import { useRememberedFilter } from '~/web/router/remembered-search';
import { VimKeys } from '~/web/vim/VimKeys.fixture';

import { SidebarFilters, SidebarSearch } from '../SidebarSearch';
import { FilterMenu } from './FilterMenu';
import { PageFilter } from './PageFilter';
import { PageSearch } from './PageSearch';

const OPTIONS = [
  { id: 'attention', label: 'Needs attention', count: 2 },
  { id: 'working', label: 'Working', count: 3 },
  { id: 'waiting', label: 'Waiting', count: 0 },
  { id: 'discord', label: 'Discord', group: 'Kind', count: 1 },
];

const loaded = crypto.randomUUID();

export const FilterMenuFixture = () => {
  const [query, setQuery] = useState('release');
  const [state, setState] = useRememberedFilter('fixture:state');
  const [repository, setRepository] = useRememberedFilter('fixture:repository');
  const [shown, setShown] = useState<string[]>([]);

  return (
    <main
      className="page"
      style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 24 }}
    >
      <VimKeys />
      <h1>Filters</h1>
      <section aria-label="Sidebar controls" style={{ width: 'min(340px, 100%)' }}>
        <SidebarSearch
          label="Search conversations"
          placeholder="Search conversations…"
          value={query}
          onChange={setQuery}
        >
          <SidebarFilters
            label="Filter conversations"
            options={OPTIONS}
            total={5}
            value={state}
            onChange={setState}
          />
        </SidebarSearch>
      </section>
      <section
        aria-label="List controls"
        style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}
      >
        <PageSearch
          label="Filter crons"
          placeholder="Filter crons"
          value={query}
          onChange={setQuery}
        >
          <PageFilter
            label="Show crons"
            groups={[{ key: 'show', title: 'Show', options: OPTIONS, value: shown }]}
            onChange={({ show = [] }) => setShown(show)}
          />
        </PageSearch>
        <FilterMenu
          label="Repository"
          options={[
            { id: 'owner/pi', label: 'owner/pi', count: 2 },
            { id: 'owner/notes', label: 'owner/notes', count: 3 },
            ...Array.from({ length: 36 }, (_, index) => ({
              id: `owner/project-${index + 1}`,
              label: `owner/project-${index + 1}-with-a-long-repository-name`,
              count: index + 1,
            })),
          ]}
          value={repository}
          onChange={setRepository}
        />
      </section>
      <output hidden data-load={loaded}>
        {JSON.stringify({ state, repository, shown, query })}
      </output>
    </main>
  );
};

const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <FilterMenuFixture />
    </PreferencesProvider>,
  );
}
