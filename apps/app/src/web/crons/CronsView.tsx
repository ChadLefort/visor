import { useNavigate, useSearch } from '@tanstack/react-router';
import { describeSchedule } from '@visor/shared/cron-schedule';
import type { Cron } from '@visor/shared/crons';
import { DiscordIcon } from '@visor/ui/BrandIcons';
import { Button } from '@visor/ui/controls';
import { listOf, listValue } from '@visor/ui/search-params';
import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/Skeleton';
import { toast } from '@visor/ui/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Pencil, Plus, Search } from 'lucide-react';
import { type FC, useState } from 'react';

import { useDashboardPart } from '@/web/data/dashboard';
import { FilterBar, FilteredEmpty } from '@/web/shared/filters/FilterChips';
import { applyFilter, countFilters, includesText } from '@/web/shared/filters/filters';
import { useTypedFilter } from '@/web/shared/filters/useTypedFilter';
import {
  heightOf,
  useRememberedHeights,
  useRememberHeights,
} from '@/web/shared/remembered-heights';
import { browserTimeZone } from '@/web/shared/time-zone';

import { CronCard, CronCardShell, CronSwitch } from './CronCard';
import { CronEditor, type CronTemplate } from './CronEditor';
import { CRON_FILTERS } from './filters';
import { useCronAction } from './hooks';
import { CRON_TEMPLATES } from './templates';
import './assets/crons.css';

type Editing = { cron?: Cron; template?: CronTemplate } | undefined;

type SuggestedCronMetaProps = { template: CronTemplate; discord: boolean };

const SuggestedCronMeta: FC<SuggestedCronMetaProps> = ({ template, discord }) => (
  <p className="cron-card-meta">
    <span>{describeSchedule(template.schedule)}</span>
    <span>Suggested</span>
    {discord && (
      <span className="cron-card-project">
        <DiscordIcon size={15} />
        Posts to Discord
      </span>
    )}
  </p>
);

type SuggestedCronFooterProps = { name: string; onCustomize: () => void };

const SuggestedCronFooter: FC<SuggestedCronFooterProps> = ({ name, onCustomize }) => (
  <>
    <p className="cron-runs-empty">Switch it on to run it on this schedule.</p>
    <div className="cron-card-actions">
      <Button
        className="button button-quiet"
        aria-label={`Customize ${name}`}
        onPress={onCustomize}
      >
        <Pencil size={16} />
        Customize
      </Button>
    </div>
  </>
);

type SuggestedCronProps = { template: CronTemplate; onCustomize: () => void };

// A starter looks like any other cron, switched off; switching it on creates it as is.
const SuggestedCron: FC<SuggestedCronProps> = ({ template, onCustomize }) => {
  const actions = useCronAction();
  const discord = Boolean(useDashboardPart((dashboard) => dashboard.discord?.home).data);

  const create = () =>
    actions.mutate(
      {
        action: 'create',
        input: {
          ...template,
          timeZone: browserTimeZone(),
          enabled: true,
          ...(discord ? { discord } : {}),
        },
      },
      { onError: (error) => toast.error(`Couldn't turn on ${template.name}`, { error }) },
    );

  return (
    <CronCardShell
      name={template.name}
      enabled={false}
      prompt={template.prompt}
      meta={<SuggestedCronMeta template={template} discord={discord} />}
      toggle={
        <CronSwitch
          name={template.name}
          isSelected={actions.pending}
          isDisabled={actions.pending}
          onChange={(enabled) => {
            if (enabled) create();
          }}
        />
      }
      footer={<SuggestedCronFooter name={template.name} onCustomize={onCustomize} />}
    />
  );
};

type SuggestedCronsProps = { onCustomize: (template: CronTemplate) => void };

