import { useQueryClient } from '@tanstack/react-query';
import type { SettingsSnapshot, SettingsValues } from '@visor/shared/settings';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { SentinelMark } from '@visor/ui/SentinelMark';
import { toast } from '@visor/ui/toast';
import { StartupLoading } from '@visor/ui/ui';
import { ArrowLeft, ArrowRight, Check, Rocket } from 'lucide-react';
import { type FC, type ReactNode, useEffect, useRef, useState } from 'react';

import { useDesktopRestart } from '@/web/commands/useDesktopMenu';
import { profileSaved } from '@/web/profile/api';
import { useModelLogins } from '@/web/settings/model-logins/api';
import { useSaveSettings, useSettings } from '@/web/settings/useSettings';

import { chosenSkills, useInstallSkills } from './api';
import { AppearanceStep } from './AppearanceStep';
import { GithubStep } from './GithubStep';
import { type JiraSetup, useJiraSetup } from './jira-setup';
import { JiraStep } from './JiraStep';
import { ModelsStep } from './ModelsStep';
import { ProjectsStep } from './ProjectsStep';
import { implicitModel } from './providers';
import { ReadyStep } from './ReadyStep';
import { SkillsStep } from './SkillsStep';
import { type StepId, type StepProps } from './steps';
import { ToolsStep } from './ToolsStep';
import { WorkStep } from './WorkStep';
import { YouStep } from './YouStep';
import './assets/setup.css';

type Step = {
  id: StepId;
  title: string;
  hint: string;
  heading: string;
  lead: string;
  /** The button that leaves an optional step without finishing it. */
  skip?: string;
};

const STEPS: Step[] = [
  {
    id: 'you',
    title: 'You',
    hint: 'Name and photo',
    heading: 'Welcome to Visor',
    lead: 'A few minutes of setup and Visor is ready to work on your tickets. First, how you show up in conversations.',
  },
  {
    id: 'appearance',
    title: 'Appearance',
    hint: 'Theme and window',
    heading: 'Make it yours',
    lead: 'Pick a theme. Everything you change applies right away, and it all lives in Settings later.',
  },
  {
    id: 'models',
    title: 'Models',
    hint: 'Sign in to a model',
    heading: 'Connect a model',
    lead: 'Visor needs a model to work. Sign in with a subscription you already have, then pick what new tasks start on.',
  },
  {
    id: 'tools',
    title: 'Tools',
    hint: 'Command-line tools',
    heading: 'Check your tools',
    lead: 'Visor works through your own command-line tools and their sign-ins. It keeps no GitHub or Jira credentials of its own.',
  },
  {
    id: 'projects',
    title: 'Projects',
    hint: 'Your repositories',
    heading: 'Where you work',
    lead: 'Add the repositories you work in as projects, from anywhere on this computer. Each task gets its own worktree in a folder beside its project, like site.worktrees beside site, so your checkouts stay as they are.',
  },
  {
    id: 'jira',
    title: 'Jira',
    hint: 'Optional',
    heading: 'Connect Jira',
    lead: "Visor follows one Jira board. Pick it, check how its columns map to Visor's stages, and choose the projects its tickets work in. Or skip this and set it up in Settings, Jira later.",
    skip: 'Skip Jira',
  },
  {
    id: 'github',
    title: 'GitHub',
    hint: 'Optional',
    heading: 'Connect GitHub',
    lead: 'Visor shows pull requests, checks and runs through your gh sign-in. Choose whose repositories show here.',
    skip: 'Skip GitHub',
  },
  {
    id: 'skills',
    title: 'Skills',
    hint: 'Agent skills',
    heading: 'Install skills',
    lead: "Visor's stages follow these skills. They go in your own skills folder, where you can edit them and other agents can use them too.",
  },
  {
    id: 'work',
    title: 'Tasks',
    hint: 'Mode and login',
    heading: 'How tasks run',
    lead: 'Choose how new tasks move through their stages. In either mode, Visor never merges a pull request or pushes the default branch, and in Jira it only moves a ticket.',
  },
  {
    id: 'done',
    title: 'Ready',
    hint: 'Review and start',
    heading: "You're all set",
    lead: 'Here is what Visor starts with. All of it lives in Settings if you want to change it later.',
  },
];

