import { modelMatches } from '@visor/shared/models/model-search';
import { errorText } from '@visor/ui/api';
import { Segment } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { useId, useState } from 'react';
import type { FC } from 'react';
import { RadioGroup, SwitchButton, SwitchField } from 'react-aria-components';

import { useRememberHeights } from '~/web/shared/remembered-heights';

import { providerGroups, toggled, usePickerModels } from './picker-models';
import type { ProviderGroup } from './picker-models';
import { PickerModelsBones } from './PickerModelsSkeleton';
import { useRememberCounts } from './remembered-counts';
import { PanelFilter, SettingsPanel } from './SettingsPanel';

type Choose = ReturnType<typeof usePickerModels>['choose'];

// The settings page is one Vim pane, so the providers under the filter are a pane of their own, as
// Keyboard's list is, and Ctrl+J reaches them from it. A switch or radio isn't a row by its
// structure, so each choice and switch is marked one: j and k step through them, Space works them,
// and { and } jump between providers. React Aria puts the input under its label, so the mark goes
// on through its ref.
const markRow = (input: HTMLInputElement | null) => input?.setAttribute(VIM.item, '');

type ProviderProps = { group: ProviderGroup; query: string; choose: Choose };

const ModelSwitches: FC<ProviderProps> = ({ group, query, choose }) => {
  const shown = group.models.filter((model) => modelMatches(model, query, 'words'));

  return (
    <ul className="capability-list" aria-label={`${group.provider} models`}>
      {shown.map((model) => (
        <li key={model.id}>
          <SwitchField
            inputRef={markRow}
            aria-label={`Show ${model.name} (${group.provider}) in the picker`}
            isSelected={group.chosen?.includes(model.id) === true}
            onChange={(on) => choose(group.provider, toggled(group, model.id, on))}
          >
            <SwitchButton className="switch capability-switch">
              <span className="settings-switch-label">
                <strong>{model.name}</strong>
                <span className="mono">{model.id}</span>
              </span>
              <span className="switch-track" aria-hidden="true" />
            </SwitchButton>
          </SwitchField>
        </li>
      ))}
    </ul>
  );
};

const ProviderModels: FC<ProviderProps> = ({ group, query, choose }) => {
  const title = useId();
  const narrowed = group.chosen !== undefined;

  return (
    <section className="picker-provider" aria-labelledby={title} data-provider={group.provider}>
      <div className="picker-provider-head">
        <h3 id={title} className="picker-provider-name">
          <ProviderIcon provider={group.provider} size={16} />
          {group.provider}
        </h3>
        <span className="settings-panel-count">
          {group.shown} of {group.models.length} shown
        </span>
        <RadioGroup
          className="segmented"
          aria-label={`${group.provider} models in the picker`}
          orientation="horizontal"
          value={narrowed ? 'chosen' : 'all'}
          onChange={(mode) =>
            choose(group.provider, mode === 'all' ? null : group.models.map((model) => model.id))
          }
        >
          <Segment value="all" inputRef={markRow}>
            All models
          </Segment>
          <Segment value="chosen" inputRef={markRow}>
            Only chosen
          </Segment>
        </RadioGroup>
      </div>
      {narrowed && <ModelSwitches group={group} query={query} choose={choose} />}
      <p className="picker-provider-rule">
        {narrowed
          ? `New models from ${group.provider} stay hidden until you turn them on.`
          : `Every model, including ones ${group.provider} adds later.`}
      </p>
    </section>
  );
};

export const PickerModels: FC = () => {
  const { visibility, chosen, choose } = usePickerModels();
  const [filter, setFilter] = useState('');
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const groups = visibility.data && chosen && providerGroups(visibility.data.models, chosen);
  const query = filter.trim();

  const matching = groups?.filter((group) =>
    group.models.some((model) => modelMatches(model, query, 'words')),
  );

  useRememberCounts(groups && { pickerProviders: groups.length });
  useRememberHeights('settings:picker-providers', query ? null : list);

  return (
    <fieldset className="settings-section" data-setting-id="models.picker">
      <legend>Models in the picker</legend>
      <p className="settings-section-description">
        Choose which models the picker offers. The model a chat is using always stays in its list.
      </p>
      {visibility.error && (
        <ErrorNotice retry={() => void visibility.refetch()}>
          {errorText(visibility.error)}
        </ErrorNotice>
      )}
      {!visibility.error && !matching && <PickerModelsBones />}
      {matching && (
        <SettingsPanel
          title="Models in the picker"
          toolbar={
            <PanelFilter
              label="Models"
              placeholder="Find a model…"
              value={filter}
              onChange={setFilter}
            />
          }
        >
          <div ref={setList} className="picker-providers" {...{ [VIM.pane]: true }}>
            {matching.map((group) => (
              <ProviderModels key={group.provider} group={group} query={query} choose={choose} />
            ))}
          </div>
          {!matching.length && (
            <p className="capability-empty">
              {query ? `Nothing matches “${filter}”.` : 'Sign in to a provider to see its models.'}
            </p>
          )}
        </SettingsPanel>
      )}
    </fieldset>
  );
};
