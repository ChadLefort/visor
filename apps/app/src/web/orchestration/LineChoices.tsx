import type { SplitLine } from '@visor/shared/orchestration';
import type { ModelChoice, ThinkingLevel, Ticket } from '@visor/shared/types';
import { workflowChoices } from '@visor/shared/workflow-config';
import { Button } from '@visor/ui/controls';
import { Brain, ChevronDown, FolderGit2, Workflow } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { ListBox, ListBoxItem, Popover, Select, SelectValue } from 'react-aria-components';

import { useDashboardPart } from '@/web/data/dashboard';
import { ModelPicker } from '@/web/runs/model/ModelPicker';
import { useAvailableModelCatalog } from '@/web/runs/model/queries';
import { settingsForModel } from '@/web/runs/model/runtime-model';
import { useSettings } from '@/web/settings/useSettings';

type Choice = { id: string; name: string };

type ChoiceChipProps = {
  label: string;
  icon: ReactNode;
  choices: readonly Choice[];
  value: string;
  onChange: (id: string) => void;
};

const ChoiceChip: FC<ChoiceChipProps> = ({ label, icon, choices, value, onChange }) => (
  <Select
    aria-label={label}
    className="split-choice"
    selectedKey={value}
    onSelectionChange={(key) => {
      if (key !== null) onChange(String(key));
    }}
  >
    <Button className="filter-chip split-chip">
      {icon}
      <SelectValue />
      <ChevronDown size={14} aria-hidden="true" />
    </Button>
    <Popover className="popover">
      <ListBox items={choices}>
        {(choice) => (
          <ListBoxItem id={choice.id} textValue={choice.name}>
            {choice.name}
          </ListBoxItem>
        )}
      </ListBox>
    </Popover>
  </Select>
);

type LineChoiceProps = {
  line: SplitLine;
  /** The conversation that splits, whose project, workflow and model a line keeps unless it says. */
  orchestrator: Ticket;
  onChange: (change: Partial<Omit<SplitLine, 'id'>>) => void;
};

// A folder is a path, so this can't be one.
const HERE = 'here';

/** Where the line works: one of the owner's projects, this conversation's unless it says. */
export const ProjectChoice: FC<LineChoiceProps> = ({ line, orchestrator, onChange }) => {
  const projects = useDashboardPart((dashboard) => dashboard.projects).data ?? [];
  const home = orchestrator.repository;
  const listed = projects.some((project) => project.path === home);

  const choices = [
    ...(listed ? [] : [{ id: HERE, name: 'This folder' }]),
    ...projects.map((project) => ({ id: project.path, name: project.name })),
  ];

  return (
    <ChoiceChip
      label="Project"
      icon={<FolderGit2 size={14} aria-hidden="true" />}
      choices={choices}
      value={line.project ?? (listed && home ? home : HERE)}
      onChange={(id) => onChange({ project: id === HERE || id === home ? undefined : id })}
    />
  );
};

const AUTO = 'auto';
const CHAT = 'chat';

/** The workflow it follows, a plain chat, or whichever its project picks. */
export const WorkflowChoice: FC<Omit<LineChoiceProps, 'orchestrator'>> = ({ line, onChange }) => {
  const settings = useSettings().data?.settings;

  const choices = [
    { id: AUTO, name: "Project's workflow" },
    { id: CHAT, name: 'Chat' },
    ...(settings ? workflowChoices(settings) : []).map(({ id, name }) => ({
      id: `workflow:${id}`,
      name,
    })),
  ];

  const value = line.chat ? CHAT : line.workflow ? `workflow:${line.workflow}` : AUTO;

  return (
    <ChoiceChip
      label="Workflow"
      icon={<Workflow size={14} aria-hidden="true" />}
      choices={choices}
      value={value}
      onChange={(id) =>
        onChange({
          chat: id === CHAT ? true : undefined,
          workflow: id.startsWith('workflow:') ? id.slice('workflow:'.length) : undefined,
        })
      }
    />
  );
};

const modelChoice = (settings: ModelChoice) => ({
  provider: settings.provider,
  modelId: settings.modelId,
  ...(settings.thinkingLevel ? { thinkingLevel: settings.thinkingLevel } : {}),
});

/** The model and thinking level it starts on, this conversation's unless it says. */
export const ModelChoiceChips: FC<Omit<LineChoiceProps, 'orchestrator'>> = ({ line, onChange }) => {
  const catalog = useAvailableModelCatalog().data;
  const models = catalog?.models ?? [];
  const chosen = line.model;

  const model = [...models, ...(catalog?.hidden ?? [])].find(
    (option) => option.provider === chosen?.provider && option.id === chosen.modelId,
  );

  return (
    <>
      <ModelPicker
        label={`Model for ${line.title}`}
        context="defaults"
        purpose="For this run"
        models={models}
        hidden={catalog?.hidden}
        selected={model}
        placeholder="This conversation's model"
        preferences={catalog?.preferences}
        isDisabled={!catalog}
        onClear={() => onChange({ model: undefined })}
        onChange={(next) => {
          const settings = settingsForModel(next, chosen?.thinkingLevel ?? 'medium');

          if (settings) onChange({ model: modelChoice(settings) });
        }}
      />
      {chosen && model && model.thinkingLevels.length > 1 && (
        <ChoiceChip
          label="Thinking level"
          icon={<Brain size={14} aria-hidden="true" />}
          choices={model.thinkingLevels.map((level) => ({ id: level, name: level }))}
          value={chosen.thinkingLevel ?? model.thinkingLevels[0] ?? ''}
          onChange={(id) => {
            const thinkingLevel = model.thinkingLevels.find(
              (level): level is ThinkingLevel => level === id,
            );

            if (thinkingLevel) onChange({ model: { ...chosen, thinkingLevel } });
          }}
        />
      )}
    </>
  );
};
