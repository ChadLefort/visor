import { useQueryClient } from '@tanstack/react-query';
import type { SettingsSnapshot, SettingsValues } from '@visor/shared/settings/settings';
import { implicitModel } from '@visor/shared/setup/implicit-model';
import { READY_COPY } from '@visor/shared/setup/ready-copy';
import { IMAGE_LOGIN } from '@visor/shared/setup/setup';
import { skillsToInstall } from '@visor/shared/setup/skill-choice';
import { ONWARD_COPY, SETUP_STEPS, skillsOnward } from '@visor/shared/setup/steps';
import type { SetupStepId } from '@visor/shared/setup/steps';
import { StartupLoading } from '@visor/ui/feedback/ui';
import { MascotMark } from '@visor/ui/marks/MascotMark';
import { toast } from '@visor/ui/toasts/toast';
import { ArrowLeft, ArrowRight, Check, Rocket } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';

import { profileSaved } from '~/web/profile/api';
import { useModelLogins } from '~/web/settings/model-logins/api';
import { useSaveSettings, useSettings } from '~/web/settings/useSettings';
import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';

import { chosenSkills, useInstallSkills, useRefreshBackend, useSkillChecks } from './api';
import { AppearanceStep } from './AppearanceStep';
import { useJiraSetup } from './jira-setup';
import type { JiraSetup } from './jira-setup';
import { JiraStep } from './JiraStep';
import { ModelsStep } from './ModelsStep';
import { ProjectsStep } from './ProjectsStep';
import { ReadyStep } from './ReadyStep';
import { SkillsStep } from './SkillsStep';
import type { StepProps } from './step-props';
import { ToolsStep } from './ToolsStep';
import { YouStep } from './YouStep';
import './assets/setup.css';

const BODIES: Record<Exclude<SetupStepId, 'jira'>, FC<StepProps>> = {
  you: YouStep,
  appearance: AppearanceStep,
  models: ModelsStep,
  tools: ToolsStep,
  projects: ProjectsStep,
  skills: SkillsStep,
  done: ReadyStep,
};

const StepBody: FC<StepProps & { id: SetupStepId; jira: JiraSetup }> = ({ id, jira, ...props }) => {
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
    commit: (extra: Partial<SettingsValues>, onSaved?: () => void) =>
      save.mutate(
        { revision: snapshot.revision, settings: { ...value, ...extra } },
        {
          onSuccess: () => {
            setPatch({});
            onSaved?.();
          },
          onError: (error) => toast.error("Couldn't save this step", { error }),
        },
      ),
  };
};

type StepListProps = { current: number; reached: number; onGo: (index: number) => void };

