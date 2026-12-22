import { DEFAULT_SEARCH_ENGINE, SEARCH_ENGINES } from '@visor/shared/browser/search-engine';
import { SearchEngineIcon } from '@visor/ui/marks/SearchEngineIcon';
import { Check, ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import {
  Button,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
} from 'react-aria-components';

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
      <Button className="select-trigger">
        <SelectValue>
          {() => (
            <>
              <SearchEngineIcon engine={engine.id} />
              <span className="option-label">{engine.name}</span>
            </>
          )}
        </SelectValue>
        <ChevronDown size={16} aria-hidden="true" />
      </Button>
      <Popover className="popover">
        <ListBox>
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
        </ListBox>
      </Popover>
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
