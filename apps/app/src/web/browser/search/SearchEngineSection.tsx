import { DEFAULT_SEARCH_ENGINE, SEARCH_ENGINES } from '@visor/shared/browser/search-engine';
import { SelectMenu } from '@visor/ui/controls/SelectMenu';
import { SearchEngineIcon } from '@visor/ui/marks/SearchEngineIcon';
import { Check } from 'lucide-react';
import type { FC } from 'react';
import { Label, ListBoxItem, Select, SelectValue } from 'react-aria-components';

import { useSettingChanges } from '~/web/settings/setting-changes';

import { SEARCH_ENGINE_LABEL } from './search-words';
import { useSearchEngine } from './use-search-engine';

type SearchEngineSelectProps = { disabled: boolean };

export const SearchEngineSelect: FC<SearchEngineSelectProps> = ({ disabled }) => {
  const engine = useSearchEngine();
  const changes = useSettingChanges();

  const choose = (key: string | number | null) => {
    const chosen = SEARCH_ENGINES.find(({ id }) => id === key);

    if (!chosen || chosen.id === engine.id) return;

    changes.set(
      'searchEngine',
      chosen === DEFAULT_SEARCH_ENGINE ? undefined : chosen.id,
      'change the search engine',
    );
  };

  return (
    <Select
      className="field"
      data-setting-id="searchEngine"
      value={engine.id}
      onChange={choose}
      isDisabled={disabled}
    >
      <Label>{SEARCH_ENGINE_LABEL}</Label>
      <SelectMenu
        shown={
          <SelectValue>
            {() => (
              <>
                <SearchEngineIcon engine={engine.id} />
                <span className="option-label">{engine.name}</span>
              </>
            )}
          </SelectValue>
        }
      >
        {SEARCH_ENGINES.map(({ id, name }) => (
          <ListBoxItem key={id} id={id} textValue={name}>
            {({ isSelected }) => (
              <>
                <SearchEngineIcon engine={id} />
                <span className="option-label">{name}</span>
                {isSelected && <Check size={16} aria-hidden="true" />}
              </>
            )}
          </ListBoxItem>
        ))}
      </SelectMenu>
    </Select>
  );
};

export const SearchEngineSection: FC<SearchEngineSelectProps> = ({ disabled }) => (
  <fieldset className="settings-section">
    <legend>Search</legend>
    <p className="settings-section-description">
      Searches what you type in the browser pane's address field.
    </p>
    <SearchEngineSelect disabled={disabled} />
  </fieldset>
);
