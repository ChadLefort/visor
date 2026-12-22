import { useQuery } from '@tanstack/react-query';
import { newTabPage, newTabReturn } from '@visor/shared/browser/new-tab';
import { useEffect, useState } from 'react';
import type { FC, RefObject } from 'react';

import { addressHistory } from '~/web/browser/history';
import { useSearchEngine } from '~/web/browser/search/use-search-engine';
import { sitesQuery } from '~/web/browser/sites';

import { CustomizePanel } from './CustomizePanel';
import { StartField } from './StartField';
import { StartGroup } from './StartGroup';
import { useFavorites, useNewTabSections } from './use-new-tab-choices';
import { useTileKeys } from './use-tile-keys';
import './assets/new-tab.css';

const SITES_MS = 15_000;

const recentPages = () =>
  addressHistory().map(({ url, title, favicon }) => ({
    url,
    title,
    ...(favicon ? { icon: favicon } : {}),
  }));

const useNewTab = (query: string) => {
  const { sections } = useNewTabSections();
  const { favorites } = useFavorites();
  const engine = useSearchEngine();
  const { data, isError } = useQuery({ ...sitesQuery, refetchInterval: SITES_MS });
  const [recents] = useState(recentPages);
  const sites = data?.sites ?? (isError ? [] : undefined);
  const page = newTabPage({ sections, favorites, recents, query, ...(sites ? { sites } : {}) });

  return {
    groups: page.groups,
    noServers: page.noServers && data !== undefined,
    entered: newTabReturn(query, page.first, engine),
  };
};

const useFieldFocus = (field: RefObject<HTMLInputElement | null>) =>
  useEffect(() => {
    const pane = field.current?.closest('.browser-pane');

    if (pane?.contains(document.activeElement)) field.current?.focus();
  }, [field]);

type NewTabPageProps = {
  field: RefObject<HTMLInputElement | null>;
  customizing: boolean;
  onCustomized: () => void;
  onOpen: (url: string) => void;
};

export const NewTabPage: FC<NewTabPageProps> = ({ field, customizing, onCustomized, onOpen }) => {
  const [query, setQuery] = useState('');
  const { groups, noServers, entered } = useNewTab(query);
  const { tiles, enter, onKeyDown } = useTileKeys(field);

  useFieldFocus(field);

  return (
    <div className="new-tab">
      <div className="new-tab-scroll">
        <div className="new-tab-layout">
          {customizing && <CustomizePanel onDone={onCustomized} />}
          <div className="new-tab-content">
            <StartField
              field={field}
              query={query}
              says={entered?.says}
              onQueryChange={setQuery}
              onSubmit={() => entered && onOpen(entered.url)}
              onLeave={enter}
            />
            {/* oxlint-disable-next-line react-doctor/no-static-element-interactions -- It only hears the arrows on its tiles, which keep their own roles. */}
            <div ref={tiles} className="new-tab-groups" onKeyDown={onKeyDown}>
              {groups.map((group) => (
                <StartGroup
                  key={group.id}
                  group={group}
                  customizing={customizing}
                  onOpen={onOpen}
                />
              ))}
              {noServers && (
                <p className="new-tab-empty">
                  No servers are running. Start a ticket's servers and they show up here.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
