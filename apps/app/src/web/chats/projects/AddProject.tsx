import { useQuery } from '@tanstack/react-query';
import { MAX_PROJECTS_AT_ONCE } from '@visor/shared/projects';
import type { FoundRepository } from '@visor/shared/repositories';
import type { Project } from '@visor/shared/types';
import { call, errorText } from '@visor/ui/api';
import { Button, Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { Loading } from '@visor/ui/ui';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { Check, FolderGit2, FolderPlus, FolderSearch } from 'lucide-react';
import { type FC, useState } from 'react';
import { Checkbox, CheckboxGroup, DialogTrigger, Heading, Label } from 'react-aria-components';

import { FolderPathField } from '@/web/chats/links/FolderPathField';
import { conversations } from '@/web/data/conversations';
import { desktopBridge } from '@/web/shared/desktop-bridge';

import { useProjectActions } from '../hooks';
import '@/web/settings/assets/checkbox.css';
import '../assets/add-project.css';

type Step = { kind: 'start' } | { kind: 'type'; scan: boolean } | { kind: 'pick'; folder: string };

type AddProjectProps = { projects: Project[]; label?: string; className?: string };

type StepProps = { close: () => void; setStep: (step: Step) => void };

// What to add: one repository, or what's in a folder. The Mac app asks with its own folder dialog.
const StartStep: FC<StepProps> = ({ close, setStep }) => {
  const actions = useProjectActions();
  const dialog = desktopBridge()?.chooseFolder;

  const choose = (forScan: boolean) => {
    if (!dialog) {
      setStep({ kind: 'type', scan: forScan });

      return;
    }

    void dialog().then((path) => {
      if (!path) return;

      if (forScan) setStep({ kind: 'pick', folder: path });
      else actions.add([path], close);
    });
  };

  return (
    <>
      <p>A project is a Git repository anywhere on this computer.</p>
      <ul>
        <li>
          <Button
            className="add-project-option"
            isDisabled={actions.isPending}
            onPress={() => choose(false)}
          >
            <span>
              <FolderGit2 size={16} aria-hidden="true" /> Choose a repository
            </span>
            <span className="add-project-hint">Its folder, picked or typed.</span>
          </Button>
        </li>
        <li>
          <Button
            className="add-project-option"
            isDisabled={actions.isPending}
            onPress={() => choose(true)}
          >
            <span>
              <FolderSearch size={16} aria-hidden="true" /> Add repositories from a folder
            </span>
            <span className="add-project-hint">Offers every repository directly inside it.</span>
          </Button>
        </li>
      </ul>
      {actions.error && <p role="alert">{errorText(actions.error)}</p>}
    </>
  );
};

// Off the Mac app, the folder is typed, with folders under home suggested.
const TypeStep: FC<StepProps & { scan: boolean }> = ({ close, setStep, scan }) => {
  const actions = useProjectActions();

  return (
    <>
      <p>{scan ? 'The folder to look in, like ~/development.' : "The repository's folder."}</p>
      <FolderPathField
        label={scan ? 'Folder to look in' : 'Repository folder'}
        error={actions.error ? errorText(actions.error) : undefined}
        onChoose={(path) =>
          scan ? setStep({ kind: 'pick', folder: path }) : actions.add([path], close)
        }
      />
    </>
  );
};

type FoundListProps = { close: () => void; folder: string; found: FoundRepository[] };

// Every repository found starts checked, up to as many as one add takes.
const FoundList: FC<FoundListProps> = ({ close, folder, found }) => {
  const actions = useProjectActions();

  const [chosen, setChosen] = useState(() =>
    found.slice(0, MAX_PROJECTS_AT_ONCE).map((item) => item.path),
  );

  const tooMany = chosen.length > MAX_PROJECTS_AT_ONCE;

  return (
    <>
      <CheckboxGroup className="add-project-found" value={chosen} onChange={setChosen}>
        <Label>Repositories in {folder}</Label>
        {found.map((item) => (
          <Checkbox key={item.path} value={item.path} className="settings-checkbox">
            <span className="settings-check-indicator" aria-hidden="true">
              <Check size={14} />
            </span>
            <span className="add-project-name">
              <span>{item.name}</span>
              <span className="mono">{item.path}</span>
            </span>
          </Checkbox>
        ))}
      </CheckboxGroup>
      <Button
        className="button"
        isDisabled={!chosen.length || tooMany || actions.isPending}
        onPress={() => actions.add(chosen, close)}
      >
        {chosen.length === 1 ? 'Add 1 project' : `Add ${chosen.length} projects`}
      </Button>
      {found.length > MAX_PROJECTS_AT_ONCE && (
        <p role="status">
          {`Visor adds up to ${MAX_PROJECTS_AT_ONCE} projects at once, so the first ${MAX_PROJECTS_AT_ONCE} are checked. Add the rest from this folder again after.`}
        </p>
      )}
      {actions.error && <p role="alert">{errorText(actions.error)}</p>}
    </>
  );
};

// The repositories directly inside the folder that aren't projects yet.
type PickStepProps = { projects: Project[]; close: () => void; folder: string };

const PickStep: FC<PickStepProps> = ({ projects, close, folder }) => {
  const found = useQuery({
    queryKey: ['projects', 'repositories', folder],
    queryFn: ({ signal }) =>
      call(conversations.projects.repositories.$get({ query: { folder } }, { init: { signal } })),
    retry: false,
  });

  if (found.isPending) return <Loading label="Looking for repositories" rows={3} />;

  if (found.isError) return <p role="alert">{errorText(found.error)}</p>;

  const fresh = found.data.filter((item) => !projects.some(({ path }) => path === item.path));

  if (!found.data.length) return <p>No Git repositories directly inside {folder}.</p>;

  if (!fresh.length) return <p>Every Git repository in {folder} is already a project.</p>;

  return <FoundList close={close} folder={folder} found={fresh} />;
};

/** Adds any repository as a project, or several from one folder; nothing remembers the folder. */
export const AddProject: FC<AddProjectProps> = ({ projects, label, className }) => {
  const isMobile = useIsMobile();
  const [step, setStep] = useState<Step>({ kind: 'start' });

  return (
    <DialogTrigger onOpenChange={(open) => !open && setStep({ kind: 'start' })}>
      <TooltipTrigger>
        <Button className={className ?? 'sidebar-toggle ticket-refresh'} aria-label="Add a project">
          <FolderPlus size={18} />
          {label && <span>{label}</span>}
        </Button>
        <Tooltip placement="bottom">Add a project</Tooltip>
      </TooltipTrigger>
      <ResponsivePopover
        title="Add a project"
        className="popover add-project"
        placement="bottom start"
        dialogClassName="add-project-dialog"
      >
        {({ close }) => (
          <>
            {!isMobile && <Heading slot="title">Add a project</Heading>}
            {step.kind === 'start' && <StartStep close={close} setStep={setStep} />}
            {step.kind === 'type' && <TypeStep close={close} setStep={setStep} scan={step.scan} />}
            {step.kind === 'pick' && (
              <PickStep projects={projects} close={close} folder={step.folder} />
            )}
          </>
        )}
      </ResponsivePopover>
    </DialogTrigger>
  );
};
