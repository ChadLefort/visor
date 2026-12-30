import { useNavigate, useSearch } from '@tanstack/react-router';
import { describeSchedule } from '@visor/shared/crons/cron-schedule';
import { CRON_TEMPLATES } from '@visor/shared/crons/cron-templates';
import type { Cron } from '@visor/shared/crons/crons';
import { localTimeZone } from '@visor/shared/time/time-zone';
import { Switch } from '@visor/ui/controls/Switch';
import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/feedback/Skeleton';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { listOf, listValue } from '@visor/ui/search-params';
import { toast } from '@visor/ui/toasts/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Pencil, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useDashboardPart } from '~/web/data/dashboard';
import { FilterBar, FilteredEmpty } from '~/web/shared/filters/FilterChips';
import { applyFilter, countFilters, includesText } from '~/web/shared/filters/filters';
import { useTypedFilter } from '~/web/shared/filters/useTypedFilter';
import {
  heightOf,
  useRememberedHeights,
  useRememberHeights,
} from '~/web/shared/remembered-heights';

import { CronDetails } from './CronDetails';
import { CronEditor } from './CronEditor';
import type { CronTemplate } from './CronEditor';
import { CronRow, CronRowShell, CronRunsLegend } from './CronRow';
import { CRON_FILTERS } from './filters';
import { useCronAction } from './hooks';
import './assets/crons.css';

type Editing = { cron?: Cron; template?: CronTemplate } | undefined;

type SuggestedCronProps = { template: CronTemplate; onCustomize: () => void };

const SuggestedCron: FC<SuggestedCronProps> = ({ template, onCustomize }) => {
  const actions = useCronAction();
  const discord = Boolean(useDashboardPart((dashboard) => dashboard.discord?.home).data);

  const create = () =>
    actions.mutate(
      {
        action: 'create',
        input: {
          ...template,
          timeZone: localTimeZone(),
          enabled: true,
          ...(discord ? { discord } : {}),
        },
      },
      { onError: (error) => toast.error(`Couldn't turn on ${template.name}`, { error }) },
    );

  return (
    <CronRowShell
      name={template.name}
      enabled={false}
      prompt={template.prompt}
      when={describeSchedule(template.schedule)}
      next="Suggested"
      toggle={
        <Switch
          aria-label={`Run ${template.name} on schedule`}
          isSelected={actions.pending}
          isDisabled={actions.pending}
          onChange={(enabled) => {
            if (enabled) create();
          }}
        />
      }
      actions={
        <Button
          className="button button-quiet"
          aria-label={`Customize ${template.name}`}
          onPress={onCustomize}
        >
          <Pencil size={16} aria-hidden="true" />
          Customize
        </Button>
      }
    />
  );
};

type SuggestedCronsProps = { onCustomize: (template: CronTemplate) => void };

const SuggestedCrons: FC<SuggestedCronsProps> = ({ onCustomize }) => (
  <>
    <p className="crons-empty">
      No crons yet. Switch one of these on to run it on its schedule, or make your own.
    </p>
    <ul className="cron-rows" aria-label="Suggested crons" {...{ [VIM.list]: 'controls' }}>
      {CRON_TEMPLATES.map((template) => (
        <SuggestedCron
          key={template.name}
          template={template}
          onCustomize={() => onCustomize(template)}
        />
      ))}
    </ul>
  </>
);

const SKELETON_CRONS = 6;

const CronRowSkeleton: FC<{ index: number; height?: { blockSize: number } }> = ({
  index,
  height,
}) => (
  <li className="cron-row" style={{ ...wave(index * 3), ...height }}>
    <span className="cron-row-toggle">
      <Bone width={36} height={20} />
    </span>
    <div className="cron-row-about">
      <h3>
        <Bone width={index % 2 ? 170 : 220} />
      </h3>
      <p>
        <Bone width={lineWidth(index)} />
      </p>
    </div>
    <span className="cron-row-when">
      <Bone width={110} />
    </span>
    <span className="cron-row-next">
      <Bone width={100} />
    </span>
    <div className="cron-row-runs">
      <Bone width={108} />
    </div>
    <div className="cron-row-actions">
      <Bone width={72} height={36} className="bone-box" />
    </div>
  </li>
);

const FilterBarSkeleton: FC = () => {
  const iconOnly = useIsMobile();

  return (
    <div className="filter-bar" aria-hidden="true">
      <span className="search-field search-field-inline">
        <Search size={17} />
        <input placeholder="Filter crons" disabled tabIndex={-1} />
      </span>
      <Bone
        width={iconOnly ? 'var(--control-height)' : 130}
        height="var(--control-height)"
        className="bone-box"
      />
    </div>
  );
};

