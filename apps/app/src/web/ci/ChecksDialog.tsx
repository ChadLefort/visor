import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBlocker, useLocation, useRouter } from '@tanstack/react-router';
import { overallCiState, pullsCiState } from '@visor/shared/ci/checks';
import type { ExternalLink } from '@visor/shared/ci/external-links';
import type { CiIdentity, CiJob, CiRun, CiView } from '@visor/shared/ci/view';
import { ticketPulls } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';
import { errorText } from '@visor/ui/api';
import { GithubIcon } from '@visor/ui/BrandIcons';
import { Button, IconButton, Modal } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { ExternalLink as ExternalLinkIcon, RefreshCw, X } from 'lucide-react';
import type * as React from 'react';
import { type KeyboardEvent, useRef, useState } from 'react';
import {
  Dialog,
  Heading,
  ModalOverlay,
  ToggleButton,
  ToggleButtonGroup,
} from 'react-aria-components';
import { useStore } from 'zustand';

import { ActionsRunLink } from '@/web/github/ActionsRunLink';
import { ChecksSkeleton } from '@/web/github/ChecksSkeleton';
import { CiStatusIcon } from '@/web/github/CiStatusIcon';
import { JobHeading } from '@/web/github/JobHeading';
import { RerunActions } from '@/web/github/RerunActions';
import { StepLog } from '@/web/github/StepLog';

import { MobileJobHeading } from './MobileJobHeading';
import { checksPreferences } from './preferences';
import { pullLabel } from './pulls';
import { ciJobsOptions, ciLogOptions, type CiTicketContext, ciViewOptions } from './queries';
import '@/web/github/assets/checks.css';
import './assets/ci.css';

type Selection = { run: CiRun; job: CiJob; attempt: number };

const OpenLink: React.FC<{ link: ExternalLink; label: string }> = ({ link, label }) =>
  link.state === 'available' ? (
    <a className="button button-quiet" href={link.url} target="_blank" rel="noopener noreferrer">
      <GithubIcon size={16} />
      {label}
      <ExternalLinkIcon size={14} aria-hidden="true" />
    </a>
  ) : null;

const useJobNavigation = () => {
  const mobile = useIsMobile();
  const [drillIndex, setDrillIndex] = useState<number>();
  const historyIndex = useLocation({ select: (location) => location.state.__TSR_index });
  const drilled = drillIndex === historyIndex;
  const list = useRef<HTMLElement>(null);
  const router = useRouter();
  const back = () => router.history.back();

  useBlocker({
    shouldBlockFn: ({ action }) => {
      if (drilled && action === 'BACK') {
        requestAnimationFrame(() => {
          list.current?.querySelector<HTMLElement>('.checks-job[data-selected]')?.focus();
        });
      }

      return false;
    },
    enableBeforeUnload: false,
  });

  const open = () => {
    if (mobile && !drilled) {
      setDrillIndex(router.history.location.state.__TSR_index + 1);
      router.history.push(router.history.location.href);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      mobile &&
      drilled &&
      event.key === 'Escape' &&
      event.currentTarget.contains(event.target as Node)
    ) {
      event.preventDefault();
      event.stopPropagation();
      back();
    }
  };

  return { mobile, drilled, list, open, back, onKeyDown };
};

const runsState = (view: CiView | undefined) =>
  overallCiState((view?.runs ?? []).map((run) => run.state));

const PullPicker: React.FC<{
  pulls: ReturnType<typeof ticketPulls>;
  states: ReturnType<typeof runsState>[];
  selected: string;
  onSelect: (url: string) => void;
}> = ({ pulls, states, selected, onSelect }) => (
  <ToggleButtonGroup
    className="checks-pulls"
    aria-label="Pull request"
    selectionMode="single"
    disallowEmptySelection
    selectedKeys={[selected]}
    onSelectionChange={(keys) => {
      const [url] = [...keys];

      if (typeof url === 'string') onSelect(url);
    }}
  >
    {pulls.map((pull, index) => (
      <ToggleButton key={pull.url} id={pull.url} className="checks-pull">
        <CiStatusIcon state={states[index] ?? 'running'} size={14} />
        <span className="mono">{pullLabel(pull, pulls)}</span>
      </ToggleButton>
    ))}
  </ToggleButtonGroup>
);

type ChecksContentProps = {
  ticket: Ticket;
  pulls: ReturnType<typeof ticketPulls>;
  states: ReturnType<typeof runsState>[];
  shown: string | undefined;
  view: ReturnType<typeof useQuery<CiView>>;
  onPick: (url: string) => void;
  refresh: number;
  onRefresh: () => void;
};

