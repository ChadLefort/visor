import { Link } from '@tanstack/react-router';
import { markFor } from '@visor/shared/models/model-availability';
import type { ModelMark } from '@visor/shared/models/model-availability';
import { modelReference } from '@visor/shared/models/model-options';
import type { ModelOption } from '@visor/shared/models/model-options';
import {
  contextWindowLabel,
  favoriteKey,
  filterModels,
  modelSections,
  supportsReasoning,
} from '@visor/shared/models/model-picker';
import type { ModelPickerPreferences } from '@visor/shared/models/model-preferences';
import { keepDeleteKeys } from '@visor/ui/controls/autocomplete-keys';
import { Input, Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { sharesProviderIcon } from '@visor/ui/marks/provider-marks';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { intoResultsPane, usePickerKeys } from '@visor/ui/vim/usePickerKeys';
import { VimMode } from '@visor/ui/vim/VimMode';
import { Brain, Check, Search, Star, X } from 'lucide-react';
import type * as React from 'react';
import { useState } from 'react';
import {
  Autocomplete,
  Button,
  Collection,
  GridList,
  GridListHeader,
  GridListItem,
  GridListSection,
  Group,
  Heading,
  ListLayout,
  SearchField,
  Text,
  ToggleButton,
  ToggleButtonGroup,
  Virtualizer,
} from 'react-aria-components';

import type { Unavailable } from './availability';
import { ModelPickerAlert } from './ModelPickerAlert';
import type { AlertIds } from './ModelPickerAlert';

const supportsAnyLevel = (model: ModelOption) => model.thinkingLevels.length > 0;

type ModelListViewportProps = {
  virtualized: boolean;
  children: React.ReactNode;
  onDismiss?: () => void;
};

const ModelListViewport: React.FC<ModelListViewportProps> = ({
  virtualized,
  children,
  onDismiss,
}) => {
  const isMobile = useIsMobile();

  return (
    <div
      className="model-list-scope"
      onKeyDownCapture={(event) => {
        // The collection consumes Escape before the enclosing popover can dismiss.
        if (event.key === 'Escape' && onDismiss) {
          event.stopPropagation();
          onDismiss();
        }
      }}
    >
      {virtualized ? (
        <Virtualizer
          layout={ListLayout}
          layoutOptions={{
            estimatedRowHeight: 64,
            estimatedHeadingHeight: 40,
            padding: isMobile ? 0 : 16,
          }}
        >
          {children}
        </Virtualizer>
      ) : (
        children
      )}
    </div>
  );
};

type ModelPickerContentProps = {
  models: ModelOption[];
  hidden?: ModelOption[];
  hiddenKey?: string;
  selected?: Pick<ModelOption, 'provider' | 'id' | 'name'>;
  unavailable?: Unavailable;
  alertIds: AlertIds;
  marks?: readonly ModelMark[];
  clearLabel?: string;
  preferences?: ModelPickerPreferences;
  context?: 'conversation' | 'defaults';
  purpose?: string;
  title?: string;
  onFavoriteChange: (model: ModelOption, favorite: boolean) => void;
  onSelect: (model: ModelOption) => void;
  onClear?: () => void;
  onDismiss?: () => void;
  footerAction?: { label: string; onPress: () => void };
  showHeading?: boolean;
};

type ModelContext = NonNullable<ModelPickerContentProps['context']>;

const useModelFilters = (models: ModelOption[], preferences?: ModelPickerPreferences) => {
  const [query, setQuery] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [provider, setProvider] = useState('');
  const favorites = preferences?.favorites ?? [];
  const filtered = filterModels(models, favorites, query, { favoritesOnly, provider });
  const sections = modelSections(filtered, favorites);
  const providers = [...new Set(models.map((model) => model.provider))].sort();

  return {
    query,
    setQuery,
    favoritesOnly,
    setFavoritesOnly,
    provider,
    setProvider,
    favorites,
    filtered,
    sections,
    providers,
  };
};

type ModelFilters = ReturnType<typeof useModelFilters>;

const isSelectable = (context: ModelContext, model: ModelOption) =>
  context === 'defaults' || supportsAnyLevel(model);

export const ModelPickerContent: React.FC<ModelPickerContentProps> = ({
  context = 'conversation',
  showHeading = true,
  ...props
}) => {
  const { selected, onDismiss } = props;
  const currentKey = selected ? favoriteKey(selected) : undefined;

  const listed = (list: readonly ModelOption[]) =>
    list.find((model) => favoriteKey(model) === currentKey);

  const hiddenCurrent = listed(props.models) ? undefined : listed(props.hidden ?? []);
  const models = hiddenCurrent ? [...props.models, hiddenCurrent] : props.models;
  const list = { ...props, models, hiddenKey: hiddenCurrent && currentKey };
  const filters = useModelFilters(models, props.preferences);
  const missingSelection = selected && !listed(models);

  return (
    <>
      <ModelPickerHeading
        context={context}
        showHeading={showHeading}
        purpose={props.purpose}
        title={props.title}
      />
      {selected && props.unavailable ? (
        <ModelPickerAlert
          ids={props.alertIds}
          model={{ provider: selected.provider, modelId: selected.id, name: selected.name }}
          unavailable={props.unavailable}
        />
      ) : (
        missingSelection && (
          <p className="model-picker-meta model-picker-feedback">
            Current: {modelReference(selected.provider, selected.id)} · Not listed
          </p>
        )
      )}
      <Autocomplete inputValue={filters.query} onInputChange={filters.setQuery} disableVirtualFocus>
        <div className="model-picker-filters">
          <div className="model-search-toolbar">
            <ModelSearch onDismiss={onDismiss} />
            <ToggleButton
              className="model-filter-favorites"
              aria-label="Favorites"
              isSelected={filters.favoritesOnly}
              onChange={filters.setFavoritesOnly}
            >
              <Star size={18} aria-hidden="true" />
            </ToggleButton>
          </div>
          {filters.providers.length > 1 && <ProviderChips filters={filters} />}
        </div>
        <ModelList {...list} context={context} filters={filters} currentKey={currentKey} />
      </Autocomplete>
      <ModelPickerFooter {...list} filters={filters} />
    </>
  );
};

type ModelPickerHeadingProps = {
  context: ModelContext;
  showHeading: boolean;
  purpose?: string;
  title?: string;
};

const ModelPickerHeading: React.FC<ModelPickerHeadingProps> = ({
  context,
  showHeading,
  purpose,
  title,
}) =>
  showHeading ? (
    <div className="model-picker-heading">
      <Heading slot="title">
        {title ?? (context === 'defaults' ? 'Default model' : 'Model')}
      </Heading>
      <span className="model-picker-hint">
        {context === 'defaults' ? (purpose ?? 'For new tasks') : 'Applies to the next request'}
      </span>
    </div>
  ) : null;

type ModelSearchProps = { onDismiss?: () => void };

const ModelSearch: React.FC<ModelSearchProps> = ({ onDismiss }) => {
  const isMobile = useIsMobile();
  const keys = usePickerKeys({ onClose: () => onDismiss?.() });

  return (
    // Phones skip focusing it, so the keyboard doesn't cover the list on open.
    <SearchField
      className="model-search-field"
      aria-label="Search models"
      autoFocus={!isMobile}
      {...{ [VIM.pane]: true, [VIM.mode]: keys.mode }}
    >
      <Group className="model-search field-ring">
        <Search size={17} aria-hidden="true" />
        <Input
          noPasswordManager
          data-sheet-autofocus="false"
          placeholder="Search models…"
          onFocusCapture={keys.onFocusCapture}
          onKeyDown={intoResultsPane('.model-list [role="row"]')}
          {...{ [VIM.paneFocus]: true }}
          onKeyDownCapture={(event) => {
            keepDeleteKeys(event);
            keys.onKeyDownCapture(event);

            if (event.key === 'Escape' && !event.isPropagationStopped() && onDismiss) {
              event.stopPropagation();
              onDismiss();
            }
          }}
        />
        <VimMode mode={keys.mode} />
        <TooltipTrigger>
          <Button aria-label="Clear model search">
            <X size={16} />
          </Button>
          <Tooltip>Clear model search</Tooltip>
        </TooltipTrigger>
      </Group>
    </SearchField>
  );
};

type ProviderChipsProps = { filters: ModelFilters };

const ProviderChips: React.FC<ProviderChipsProps> = ({ filters }) => {
  const { providers, provider, setProvider } = filters;

  return (
    <ToggleButtonGroup
      aria-label="Filter by provider"
      className="model-provider-chips"
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[provider ? JSON.stringify([provider]) : 'all']}
      onSelectionChange={(keys) => {
        const [key] = keys;

        setProvider(providers.find((id) => JSON.stringify([id]) === key) ?? '');
      }}
    >
      <ToggleButton id="all" className="model-provider-chip">
        All
      </ToggleButton>
      {providers.map((id) => (
        <ToggleButton key={id} id={JSON.stringify([id])} className="model-provider-chip">
          <ProviderIcon provider={id} size={15} />
          {id}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
};

type ModelListProps = Omit<ModelPickerContentProps, 'context'> & {
  context: ModelContext;
  filters: ModelFilters;
  currentKey?: string;
};

const ModelList: React.FC<ModelListProps> = (props) => {
  const { models, filters, currentKey, context, preferences, onSelect } = props;
  const { favorites, filtered, sections } = filters;
  const virtualized = models.length > 100;

  return (
    <ModelListViewport virtualized={virtualized} onDismiss={props.onDismiss}>
      {/* A virtualized list pads its rows itself; CSS padding would push them past the edge. */}
      <GridList
        className="model-list"
        style={
          virtualized
            ? {
                height: Math.max(104, Math.min(360, filtered.length * 64 + sections.length * 40)),
                flex: '1 1 auto',
                padding: 0,
              }
            : undefined
        }
        aria-label={context === 'defaults' ? 'Known models' : 'Available models'}
        items={sections}
        dependencies={[
          favorites,
          currentKey,
          preferences,
          props.onFavoriteChange,
          context,
          props.marks,
        ]}
        selectionMode="none"
        keyboardNavigationBehavior="tab"
        renderEmptyState={() => (
          <p className="model-picker-empty">
            {models.length
              ? 'No models match these filters.'
              : 'No models are listed by the current Visor filter and catalog.'}
          </p>
        )}
        onAction={(key) => {
          const model = filtered.find((option) => favoriteKey(option) === key);

          if (model && isSelectable(context, model)) onSelect(model);
        }}
      >
        {(section) => <ModelSection id={section.id} section={section} list={props} />}
      </GridList>
    </ModelListViewport>
  );
};

type ModelSectionProps = {
  id: string;
  section: ModelFilters['sections'][number];
  list: ModelListProps;
};

const ModelSection: React.FC<ModelSectionProps> = ({ id, section, list }) => (
  <GridListSection id={id} className="model-section">
    <GridListHeader className="model-section-title">{section.title}</GridListHeader>
    <Collection
      items={section.models}
      dependencies={[list.filters.favorites, list.currentKey, list.preferences, list.marks]}
    >
      {(model) => <ModelRow id={favoriteKey(model)} model={model} list={list} />}
    </Collection>
  </GridListSection>
);

type ModelRowProps = { id: string; model: ModelOption; list: ModelListProps };

const ModelRow: React.FC<ModelRowProps> = ({ id, model, list }) => {
  const { currentKey, context, preferences, onFavoriteChange } = list;
  const current = currentKey === favoriteKey(model);
  const favorite = list.filters.favorites.includes(favoriteKey(model));
  const selectable = isSelectable(context, model);
  const mark = markFor(list.marks, { provider: model.provider, modelId: model.id });
  const refused = mark?.kind === 'refused' ? mark : undefined;

  const twin = list.models.find(
    (option) =>
      option.name === model.name &&
      favoriteKey(option) !== favoriteKey(model) &&
      sharesProviderIcon(option.provider, model.provider),
  );

  const distinction = twin && (twin.provider === model.provider ? model.id : model.provider);

  return (
    <GridListItem
      id={id}
      textValue={`${model.name} ${model.id} ${model.provider}`}
      aria-label={model.name}
      className="model-row"
      data-current={current || undefined}
      isDisabled={!selectable}
    >
      <ModelRowText
        model={model}
        distinction={distinction}
        hidden={list.hiddenKey === favoriteKey(model)}
        current={current}
        selectable={selectable}
        unavailable={refused?.reason}
      />
      <span className="model-current" aria-hidden="true">
        {current && <Check size={16} />}
      </span>
      <ToggleButton
        className="model-favorite"
        aria-label={`${favorite ? 'Remove' : 'Add'} ${model.name} (${model.provider}) ${favorite ? 'from' : 'to'} favorites`}
        isSelected={favorite}
        isDisabled={!preferences}
        onChange={(value) => onFavoriteChange(model, value)}
      >
        <Star size={16} aria-hidden="true" />
      </ToggleButton>
    </GridListItem>
  );
};

type ModelRowTextProps = Pick<ModelRowProps, 'model'> & {
  distinction?: string;
  hidden: boolean;
  current: boolean;
  selectable: boolean;
  unavailable?: string;
};

const ModelRowText: React.FC<ModelRowTextProps> = ({
  model,
  distinction,
  hidden,
  current,
  selectable,
  unavailable,
}) => {
  const window = contextWindowLabel(model.contextWindow);
  const identity = `${model.provider} · ${model.id}`;

  return (
    <>
      <span className="model-row-text">
        <ProviderIcon provider={model.provider} size={16} />
        <Text className="model-row-name" title={identity}>
          {model.name}
        </Text>
        {hidden && (
          <span className="badge model-hidden-tag" aria-hidden="true">
            hidden
          </span>
        )}
        {unavailable && (
          <span
            className="badge badge-warning model-unavailable-tag"
            title={unavailable}
            aria-hidden="true"
          >
            Unavailable
          </span>
        )}
        <Text slot="description" className="model-row-id">
          {distinction && <span aria-hidden="true">{distinction}</span>}
          <span className="sr-only">
            {identity}
            {current && ' · Current model'}
            {hidden && ' · Hidden from the picker'}
            {!selectable && ' · No supported thinking levels'}
            {unavailable && ` · Unavailable: ${unavailable}`}
          </span>
        </Text>
      </span>
      <span className="model-capability" title="Supports thinking levels">
        {supportsReasoning(model) && (
          <>
            <Brain size={15} aria-hidden="true" />
            <span className="sr-only"> · Supports thinking levels</span>
          </>
        )}
      </span>
      <span className="model-context" title={window && `${model.contextWindow} token context`}>
        {window}
        {window && <span className="sr-only"> token context</span>}
      </span>
    </>
  );
};

type ModelPickerFooterProps = Pick<
  ModelPickerContentProps,
  'models' | 'onClear' | 'clearLabel' | 'onDismiss' | 'footerAction'
> & { filters: ModelFilters };

const ModelPickerFooter: React.FC<ModelPickerFooterProps> = ({
  models,
  clearLabel = 'Use default model',
  onClear,
  onDismiss,
  footerAction,
  filters,
}) => (
  <div className="model-picker-footer">
    <span className="model-picker-count" role="status">
      {filters.filtered.length} of {models.length} models
    </span>
    {footerAction ? (
      <Button
        className="model-picker-reset"
        onPress={() => {
          onDismiss?.();
          footerAction.onPress();
        }}
      >
        {footerAction.label}
      </Button>
    ) : (
      <Link
        className="model-picker-manage"
        to="/settings/$section"
        params={{ section: 'models' }}
        search={{ setting: 'models.picker' }}
        onClick={onDismiss}
      >
        Choose models
      </Link>
    )}
    {onClear && (
      <Button className="model-picker-reset" onPress={onClear}>
        {clearLabel}
      </Button>
    )}
  </div>
);