const StepList: FC<StepListProps> = ({ current, reached, onGo }) => (
  <ol className="setup-steps" aria-label="Setup steps">
    {SETUP_STEPS.map((step, index) => {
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
    {SETUP_STEPS.map((step, index) => (
      <span key={step.id} data-done={index <= reached || undefined} />
    ))}
  </div>
);

const SetupShell: FC<{ children: ReactNode }> = ({ children }) => (
  <main className="setup-page">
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

const ModelsOnward: FC = () => {
  const { data } = useModelLogins();
  const connected = data?.providers.some(({ id, configured }) => configured && id !== IMAGE_LOGIN);

  return connected === false ? ONWARD_COPY.withoutModel : ONWARD_COPY.next;
};

const SkillsOnward: FC<{ declined: string[] | undefined }> = ({ declined }) =>
  skillsOnward(skillsToInstall(useSkillChecks().data?.skills ?? [], declined).length);

type OnwardLabelProps = { id: SetupStepId; declined: string[] | undefined };

const OnwardLabel: FC<OnwardLabelProps> = ({ id, declined }) => {
  if (id === 'done') return READY_COPY.start;

  if (id === 'models') return <ModelsOnward />;

  return id === 'skills' ? <SkillsOnward declined={declined} /> : ONWARD_COPY.next;
};

type StepActionsProps = {
  children: ReactNode;
  current: number;
  busy: boolean;
  onBack: () => void;
  onNext: () => void;
  skip?: string;
  onSkip: () => void;
  waiting?: boolean;
};

const StepActions: FC<StepActionsProps> = ({
  children,
  current,
  busy,
  onBack,
  onNext,
  skip,
  onSkip,
  waiting,
}) => {
  const last = current === SETUP_STEPS.length - 1;

  return (
    <footer className="setup-actions">
      <span className="setup-count">
        Step {current + 1} of {SETUP_STEPS.length}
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
        {children}
        {last ? (
          <Rocket size={16} aria-hidden="true" />
        ) : (
          <ArrowRight size={16} aria-hidden="true" />
        )}
      </Button>
    </footer>
  );
};

const useSetupFlow = (snapshot: SettingsSnapshot) => {
  const [current, setCurrent] = useState(0);
  const rerun = snapshot.settings.setupRerun === true;
  const [reached, setReached] = useState(() => (rerun ? SETUP_STEPS.length - 1 : 0));
  const heading = useStepFocus(current);
  const draft = useSetupDraft(snapshot);
  const refresh = useRefreshBackend();
  const logins = useModelLogins();
  const client = useQueryClient();
  const installSkills = useInstallSkills();
  const step = SETUP_STEPS[current] ?? SETUP_STEPS[0];

  const jira = useJiraSetup(snapshot.settings.jiraBoard.id, ({ board }) =>
    draft.onChange({ jiraBoard: board }),
  );

  const busy = draft.save.isPending || installSkills.isPending || jira.busy || refresh.isPending;

  const moveTo = (index: number) => {
    setCurrent(index);
    setReached(Math.max(reached, index));
  };

  const go = async (index: number) => {
    if (busy) return;

    // Leaving the name field saves it, so You waits for that save and stays if it fails.
    if (step.id === 'you' && !(await profileSaved(client))) return;

    draft.commit(step.id === 'models' ? implicitModel(draft.value, logins.data) : {}, () => {
      const after =
        step.id === 'skills' && index > current
          ? chosenSkills(client, draft.value.declinedSkills)
          : Promise.resolve([]);

      void after.then((install) => {
        if (install.length === 0) return moveTo(index);

        installSkills.mutate(install, {
          onSuccess: () => moveTo(index),
          onError: (error) => toast.error("Couldn't install the skills", { error }),
        });
      });
    });
  };

  const next = () => {
    if (step.id === 'jira' && jira.next()) return;

    if (current < SETUP_STEPS.length - 1) return void go(current + 1);

    // The backend reads the login shell and Pi's models again first, so the sign-ins, tokens and
    // model extensions added during setup work without restarting it. Then setup saves the model
    // the Ready step shows, even when the owner left Models before a sign-in finished.
    refresh.mutate(undefined, {
      onSettled: () =>
        draft.commit({
          ...implicitModel(draft.value, logins.data),
          setupComplete: true,
          setupRerun: false,
        }),
    });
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

  const nothingToConnect = step.id === 'jira' && jira.connection.data?.connected === false;

  return (
    <SetupShell>
      <section className="setup-card" aria-labelledby="setup-title">
        <nav className="setup-rail" aria-label="Setup">
          <MascotMark className="setup-mark" />
          <StepList current={current} reached={reached} onGo={(index) => void go(index)} />
          <StepProgress reached={reached} />
        </nav>
        <div className="setup-main">
          <div key={step.id} className="setup-body">
            <header className="setup-heading">
              {step.id === 'done' && <MascotMark className="setup-celebrate" />}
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
              onEdit={(id) => void go(SETUP_STEPS.findIndex((item) => item.id === id))}
            />
          </div>
          <StepActions
            current={current}
            busy={busy}
            onBack={back}
            onNext={next}
            skip={nothingToConnect ? undefined : step.skip}
            onSkip={() => void go(current + 1)}
            waiting={step.id === 'jira' && jira.waiting}
          >
            {nothingToConnect ? (
              step.skip
            ) : (
              <OnwardLabel id={step.id} declined={draft.value.declinedSkills} />
            )}
          </StepActions>
        </div>
      </section>
    </SetupShell>
  );
};

export const SetupPage: FC = () => {
  const settings = useSettings();

  if (settings.isPending) return <StartupLoading label="Connecting to Visor" />;

  if (!settings.data) {
    return (
      <SetupShell>
        <QueryErrorNotice query={settings} />
      </SetupShell>
    );
  }

  return <SetupFlow snapshot={settings.data} />;
};