const ChecksContent: React.FC<ChecksContentProps> = ({
  ticket,
  pulls,
  states,
  shown,
  view,
  onPick,
  refresh,
  onRefresh,
}) => (
  <Dialog className="checks-dialog">
    <header className="checks-heading">
      <div>
        <Heading slot="title">Checks</Heading>
        {view.data && (
          <span className="checks-identity">
            <span className="mono">PR #{view.data.identity.pr}</span>
            <code>{view.data.identity.head.slice(0, 7)}</code>
          </span>
        )}
      </div>
      <div className="checks-heading-actions">
        {view.data && <OpenLink link={view.data.pullRequestLink} label="Pull request" />}
        <IconButton label="Refresh checks" isDisabled={view.isFetching} onPress={onRefresh}>
          <RefreshCw size={18} className={view.isFetching ? 'spin' : undefined} />
        </IconButton>
        <IconButton label="Close checks" slot="close">
          <X size={18} />
        </IconButton>
      </div>
    </header>
    {pulls.length > 1 && shown && (
      <PullPicker pulls={pulls} states={states} selected={shown} onSelect={onPick} />
    )}
    {view.isError && <ErrorNotice>{errorText(view.error)}</ErrorNotice>}
    {view.isPending && <ChecksSkeleton label="Reading checks" />}
    {view.data && (
      <ChecksBody
        key={shown}
        ticket={{ ...ticket, pull: shown }}
        view={view.data}
        refresh={refresh}
        onRefresh={onRefresh}
      />
    )}
  </Dialog>
);

const useCheckViews = (ticket: Ticket, pulls: ReturnType<typeof ticketPulls>, refresh: number) => {
  const client = useQueryClient();
  const mobile = useIsMobile();

  return useQueries({
    queries: pulls.map((pull) => ({
      ...ciViewOptions({ ...ticket, pull: pull.url }, refresh),
      placeholderData: mobile
        ? () =>
            client.getQueryData(
              ciViewOptions({ ...ticket, pull: pull.url }, Math.max(0, refresh - 1)).queryKey,
            )
        : undefined,
    })),
  });
};

