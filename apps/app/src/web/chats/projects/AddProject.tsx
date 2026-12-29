import { useQuery } from '@tanstack/react-query';
import { START_RUNTIME_WORDS } from '@visor/shared/chats/workspace-runtimes';
import { MAX_PROJECTS_AT_ONCE } from '@visor/shared/projects/projects';
import type { Project } from '@visor/shared/projects/projects';
import type { FoundRepository } from '@visor/shared/projects/repositories';
import { runsInLabel } from '@visor/shared/vms/runs-in';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { call, errorText } from '@visor/ui/api';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { Loading } from '@visor/ui/feedback/ui';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { Check, FolderGit2, FolderPlus, FolderSearch } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import {
  Button,
  CheckboxButton,
  CheckboxField,
  CheckboxGroup,
  DialogTrigger,
  Heading,
  Label,
} from 'react-aria-components';

import { DirectoryPathField } from '~/web/chats/links/DirectoryPathField';
import { conversations } from '~/web/data/conversations';
import { useInstalledTools } from '~/web/data/installed-tools';
import { desktopBridge } from '~/web/shared/desktop-bridge';
import { PlaceChoices } from '~/web/vms/PlaceChoices';

import { useProjectActions } from '../hooks';
import '@visor/ui/controls/assets/checkbox.css';
import '../assets/add-project.css';

type Step = { kind: 'start' } | { kind: 'type'; scan: boolean } | { kind: 'pick'; folder: string };

type AddProjectProps = { projects: Project[]; label?: string; className?: string };

type StepProps = { close: () => void; setStep: (step: Step) => void; inVm: boolean | undefined };

type StartStepProps = StepProps & { onInVm: (inVm: boolean) => void };

const VM = 'vm';

const PLACES = [
  { vm: null, label: runsInLabel(null) },
  { vm: VM, label: START_RUNTIME_WORDS.vm.label, description: VM_WORDS.ask.vm },
];

const StartStep: FC<StartStepProps> = ({ close, setStep, inVm, onInVm }) => {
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
      else actions.add({ paths: [path], inVm }, close);
    });
  };

  return (
    <>
      <p>A project is a Git repository anywhere on this computer.</p>
      {inVm !== undefined && (
        <PlaceChoices
          choices={PLACES}
          vm={inVm ? VM : null}
          onChange={(vm) => onInVm(vm !== null)}
          isDisabled={actions.isPending}
        />
      )}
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
            <span className="add-project-hint">Its directory, picked or typed.</span>
          </Button>
        </li>
        <li>
          <Button
            className="add-project-option"
            isDisabled={actions.isPending}
            onPress={() => choose(true)}
          >
            <span>
              <FolderSearch size={16} aria-hidden="true" /> Add repositories from a directory
            </span>
            <span className="add-project-hint">Offers every repository directly inside it.</span>
          </Button>
        </li>
      </ul>
      {actions.error && <p role="alert">{errorText(actions.error)}</p>}
    </>
  );
};

const TypeStep: FC<StepProps & { scan: boolean }> = ({ close, setStep, inVm, scan }) => {
  const actions = useProjectActions();

  return (
    <>
      <p>
        {scan ? 'The directory to look in, like ~/development.' : "The repository's directory."}
      </p>
      <DirectoryPathField
        label={scan ? 'Directory to look in' : 'Repository directory'}
        error={actions.error ? errorText(actions.error) : undefined}
        onChoose={(path) =>
          scan
            ? setStep({ kind: 'pick', folder: path })
            : actions.add({ paths: [path], inVm }, close)
        }
      />
    </>
  );
};

type FoundListProps = {
  close: () => void;
  inVm: boolean | undefined;
  directory: string;
  found: FoundRepository[];
};

const FoundList: FC<FoundListProps> = ({ close, inVm, directory, found }) => {
  const actions = useProjectActions();

  const [chosen, setChosen] = useState(() =>
    found.slice(0, MAX_PROJECTS_AT_ONCE).map((item) => item.path),
  );

  const tooMany = chosen.length > MAX_PROJECTS_AT_ONCE;

  return (
    <>
      <CheckboxGroup className="add-project-found" value={chosen} onChange={setChosen}>
        <Label>Repositories in {directory}</Label>
        {found.map((item) => (
          <CheckboxField key={item.path} value={item.path}>
            <CheckboxButton className="checkbox">
              <span className="checkbox-indicator" aria-hidden="true">
                <Check size={14} />
              </span>
              <span className="add-project-name">
                <span>{item.name}</span>
                <span className="mono">{item.path}</span>
              </span>
            </CheckboxButton>
          </CheckboxField>
        ))}
      </CheckboxGroup>
      <Button
        className="button"
        isDisabled={!chosen.length || tooMany || actions.isPending}
        onPress={() => actions.add({ paths: chosen, inVm }, close)}
      >
        {chosen.length === 1 ? 'Add 1 project' : `Add ${chosen.length} projects`}
      </Button>
      {found.length > MAX_PROJECTS_AT_ONCE && (
        <p role="status">
          {`Visor adds up to ${MAX_PROJECTS_AT_ONCE} projects at once, so the first ${MAX_PROJECTS_AT_ONCE} are checked. Add the rest from this directory again after.`}
        </p>
      )}
      {actions.error && <p role="alert">{errorText(actions.error)}</p>}
    </>
  );
};

const repositoriesKey = (directory: string) => ['projects', 'repositories', directory] as const;

type PickStepProps = Pick<FoundListProps, 'close' | 'inVm' | 'directory'> & { projects: Project[] };

const PickStep: FC<PickStepProps> = ({ projects, close, inVm, directory }) => {
  const found = useQuery({
    queryKey: repositoriesKey(directory),
    queryFn: ({ signal }) =>
      call(
        conversations.projects.repositories.$get(
          { query: { folder: directory } },
          { init: { signal } },
        ),
      ),
    retry: false,
  });

  if (found.isPending) return <Loading label="Looking for repositories" rows={3} />;

  if (found.isError) return <p role="alert">{errorText(found.error)}</p>;

  const fresh = found.data.filter((item) => !projects.some(({ path }) => path === item.path));

  if (!found.data.length) return <p>No Git repositories directly inside {directory}.</p>;

  if (!fresh.length) return <p>Every Git repository in {directory} is already a project.</p>;

  return <FoundList close={close} inVm={inVm} directory={directory} found={fresh} />;
};

export const AddProject: FC<AddProjectProps> = ({ projects, label, className }) => {
  const isMobile = useIsMobile();
  const [step, setStep] = useState<Step>({ kind: 'start' });
  const [picked, setPicked] = useState<boolean>();
  const inVm = useInstalledTools()?.vm ? (picked ?? true) : undefined;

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
            {step.kind === 'start' && (
              <StartStep close={close} setStep={setStep} inVm={inVm} onInVm={setPicked} />
            )}
            {step.kind === 'type' && (
              <TypeStep close={close} setStep={setStep} inVm={inVm} scan={step.scan} />
            )}
            {step.kind === 'pick' && (
              <PickStep projects={projects} close={close} inVm={inVm} directory={step.folder} />
            )}
          </>
        )}
      </ResponsivePopover>
    </DialogTrigger>
  );
};
