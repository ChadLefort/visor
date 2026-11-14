import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type {
  DeployAppKind,
  DeployDispatch,
  DeployOptions,
  DeployPlan,
  DeployResult,
  DeployRun,
  DeploySelection,
} from '@visor/shared/deploy';
import type { GithubRunDetail } from '@visor/shared/github';
import { errorText } from '@visor/ui/api';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Button, IconButton, Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import {
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CircleX,
  Database,
  LoaderCircle,
  MonitorSmartphone,
  Plus,
  Rocket,
  Server,
  Tag,
  X,
} from 'lucide-react';
import { type CSSProperties, type FC, useState } from 'react';
import {
  Autocomplete,
  CheckboxButton,
  CheckboxField,
  DialogTrigger,
  Disclosure,
  DisclosurePanel,
  Heading,
  Menu,
  MenuItem,
  SearchField,
  Text,
  ToggleButton,
  ToggleButtonGroup,
  useFilter,
} from 'react-aria-components';

import { ActionsRunLink } from '@/web/github/ActionsRunLink';
import { CiStatusIcon } from '@/web/github/CiStatusIcon';
import { runOptions } from '@/web/github/queries';
import { RunJobs } from '@/web/github/RunPage';

import { DeployLineBone, DeploySkeleton } from './DeploySkeleton';
import { clearDispatch, type Dispatching, startDispatch, useDispatchState } from './dispatch-store';
import { deployOptions, deployPlanOptions, deployRunsOptions } from './queries';
import './assets/deploy.css';

type Group = { id: number; tag: string; apps: string[] };

// What visor says each app is: a database, an API or a client.
const APP_KINDS = {
  database: { icon: Database, label: 'Database' },
  api: { icon: Server, label: 'API' },
  client: { icon: MonitorSmartphone, label: 'Client' },
} as const satisfies Record<DeployAppKind, unknown>;

/** What visor says about its targets beyond the names: which apps are what, which places are production. */
type Targets = Pick<DeployOptions, 'kinds' | 'production'>;