export const ChecksButton: React.FC<{ ticket: Ticket }> = ({ ticket }) => {
  const [open, setOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const pulls = ticketPulls(ticket);
  const [picked, setPicked] = useState<string>();

  // Opens on the one the work is on, unless the owner picked another that's still linked.
  const shown =
    pulls.find((pull) => pull.url === picked)?.url ?? ticket.pullRequest?.url ?? pulls.at(-1)?.url;

  const views = useCheckViews(ticket, pulls, refresh);

  const view =
    views[
      Math.max(
        0,
        pulls.findIndex((pull) => pull.url === shown),
      )
    ];

  const states = views.map((read) => (read.isPending ? 'running' : runsState(read.data)));

  if (!view) return null;

  return (
    <>
      <Button className="button header-link" onPress={() => setOpen(true)}>
        {/* The button stands for all of them: the worst of their checks. */}
        <CiStatusIcon
          state={views.some((read) => read.isPending) ? 'running' : pullsCiState(states)}
        />
        Checks
      </Button>
      <ModalOverlay
        className="checks-overlay dialog-overlay"
        isOpen={open}
        onOpenChange={setOpen}
        isDismissable
      >
        <Modal className="checks-modal dialog-modal">
          <ChecksContent
            ticket={ticket}
            pulls={pulls}
            states={states}
            shown={shown}
            view={view}
            onPick={setPicked}
            refresh={refresh}
            onRefresh={() => setRefresh((value) => value + 1)}
          />
        </Modal>
      </ModalOverlay>
    </>
  );
};

// Opens on the first failing job, since that is what the owner came to read. A chosen job is read
// from the latest jobs, so its status follows the polling.
const pickJob = (all: Selection[], chosen: Selection | undefined) =>
  all.find(({ run, job }) => run.id === chosen?.run.id && job.id === chosen.job.id) ??
  all.find(({ run, job }) => run.id === chosen?.run.id && job.name === chosen.job.name) ??
  all.find(({ job }) => job.state === 'failed') ??
  all[0];

type WorkflowJobsProps = {
  run: CiRun;
  jobs: CiJob[];
  pending?: boolean;
  error?: boolean;
  selected?: number;
  onSelect: (job: CiJob) => void;
};

const WorkflowJobs: React.FC<WorkflowJobsProps> = ({
  run,
  jobs,
  pending,
  error,
  selected,
  onSelect,
}) => (
  <section className="checks-run">
    <header>
      <CiStatusIcon state={run.state} />
      <span>{run.name || `Run ${run.id}`}</span>
    </header>
    {pending && <p className="checks-note">Reading jobs…</p>}
    {error && <p className="checks-note">Jobs unavailable.</p>}
    <ul>
      {jobs.map((job) => (
        <li key={job.id}>
          <Button
            className="checks-job"
            data-vim-item
            data-selected={selected === job.id || undefined}
            onPress={() => onSelect(job)}
          >
            <CiStatusIcon state={job.state} size={15} />
            {job.name}
          </Button>
        </li>
      ))}
    </ul>
  </section>
);

type ChecksBodyProps = {
  ticket: CiTicketContext;
  view: CiView;
  refresh: number;
  onRefresh: () => void;
};

const ChecksBody: React.FC<ChecksBodyProps> = ({ ticket, view, refresh, onRefresh }) => {
  const [chosen, setChosen] = useState<Selection>();
  const { mobile, drilled, list, open, back, onKeyDown } = useJobNavigation();

  const jobs = useQueries({
    queries: view.runs.map((run) => ciJobsOptions(ticket, view.identity, run, refresh)),
  });

  const all = view.runs.flatMap((run, index) => {
    const data = jobs[index]?.data;

    return (data?.jobs ?? []).map((job) => ({ run, job, attempt: data?.attempt ?? 1 }));
  });

  const selected = pickJob(all, chosen) ?? (mobile ? chosen : undefined);

  if (!view.runs.length)
    return <p className="checks-empty">No workflow runs were reported for this pull request.</p>;

  return (
    <div
      className="checks-body"
      data-drilled={(mobile && drilled) || undefined}
      onKeyDownCapture={onKeyDown}
    >
      <nav className="checks-runs" aria-label="Workflow runs" ref={list} data-vim-list>
        {view.runs.map((run, index) => (
          <WorkflowJobs
            key={run.id}
            run={run}
            jobs={jobs[index]?.data?.jobs ?? []}
            pending={jobs[index]?.isPending}
            error={jobs[index]?.isError}
            selected={selected?.job.id}
            onSelect={(job) => {
              setChosen({ run, job, attempt: jobs[index]?.data?.attempt ?? 1 });

              open();
            }}
          />
        ))}
      </nav>
      {selected && (!mobile || drilled) ? (
        <JobDetail
          key={`${selected.run.id}:${selected.job.id}`}
          ticket={ticket}
          identity={view.identity}
          selection={selected}
          onRerun={onRefresh}
          onBack={mobile ? back : undefined}
        />
      ) : (
        <p className="checks-empty">Choose a job to read its log.</p>
      )}
    </div>
  );
};

type TicketJobHeadingProps = {
  identity: CiIdentity;
  selection: Selection;
  refreshing: boolean;
  onRefresh: () => void;
  onRerun: () => void;
};

const TicketJobHeading: React.FC<TicketJobHeadingProps> = ({
  identity,
  selection: { run, job },
  refreshing,
  onRefresh,
  onRerun,
}) => (
  <JobHeading
    name={job.name}
    workflow={run.name}
    state={job.state}
    refreshing={refreshing}
    onRefresh={onRefresh}
  >
    <RerunActions
      repository={identity.repo}
      runId={run.id}
      runName={run.name || 'Workflow'}
      running={!run.finished}
      failed={run.state === 'failed' || job.state === 'failed'}
      job={{ id: job.id, name: job.name }}
      onRerun={onRerun}
    />
    <ActionsRunLink repository={identity.repo} runId={run.id} />
    <OpenLink link={job.link} label="GitHub" />
  </JobHeading>
);

type JobDetailProps = {
  ticket: CiTicketContext;
  identity: CiIdentity;
  selection: Selection;
  onRerun: () => void;
  onBack?: () => void;
};

const JobDetail: React.FC<JobDetailProps> = ({ ticket, identity, selection, onRerun, onBack }) => {
  const { run, job, attempt } = selection;
  const [refresh, setRefresh] = useState(0);
  const wrap = useStore(checksPreferences, (state) => state.wrap);

  const log = useQuery(
    ciLogOptions(ticket, identity, run.id, job.id, attempt, job.finished, refresh),
  );

  const reload = () => setRefresh((value) => value + 1);

  return (
    <section className="checks-job-detail" aria-label={`${job.name} log`}>
      {onBack ? (
        <MobileJobHeading
          identity={identity}
          run={run}
          job={job}
          refreshing={log.isFetching}
          onRefresh={reload}
          onRerun={onRerun}
          onBack={onBack}
        />
      ) : (
        <TicketJobHeading
          identity={identity}
          selection={selection}
          refreshing={log.isFetching}
          onRefresh={reload}
          onRerun={onRerun}
        />
      )}
      {log.isError && <ErrorNotice retry={reload}>{errorText(log.error)}</ErrorNotice>}
      <StepLog
        wrap={onBack ? wrap : true}
        scrollToFailure={Boolean(onBack)}
        steps={(job.steps ?? []).map((step) => ({
          name: step.name,
          state: step.state,
        }))}
        text={log.data?.state === 'available' ? log.data.text : undefined}
        truncated={log.data?.state === 'available' && log.data.truncated}
        pending={
          log.isError ? (
            <p className="checks-note">The log could not be loaded. Retry or open it in GitHub.</p>
          ) : log.data?.state === 'unavailable' ? (
            <p className="checks-note">{log.data.reason}</p>
          ) : undefined
        }
      />
    </section>
  );
};