const CronsSkeleton: FC<{ heights: ReturnType<typeof useRememberedHeights> }> = ({ heights }) => (
  <ul className="cron-rows" {...skeleton('Loading crons')}>
    {range(heights?.length || SKELETON_CRONS).map((index) => (
      <CronRowSkeleton key={index} index={index} height={heightOf(heights, index)} />
    ))}
  </ul>
);

const useCronFilters = (crons: Cron[]) => {
  const { show, q = '' } = useSearch({ from: '/_workspace/bot/crons' });
  const navigate = useNavigate({ from: '/bot/crons' });

  const change = (next: { show?: string | string[]; q?: string }) => {
    void navigate({ search: (previous) => ({ ...previous, ...next }), replace: true });
  };

  const text = useTypedFilter(q, (next) => change({ q: next || undefined }));

  const typed = crons.filter((cron) =>
    includesText(text.text, cron.name, cron.prompt, cron.script, cron.project),
  );

  return {
    filter: text.text,
    setFilter: text.change,
    show: listOf(show),
    setShow: (next: string[]) => change({ show: listValue(next) }),
    typed,
    shown: applyFilter(CRON_FILTERS, typed, listOf(show)),
  };
};

type CronsToolbarProps = {
  crons: number;
  loading: boolean;
  filters: ReturnType<typeof useCronFilters>;
  onNew: () => void;
};

const CronsToolbar: FC<CronsToolbarProps> = ({ crons, loading, filters, onNew }) => {
  const iconOnly = useIsMobile();

  return (
    <header className="crons-toolbar">
      {loading && <FilterBarSkeleton />}
      {crons > 1 && (
        <FilterBar
          what="crons"
          filter={filters.filter}
          onFilter={filters.setFilter}
          chips={{
            options: countFilters(CRON_FILTERS, filters.typed),
            total: filters.typed.length,
            value: filters.show,
            onChange: filters.setShow,
            iconOnly,
          }}
        />
      )}
      <Button className="button button-primary" onPress={onNew}>
        <Plus size={17} aria-hidden="true" />
        New cron
      </Button>
    </header>
  );
};

type CronRowsProps = {
  crons: Cron[];
  shown: Cron[];
  complete: boolean;
  onEdit: (cron: Cron) => void;
};

const CronRows: FC<CronRowsProps> = ({ crons, shown, complete, onEdit }) => {
  const [list, setList] = useState<HTMLUListElement | null>(null);
  const [opened, setOpened] = useState<string>();
  const details = crons.find(({ id }) => id === opened);

  useRememberHeights('bot:crons', complete ? list : null);

  return (
    <>
      <ul ref={setList} className="cron-rows" {...{ [VIM.list]: 'controls' }}>
        {shown.map((cron) => (
          <CronRow
            key={cron.id}
            cron={cron}
            onEdit={() => onEdit(cron)}
            onDetails={() => setOpened(cron.id)}
          />
        ))}
      </ul>
      <CronRunsLegend />
      {details && <CronDetails cron={details} onClose={() => setOpened(undefined)} />}
    </>
  );
};

export const CronsView: FC = () => {
  const saved = useDashboardPart((dashboard) => dashboard.crons);
  const [editing, setEditing] = useState<Editing>();
  const crons = saved.data ?? [];
  const filters = useCronFilters(crons);
  const heights = useRememberedHeights('bot:crons');
  const { shown } = filters;

  return (
    <section className="bot-panel" aria-label="Crons">
      <CronsToolbar
        crons={crons.length}
        loading={saved.isPending}
        filters={filters}
        onNew={() => setEditing({})}
      />
      {saved.isPending && <CronsSkeleton heights={heights} />}
      {saved.data && !crons.length && (
        <SuggestedCrons onCustomize={(template) => setEditing({ template })} />
      )}
      {crons.length > 0 && !shown.length && <FilteredEmpty what="crons" />}
      {shown.length > 0 && (
        <CronRows
          crons={crons}
          shown={shown}
          complete={shown.length === crons.length}
          onEdit={(cron) => setEditing({ cron })}
        />
      )}
      {editing && (
        <CronEditor
          key={editing.cron?.id ?? editing.template?.name ?? 'new'}
          cron={editing.cron}
          template={editing.template}
          onClose={() => setEditing(undefined)}
        />
      )}
    </section>
  );
};