const BODIES: Record<Exclude<StepId, 'jira'>, FC<StepProps>> = {
  you: YouStep,
  appearance: AppearanceStep,
  models: ModelsStep,
  tools: ToolsStep,
  projects: ProjectsStep,
  github: GithubStep,
  skills: SkillsStep,
  work: WorkStep,
  done: ReadyStep,
};

const StepBody: FC<StepProps & { id: StepId; jira: JiraSetup }> = ({ id, jira, ...props }) => {
  if (id === 'jira') return <JiraStep {...props} jira={jira} />;

  const Body = BODIES[id];

  return <Body {...props} />;
};

const useSetupDraft = (snapshot: SettingsSnapshot) => {
  const [patch, setPatch] = useState<Partial<SettingsValues>>({});
  const save = useSaveSettings();
  const value = { ...snapshot.settings, ...patch };

  return {
    value,
    save,
    onChange: (next: Partial<SettingsValues>) => setPatch((previous) => ({ ...previous, ...next })),
    // A failed save stays on the step, and a toast says why.
    commit: (extra: Partial<SettingsValues>, onSaved: () => void) =>
      save.mutate(
        { revision: snapshot.revision, settings: { ...value, ...extra } },
        {
          onSuccess: () => {
            setPatch({});
            onSaved();
          },
          onError: (error) => toast.error("Couldn't save this step", { error }),
        },
      ),
  };
};

type StepListProps = { current: number; reached: number; onGo: (index: number) => void };

const StepList: FC<StepListProps> = ({ current, reached, onGo }) => (
  <ol className="setup-steps" aria-label="Setup steps">
    {STEPS.map((step, index) => {
      const done = index <= reached && index !== current;

      const content = (
        <>
          <span className="setup-step-marker" aria-hidden="true">
            {done ? <Check size={14} strokeWidth={3} /> : index + 1}
          </span>
          <span className="setup-step-text">
            <span className="setup-step-title">{step.title}</span>
            <span className="setup-step-hint">{step.hint}</span>
          </span>
        </>
      );

      return (
        <li
          key={step.id}
          aria-current={index === current ? 'step' : undefined}
          data-done={done || undefined}
          data-passed={index < reached || undefined}
        >
          {done ? (
            <Button className="setup-step" onPress={() => onGo(index)}>
              {content}
            </Button>
          ) : (
            <span className="setup-step">{content}</span>
          )}
        </li>
      );
    })}
  </ol>
);

const StepProgress: FC<{ reached: number }> = ({ reached }) => (
  <div className="setup-progress" aria-hidden="true">
    {STEPS.map((step, index) => (
      <span key={step.id} data-done={index <= reached || undefined} />
    ))}
  </div>
);

const SetupShell: FC<{ children: ReactNode }> = ({ children }) => (
  <main className="setup-page">
    {/* The top strip drags the Mac window. */}
    <div className="setup-drag" aria-hidden="true" />
    {children}
  </main>
);

const useStepFocus = (current: number) => {
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    if (moved.current) heading.current?.focus();

    moved.current = true;
  }, [current]);

  return heading;
};

type StepActionsProps = {
  current: number;
  busy: boolean;
  onBack: () => void;
  onNext: () => void;
  /** The label for leaving an optional step without finishing it. */
  skip?: string;
  onSkip: () => void;
  /** Continue waits for a choice. */
  waiting?: boolean;
};

const StepActions: FC<StepActionsProps> = ({
  current,
  busy,
  onBack,
  onNext,
  skip,
  onSkip,
  waiting,
}) => {
  const last = current === STEPS.length - 1;

  return (
    <footer className="setup-actions">
      <span className="setup-count">
        Step {current + 1} of {STEPS.length}
      </span>
      {current > 0 && (
        <Button className="button button-quiet" onPress={onBack}>
          <ArrowLeft size={16} aria-hidden="true" />
          Back
        </Button>
      )}
      {skip && (
        <Button className="button button-quiet" isDisabled={busy} onPress={onSkip}>
          {skip}
        </Button>
      )}
      <Button className="button button-primary" isDisabled={busy || waiting} onPress={onNext}>
        {last ? 'Start using Visor' : 'Continue'}
        {last ? (
          <Rocket size={16} aria-hidden="true" />
        ) : (
          <ArrowRight size={16} aria-hidden="true" />
        )}
      </Button>
    </footer>
  );
};