const AppIcon: FC<{ targets: Targets; app?: string }> = ({ targets, app }) => {
  const kind = app === undefined ? undefined : targets.kinds[app];

  if (!kind) return null;

  const { icon: Icon, label } = APP_KINDS[kind];

  return <Icon size={14} className="deploy-app-icon" data-kind={kind} aria-label={label} />;
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

const list = (items: string[]) =>
  items.length < 3
    ? items.join(' and ')
    : `${items.slice(0, -1).join(', ')} and ${items.at(-1) ?? ''}`;

const production = (targets: Targets, env: string) => targets.production.includes(env) || undefined;

// The newest tag until the owner picks another, so a fresh form only needs apps and places.
// A deploy already sent from this page comes back as it was, so the plan beside it still matches.
const useDeployForm = (options: DeployOptions, sent?: DeploySelection) => {
  const newest = options.tags[0] ?? '';
  const [envs, setEnvs] = useState<string[]>(() => sent?.envs ?? []);

  const [edited, setGroups] = useState<Group[] | undefined>(() =>
    sent?.groups.map((group, index) => ({ id: index + 1, tag: group.tag, apps: group.apps })),
  );

  const groups = edited ?? [{ id: 1, tag: newest, apps: [] }];

  // In one order, so the same choice always reads the same plan, columns and all.
  const chosenEnvs = new Set(envs);

  const selection: DeploySelection = {
    envs: options.envs.filter((env) => chosenEnvs.has(env)),
    groups: groups.map((group) => {
      const apps = new Set(group.apps);

      return { tag: group.tag.trim(), apps: options.apps.filter((app) => apps.has(app)) };
    }),
  };

  const complete =
    selection.envs.length > 0 && selection.groups.every((group) => group.tag && group.apps.length);

  const update = (id: number, change: Partial<Group>) =>
    setGroups(groups.map((group) => (group.id === id ? { ...group, ...change } : group)));

  return {
    envs,
    setEnvs,
    groups,
    selection,
    complete,
    update,
    add: () =>
      setGroups([
        ...groups,
        { id: Math.max(...groups.map((group) => group.id)) + 1, tag: newest, apps: [] },
      ]),
    remove: (id: number) => setGroups(groups.filter((group) => group.id !== id)),
    reset: () => {
      setEnvs([]);
      setGroups(undefined);
    },
  };
};

type DeployForm = ReturnType<typeof useDeployForm>;

const EnvironmentPicker: FC<{ options: DeployOptions; form: DeployForm; isDisabled: boolean }> = ({
  options,
  form,
  isDisabled,
}) => (
  <section className="deploy-step" aria-labelledby="deploy-envs">
    <h2 id="deploy-envs">Environments</h2>
    <ToggleButtonGroup
      className="filter-chips"
      aria-labelledby="deploy-envs"
      selectionMode="multiple"
      selectedKeys={form.envs}
      isDisabled={isDisabled}
      onSelectionChange={(keys) => form.setEnvs([...keys].map(String))}
    >
      {options.envs.map((env) => (
        <ToggleButton
          key={env}
          id={env}
          className="filter-chip deploy-env"
          data-production={production(options, env)}
        >
          {env}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  </section>
);

type TagPickerProps = {
  tags: string[];
  value: string;
  isDisabled: boolean;
  onChange: (tag: string) => void;
};

type TagMenuItemProps = { item: { id: string; typed: boolean }; value: string; newest?: string };

const TagMenuItem: FC<TagMenuItemProps> = ({ item, value, newest }) => (
  <MenuItem id={item.id} textValue={item.id}>
    <span className="deploy-tag-chosen" aria-hidden="true">
      {item.id === value && <Check size={14} />}
    </span>
    <Text slot="label" className="mono">
      {item.typed ? `Use ${item.id}` : item.id}
    </Text>
    {item.id === newest && <Text slot="description">Newest</Text>}
  </MenuItem>
);

// The newest tags to search, or any other typed in; visor checks it's a real tag name.
const TagPicker: FC<TagPickerProps> = ({ tags, value, isDisabled, onChange }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const { contains } = useFilter({ sensitivity: 'base' });
  const typed = query.trim();

  const items = [
    ...tags.map((tag) => ({ id: tag, typed: false })),
    ...(typed && !tags.includes(typed) ? [{ id: typed, typed: true }] : []),
  ];

  return (
    <DialogTrigger
      isOpen={open}
      onOpenChange={(next) => {
        setOpen(next);
        setQuery('');
      }}
    >
      <Button className="deploy-tag-trigger" isDisabled={isDisabled} aria-label={`Tag ${value}`}>
        <Tag size={14} aria-hidden="true" />
        <span className="mono">{value || 'Choose a tag'}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </Button>
      <ResponsivePopover
        title="Choose a tag"
        className="run-actions-popover"
        placement="bottom start"
        dialogClassName="picker-dialog"
      >
        <Autocomplete inputValue={query} onInputChange={setQuery} filter={contains}>
          <SearchField className="picker-search field-ring" aria-label="Search tags" autoFocus>
            <Input noPasswordManager placeholder="Search tags, or type one" />
          </SearchField>
          <Menu
            className="run-actions-menu deploy-tag-menu"
            aria-label="Tags"
            items={items}
            onAction={(key) => {
              onChange(String(key));
              setOpen(false);
            }}
            renderEmptyState={() => <p className="picker-note">No tag matches.</p>}
          >
            {(item) => <TagMenuItem item={item} value={value} newest={tags[0]} />}
          </Menu>
        </Autocomplete>
      </ResponsivePopover>
    </DialogTrigger>
  );
};

type ReleaseProps = {
  group: Group;
  options: DeployOptions;
  /** Apps another tag already deploys, which this one can't. */
  taken: Set<string>;
  form: DeployForm;
  isDisabled: boolean;
};

const Release: FC<ReleaseProps> = ({ group, options, taken, form, isDisabled }) => (
  <li className="deploy-release">
    <div className="deploy-release-heading">
      <TagPicker
        tags={options.tags}
        value={group.tag}
        isDisabled={isDisabled}
        onChange={(tag) => form.update(group.id, { tag })}
      />
      {form.groups.length > 1 && (
        <IconButton
          label={`Remove ${group.tag || 'this tag'}`}
          isDisabled={isDisabled}
          onPress={() => form.remove(group.id)}
        >
          <X size={15} />
        </IconButton>
      )}
    </div>
    <ToggleButtonGroup
      className="filter-chips"
      aria-label={`Apps from ${group.tag || 'this tag'}`}
      selectionMode="multiple"
      selectedKeys={group.apps}
      isDisabled={isDisabled}
      onSelectionChange={(keys) => form.update(group.id, { apps: [...keys].map(String) })}
    >
      {options.apps.map((app) => (
        <ToggleButton key={app} id={app} className="filter-chip" isDisabled={taken.has(app)}>
          <AppIcon targets={options} app={app} />
          {app}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  </li>
);

const Releases: FC<{ options: DeployOptions; form: DeployForm; isDisabled: boolean }> = ({
  options,
  form,
  isDisabled,
}) => (
  <section className="deploy-step" aria-labelledby="deploy-releases">
    <h2 id="deploy-releases">Releases</h2>
    <p className="panel-muted">
      Each app goes out from one tag. Add another tag to ship some apps from a different release.
    </p>
    <ul className="deploy-releases">
      {form.groups.map((group) => (
        <Release
          key={group.id}
          group={group}
          options={options}
          taken={
            new Set(
              form.groups.filter((other) => other.id !== group.id).flatMap((other) => other.apps),
            )
          }
          form={form}
          isDisabled={isDisabled}
        />
      ))}
    </ul>
    {form.groups.length < options.apps.length && (
      <Button className="text-button" isDisabled={isDisabled} onPress={form.add}>
        <Plus size={15} aria-hidden="true" />
        Add another tag
      </Button>
    )}
  </section>
);

const RESULT_ICONS = {
  dispatched: { icon: CircleCheck, label: 'Started' },
  failed: { icon: CircleX, label: 'Failed' },
  'dry-run': { icon: CircleCheck, label: 'Previewed' },
} as const;

const DispatchState: FC<{ result?: DeployResult; dispatching: boolean }> = ({
  result,
  dispatching,
}) => {
  if (!result)
    return dispatching ? (
      <LoaderCircle
        size={16}
        className="spin deploy-dispatch-state"
        aria-label="Waiting to start"
      />
    ) : null;

  const { icon: Icon, label } = RESULT_ICONS[result.status];

  return (
    <Icon
      size={16}
      className="deploy-dispatch-state"
      data-status={result.status}
      aria-label={label}
    />
  );
};

const runPath = (url: string | undefined, fallback: string) => {
  const found = /github\.com\/([\w.-]+)\/([\w.-]+)\/actions\/runs\/(\d+)/.exec(url ?? '');
  const [owner = '', repo = ''] = fallback.split('/');

  return { owner: found?.[1] ?? owner, repo: found?.[2] ?? repo };
};

// The run's own state once GitHub has it, from the query Recent deploys reads for the same run.
const RunStatus: FC<{ repository: string; runId: number; result: DeployResult }> = ({
  repository,
  runId,
  result,
}) => {
  const state = useQuery(runOptions(repository, runId)).data?.run.state;

  return state ? (
    <CiStatusIcon state={state} size={16} />
  ) : (
    <DispatchState result={result} dispatching={false} />
  );
};

const DispatchRow: FC<{
  dispatch: DeployDispatch;
  result?: DeployResult;
  dispatching: boolean;
  options: DeployOptions;
}> = ({ dispatch, result, dispatching, options }) => {
  const { owner, repo } = runPath(result?.url, options.repo);

  return (
    <li className="deploy-dispatch">
      {result?.runId === undefined ? (
        <DispatchState result={result} dispatching={dispatching} />
      ) : (
        <RunStatus repository={`${owner}/${repo}`} runId={result.runId} result={result} />
      )}
      <span className="deploy-dispatch-apps">
        <AppIcon targets={options} app={dispatch.apps[0]} />
        {dispatch.apps.join(', ')}
      </span>
      <span className="mono deploy-dispatch-workflow" title={dispatch.command}>
        {dispatch.workflow} @ {dispatch.tag}
      </span>
      {result?.runId !== undefined && (
        <ActionsRunLink repository={`${owner}/${repo}`} runId={result.runId} described />
      )}
      {result?.error && <span className="deploy-dispatch-error">{result.error}</span>}
    </li>
  );
};

// The plan by environment, in visor's order; original indexes keep streamed workflow results in place.
const byEnvironment = (dispatches: DeployDispatch[]) => {
  const groups = new Map<string, { dispatch: DeployDispatch; index: number }[]>();

  dispatches.forEach((dispatch, index) =>
    groups.set(dispatch.env, [...(groups.get(dispatch.env) ?? []), { dispatch, index }]),
  );

  return [...groups];
};

type DispatchListProps = {
  dispatches: DeployDispatch[];
  dispatching?: Dispatching;
  running: boolean;
  options: DeployOptions;
};

const DispatchList: FC<DispatchListProps> = ({ dispatches, dispatching, running, options }) => {
  const groups = byEnvironment(dispatches);

  return (
    <div className="deploy-env-groups" style={{ '--env-columns': groups.length } as CSSProperties}>
      {groups.map(([env, items]) => (
        <section key={env} className="deploy-env-group" aria-label={env}>
          <h3 className="deploy-env-heading">
            <span className="badge deploy-env-badge" data-production={production(options, env)}>
              {env}
            </span>
            <span className="subtle-count">{items.length}</span>
          </h3>
          <ol className="deploy-dispatches">
            {items.map(({ dispatch, index }) => (
              <DispatchRow
                key={index}
                dispatch={dispatch}
                result={dispatching?.results.find((result) => result.index === index)}
                dispatching={running}
                options={options}
              />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
};

type ConfirmProps = {
  repo: string;
  /** While the deploy starts, so the button can't be pressed again on the way out. */
  starting: boolean;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  selection: DeploySelection;
  count: number;
  production: boolean;
  migrations: boolean;
  onConfirm: () => void;
};

// Production waits for the owner to say so in as many words.
const ConfirmDeploy: FC<ConfirmProps> = ({
  repo,
  starting,
  isOpen,
  onOpenChange,
  selection,
  count,
  production,
  migrations,
  onConfirm,
}) => {
  const [sure, setSure] = useState(false);
  const tags = [...new Set(selection.groups.map((group) => group.tag))];

  return (
    <ConfirmDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={`Deploy ${list(tags)} to ${list(selection.envs)}?`}
      confirmLabel={`Start ${plural(count, 'workflow')}`}
      pendingLabel="Starting…"
      pending={starting}
      tone={production ? 'stop' : 'primary'}
      confirmDisabled={production && !sure}
      onConfirm={onConfirm}
    >
      <p>
        GitHub starts {plural(count, 'deploy workflow')} in <span className="mono">{repo}</span>,
        one after another. They keep running even if you close Visor.
      </p>
      {migrations && <p>Database migrations run up first.</p>}
      {production && (
        <CheckboxField isSelected={sure} onChange={setSure}>
          <CheckboxButton className="pull-merge-bypass deploy-confirm-check">
            <span className="pull-merge-check" aria-hidden="true">
              ✓
            </span>
            I’m deploying to production
          </CheckboxButton>
        </CheckboxField>
      )}
    </ConfirmDialog>
  );
};

// Before the deploy goes out these warn; once it has, they say what it did.
const PlanWarnings: FC<{ production: boolean; migrations: boolean; sent: boolean }> = ({
  production,
  migrations,
  sent,
}) => (
  <>
    {production && (
      <p className="deploy-warning" data-tone={sent ? undefined : 'danger'}>
        <CircleAlert size={16} aria-hidden="true" />
        {sent ? 'This went to production.' : 'This goes to production.'}
      </p>
    )}
    {migrations && (
      <p className="deploy-warning">
        <Database size={16} aria-hidden="true" />
        {sent ? 'Database migrations ran up first.' : 'Database migrations run up first.'}
      </p>
    )}
  </>
);

type PlanProps = {
  options: DeployOptions;
  form: DeployForm;
  sent?: DeployPlan;
  dispatching?: Dispatching;
  running: boolean;
  onDeploy: () => void;
  onAgain: () => void;
};

const Summary: FC<{ dispatching: Dispatching; onAgain: () => void }> = ({
  dispatching,
  onAgain,
}) => (
  <div className="deploy-summary" role="status">
    {dispatching.error && <ErrorNotice>{dispatching.error}</ErrorNotice>}
    {dispatching.done && (
      <p>
        {plural(dispatching.done.dispatched, 'workflow')} started
        {dispatching.done.failed ? `, ${dispatching.done.failed} failed` : ''}.
        {dispatching.done.stopped ? ' The rest didn’t start.' : ''}
      </p>
    )}
    <Button className="text-button" onPress={onAgain}>
      <Plus size={15} aria-hidden="true" />
      Plan another deploy
    </Button>
  </div>
);

type PlanHeadingProps = {
  count?: number;
  planning: boolean;
  /** Whether the plan on screen is current, so Deploy starts what it shows. */
  ready: boolean;
  running: boolean;
  /** Once a deploy has gone out, its summary takes the button's place. */
  finished: boolean;
  onDeploy: () => void;
};

const PlanHeading: FC<PlanHeadingProps> = ({
  count,
  planning,
  ready,
  running,
  finished,
  onDeploy,
}) => (
  <header className="page-card-heading deploy-plan-heading">
    <Rocket size={16} aria-hidden="true" />
    <Heading id="deploy-plan-title" level={2}>
      {count === undefined ? 'Plan' : plural(count, 'workflow')}
    </Heading>
    {planning && <LoaderCircle size={14} className="spin" aria-label="Planning" />}
    {!finished && (
      <Button
        className="button button-primary deploy-start"
        isDisabled={!ready || running}
        onPress={onDeploy}
      >
        <Rocket size={15} aria-hidden="true" />
        {running ? 'Starting workflows…' : 'Deploy'}
      </Button>
    )}
  </header>
);

const Plan: FC<PlanProps> = ({ options, form, sent, dispatching, running, onDeploy, onAgain }) => {
  const plan = useQuery(deployPlanOptions(form.selection, form.complete));
  // A deploy that went out shows the plan it was sent with, even once this one is gone or fails.
  const data = sent ?? (form.complete ? plan.data : undefined);
  const ready = Boolean(data?.dispatches.length) && !plan.isPlaceholderData && !plan.isFetching;
  const finished = Boolean(dispatching) && !running;

  return (
    <aside className="page-card deploy-plan" aria-labelledby="deploy-plan-title">
      <PlanHeading
        count={data?.dispatches.length}
        planning={plan.isFetching}
        ready={ready}
        running={running}
        finished={finished}
        onDeploy={onDeploy}
      />
      {!form.complete && (
        <p className="deploy-plan-empty">
          Choose where it goes, a tag and its apps, and the workflows visor would start show here,
          one column for each environment.
        </p>
      )}
      {!sent && form.complete && plan.error && <ErrorNotice>{errorText(plan.error)}</ErrorNotice>}
      {data && (
        <>
          <PlanWarnings
            production={data.production}
            migrations={data.migrations}
            sent={Boolean(sent)}
          />
          <DispatchList
            dispatches={data.dispatches}
            dispatching={dispatching}
            running={running}
            options={options}
          />
        </>
      )}
      {finished && dispatching && <Summary dispatching={dispatching} onAgain={onAgain} />}
    </aside>
  );
};

type RunStateProps = { repository: string; runId: number; detail: UseQueryResult<GithubRunDetail> };

// What an open row holds: the run's jobs, or until there are some, why not and the way to the run.
const RunState: FC<RunStateProps> = ({ repository, runId, detail }) => {
  if (detail.data?.jobs.length)
    return (
      <>
        {detail.error && <ErrorNotice>{errorText(detail.error)}</ErrorNotice>}
        <RunJobs repository={repository} jobs={detail.data.jobs} runId={runId} />
      </>
    );

  return (
    <div className="deploy-run-state">
      {detail.error ? (
        <ErrorNotice>{errorText(detail.error)}</ErrorNotice>
      ) : (
        <p className="deploy-plan-empty">
          {detail.data ? 'No jobs reported yet.' : 'Reading the run…'}
        </p>
      )}
      <ActionsRunLink repository={repository} runId={runId} described />
    </div>
  );
};

const RecentRun: FC<{ run: DeployRun; options: DeployOptions }> = ({ run, options }) => {
  const { owner, repo: name } = runPath(run.url, options.repo);
  const repository = `${owner}/${name}`;
  const detail = useQuery(runOptions(repository, run.runId));
  const state = detail.data?.run.state ?? 'none';

  return (
    <Disclosure className="deploy-run">
      <Heading level={3} className="deploy-run-heading">
        <Button slot="trigger" className="deploy-run-trigger">
          <CiStatusIcon state={state} size={16} />
          <span className="badge deploy-env-badge" data-production={production(options, run.env)}>
            {run.env}
          </span>
          <span className="deploy-dispatch-apps">
            <AppIcon targets={options} app={run.apps[0]} />
            {run.apps.join(', ')}
          </span>
          <span className="mono deploy-dispatch-workflow">
            {run.workflow} @ {run.tag}
          </span>
          <ChevronDown size={15} className="deploy-run-chevron" aria-hidden="true" />
        </Button>
      </Heading>
      <DisclosurePanel className="deploy-run-panel">
        <RunState repository={repository} runId={run.runId} detail={detail} />
      </DisclosurePanel>
    </Disclosure>
  );
};

// The deploys visor started, newest first; each opens on its jobs, steps and logs as they go.
const RecentDeploys: FC<{ options: DeployOptions }> = ({ options }) => {
  const runs = useQuery(deployRunsOptions);

  return (
    <section className="page-card deploy-recent" aria-labelledby="deploy-recent-title">
      <header className="page-card-heading">
        <h2 id="deploy-recent-title">Recent deploys</h2>
      </header>
      {runs.error && <ErrorNotice>{errorText(runs.error)}</ErrorNotice>}
      {runs.isPending && <DeployLineBone label="Reading recent deploys" />}
      {runs.data?.length === 0 && <p className="deploy-plan-empty">No deploys from visor yet.</p>}
      {runs.data && runs.data.length > 0 && (
        <div className="deploy-runs">
          {runs.data.slice(0, 15).map((run) => (
            <RecentRun key={run.runId} run={run} options={options} />
          ))}
        </div>
      )}
    </section>
  );
};

const DeployForm: FC<{ options: DeployOptions }> = ({ options }) => {
  const client = useQueryClient();
  const deploy = useDispatchState();
  const form = useDeployForm(options, deploy.selection);
  const [confirming, setConfirming] = useState(false);
  const plan = useQuery(deployPlanOptions(form.selection, form.complete)).data;
  // Once a deploy goes out, its choice stays as it was until the owner plans another.
  const locked = deploy.running || Boolean(deploy.selection);

  return (
    <>
      <div className="deploy-layout">
        <div className="page-card deploy-form">
          <EnvironmentPicker options={options} form={form} isDisabled={locked} />
          <Releases options={options} form={form} isDisabled={locked} />
        </div>
        <Plan
          options={options}
          form={form}
          sent={deploy.plan}
          dispatching={deploy.dispatching}
          running={deploy.running}
          onDeploy={() => setConfirming(true)}
          onAgain={() => {
            clearDispatch();
            form.reset();
          }}
        />
      </div>
      {/* Mounted fresh for each confirmation, so production is never ticked in advance. */}
      {confirming && plan && (
        <ConfirmDeploy
          repo={options.repo}
          isOpen
          onOpenChange={setConfirming}
          selection={form.selection}
          count={plan.dispatches.length}
          production={plan.production}
          migrations={plan.migrations}
          starting={deploy.running}
          onConfirm={() => {
            setConfirming(false);
            void startDispatch(form.selection, plan, () => {
              void client.invalidateQueries({ queryKey: deployRunsOptions.queryKey });
            });
          }}
        />
      )}
      <RecentDeploys options={options} />
    </>
  );
};

/** Deploys to the targets visor offers, planned and started by visor as the owner, then followed run by run. */
export const DeployView: FC = () => {
  const options = useQuery(deployOptions);

  if (options.error)
    return (
      <ErrorNotice
        retry={() => {
          void options.refetch();
        }}
      >
        {errorText(options.error)}
      </ErrorNotice>
    );

  if (!options.data) return <DeploySkeleton />;

  return <DeployForm options={options.data} />;
};