const SuggestedCrons: FC<SuggestedCronsProps> = ({ onCustomize }) => (
  <>
    <p className="crons-empty">
      No crons yet. Switch one of these on, or make your own with New cron.
    </p>
    <ul className="crons-list" aria-label="Suggested crons" {...{ [VIM.list]: 'controls' }}>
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

/** The crons a skeleton shows: about as many as an owner keeps. */
const SKELETON_CRONS = 6;

// The last run, as the first card's footer has it: its status and time, and Open chat.
const RunSkeleton: FC = () => (
  <span className="cron-run">
    <Bone width={170} />
    <span className="button button-quiet cron-run-chat">
      <Bone width={64} />
    </span>
  </span>
);

// A card as it lands: a title and schedule over the switch, a prompt of a line or two, and the last
// run beside Run now, Edit and Delete. The stacks keep each bone a whole line tall, and the schedule's
// two parts wrap where the real ones do.
const CronCardSkeleton: FC<{ index: number; height?: { blockSize: number } }> = ({
  index,
  height,
}) => (
  <li className="cron-card card" style={{ ...wave(index * 3), ...height }}>
    <header className="cron-card-header">
      <div className="cron-card-title">
        <h3 className="skeleton-stack">
          <Bone width={index ? 230 : 170} />
        </h3>
        <p className="cron-card-meta">
          <Bone width={130} />
          <Bone width={150} />
        </p>
      </div>
      <Bone width={36} height={20} />
    </header>
    {/* A short prompt takes a line, or two on a phone. */}
    <div className="cron-card-preview">
      <span className="skeleton-stack">
        <Bone width={lineWidth(index)} />
        <Bone width="42%" className={index ? 'bot-phone-line' : undefined} />
      </span>
    </div>
    <footer className="cron-card-footer">
      {index ? (
        <p className="cron-runs-empty">
          <Bone width={90} />
        </p>
      ) : (
        <RunSkeleton />
      )}
      <div className="cron-card-actions">
        <Bone width={300} height="var(--control-height)" className="bone-box" />
      </div>
    </footer>
  </li>
);

// The filter bar is there from the first paint, so a phone lays the panel out for it at once.
const FilterBarSkeleton: FC = () => (
  <div className="filter-bar" aria-hidden="true">
    <span className="search-field search-field-inline">
      <Search size={17} />
      <input placeholder="Filter crons" disabled tabIndex={-1} />
    </span>
    <Bone width={130} height="var(--control-height)" className="bone-box" />
  </div>
);

const CronsSkeleton: FC<{ heights: ReturnType<typeof useRememberedHeights> }> = ({ heights }) => (
  <ul className="crons-list" {...skeleton('Loading crons')}>
    {range(heights?.length || SKELETON_CRONS).map((index) => (
      <CronCardSkeleton key={index} index={index} height={heightOf(heights, index)} />
    ))}
  </ul>
);

const useCronFilters = (crons: Cron[]) => {
  const { show, q = '' } = useSearch({ from: '/_workspace/bot/' });
  const navigate = useNavigate({ from: '/bot/' });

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

export const CronsView: FC = () => {
  const saved = useDashboardPart((dashboard) => dashboard.crons);
  const [editing, setEditing] = useState<Editing>();
  const crons = saved.data ?? [];
  const filters = useCronFilters(crons);
  const [list, setList] = useState<HTMLUListElement | null>(null);
  // Each card as tall as last time, a long prompt's wrapped preview and all.
  const heights = useRememberedHeights('bot:crons');

  useRememberHeights(
    'bot:crons',
    saved.data && filters.shown.length === crons.length ? list : null,
  );

  return (
    <section className="bot-panel" aria-labelledby="crons-title">
      <header className="bot-panel-heading">
        <h2 id="crons-title">Crons</h2>
        <Button className="button button-primary" onPress={() => setEditing({})}>
          <Plus size={17} />
          <span className="bot-new-label">New cron</span>
        </Button>
      </header>
      {saved.isPending && <FilterBarSkeleton />}
      {crons.length > 1 && (
        <FilterBar
          what="crons"
          filter={filters.filter}
          onFilter={filters.setFilter}
          chips={{
            options: countFilters(CRON_FILTERS, filters.typed),
            total: filters.typed.length,
            value: filters.show,
            onChange: filters.setShow,
          }}
        />
      )}
      {saved.isPending && <CronsSkeleton heights={heights} />}
      {saved.data && !crons.length && (
        <SuggestedCrons onCustomize={(template) => setEditing({ template })} />
      )}
      {crons.length > 0 && !filters.shown.length && <FilteredEmpty what="crons" />}
      <ul ref={setList} className="crons-list" {...{ [VIM.list]: 'controls' }}>
        {filters.shown.map((cron) => (
          <CronCard cron={cron} key={cron.id} onEdit={() => setEditing({ cron })} />
        ))}
      </ul>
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