// Which step shows and how setup moves between them, saving each step as it goes.
const useSetupFlow = (snapshot: SettingsSnapshot) => {
  const [current, setCurrent] = useState(0);
  const rerun = snapshot.settings.setupRerun === true;
  const [reached, setReached] = useState(() => (rerun ? STEPS.length - 1 : 0));
  const heading = useStepFocus(current);
  const draft = useSetupDraft(snapshot);
  const restart = useDesktopRestart();
  const logins = useModelLogins();
  const client = useQueryClient();
  const installSkills = useInstallSkills();
  const step = STEPS[current] ?? STEPS[0];

  const jira = useJiraSetup(snapshot.settings.jiraBoard.id, ({ board }) =>
    draft.onChange({ jiraBoard: board }),
  );

  const busy = draft.save.isPending || installSkills.isPending || jira.busy;

  const moveTo = (index: number) => {
    setCurrent(index);
    setReached(Math.max(reached, index));
  };

  const go = async (index: number) => {
    if (busy) return;

    // Leaving the name field saves it, so You waits for that save and stays if it fails.
    if (step.id === 'you' && !(await profileSaved(client))) return;

    draft.commit(step.id === 'models' ? implicitModel(draft.value, logins.data) : {}, async () => {
      // Moving on from Skills installs what's checked, so skipping past it keeps the default.
      const install =
        step.id === 'skills' && index > current
          ? await chosenSkills(client, draft.value.declinedSkills)
          : [];

      if (install.length === 0) return moveTo(index);

      // A failed install stays on Skills, and a toast says why.
      installSkills.mutate(install, {
        onSuccess: () => moveTo(index),
        onError: (error) => toast.error("Couldn't install the skills", { error }),
      });
    });
  };

  const next = () => {
    if (step.id === 'jira' && jira.next()) return;

    if (current < STEPS.length - 1) return void go(current + 1);

    // The model the Ready step shows, even when the owner left Models before a sign-in finished.
    // The backend picks up new sign-ins and model extensions when it restarts, so finishing always
    // restarts it. Finishing is the owner's say-so, so the restart doesn't ask again.
    draft.commit(
      { ...implicitModel(draft.value, logins.data), setupComplete: true, setupRerun: false },
      () => restart?.({ confirm: false }),
    );
  };

  return {
    current,
    reached,
    step,
    heading,
    draft,
    jira,
    busy,
    go,
    next,
    back: () => {
      if (step.id !== 'jira' || !jira.back()) void go(current - 1);
    },
  };
};

const SetupFlow: FC<{ snapshot: SettingsSnapshot }> = ({ snapshot }) => {
  const { current, reached, step, heading, draft, jira, busy, go, next, back } =
    useSetupFlow(snapshot);

  return (
    <SetupShell>
      <section className="setup-card" aria-labelledby="setup-title">
        <nav className="setup-rail" aria-label="Setup">
          <SentinelMark className="setup-mark" />
          <StepList current={current} reached={reached} onGo={(index) => void go(index)} />
          <StepProgress reached={reached} />
        </nav>
        <div className="setup-main">
          <div key={step.id} className="setup-body">
            <header className="setup-heading">
              {step.id === 'done' && <SentinelMark className="setup-celebrate" />}
              <h1 id="setup-title" ref={heading} tabIndex={-1}>
                {step.heading}
              </h1>
              <p className="setup-lead">{step.lead}</p>
            </header>
            <StepBody
              id={step.id}
              jira={jira}
              value={draft.value}
              onChange={draft.onChange}
              disabled={busy}
              onEdit={(id) => void go(STEPS.findIndex((item) => item.id === id))}
            />
          </div>
          <StepActions
            current={current}
            busy={busy}
            onBack={back}
            onNext={next}
            skip={step.skip}
            onSkip={() => void go(current + 1)}
            waiting={step.id === 'jira' && jira.waiting}
          />
        </div>
      </section>
    </SetupShell>
  );
};

export const SetupPage: FC = () => {
  const settings = useSettings();

  if (settings.isPending) return <StartupLoading label="Connecting to Visor" />;

  if (!settings.data)
    return (
      <SetupShell>
        <ErrorNotice retry={() => void settings.refetch()}>{errorText(settings.error)}</ErrorNotice>
      </SetupShell>
    );

  return <SetupFlow snapshot={settings.data} />;
};
