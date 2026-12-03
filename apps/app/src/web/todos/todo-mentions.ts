import { useQueryClient } from '@tanstack/react-query';
import { codeSearchOptions } from '@visor/editor/queries';
import { definitionToken, workflowToken } from '@visor/shared/composer/mentions';
import { workflowChoices } from '@visor/shared/workflow/workflow-config';

import { agentDefinitionsOptions } from '~/web/conversation/mentions/agent-definitions';
import { rankFiles } from '~/web/conversation/mentions/mention-options';
import { useSettings } from '~/web/settings/useSettings';

const MAX_FILES = 8;

const matches = (query: string, ...texts: string[]) =>
  texts.some((text) => text.toLowerCase().includes(query.toLowerCase()));

export const useTodoMentions = (project: string | undefined) => {
  const client = useQueryClient();
  const settings = useSettings().data?.settings;
  const workflows = settings ? workflowChoices(settings) : [];

  const files = async (query: string) => {
    if (!project) return [];

    const found = await client.query(codeSearchOptions(project, 'files', query));

    return found.mode === 'files' ? rankFiles(query, found.files).slice(0, MAX_FILES) : [];
  };

  const load = async (query: string) => {
    const [definitions, paths] = await Promise.all([
      client.query(agentDefinitionsOptions(undefined, project)).catch(() => []),
      files(query).catch(() => []),
    ]);

    return [
      ...workflows
        .filter((workflow) => matches(query, workflow.name, workflow.id, 'workflow'))
        .map((workflow) => ({
          id: `workflow:${workflow.id}`,
          label: `${workflow.name} workflow`,
          markdown: workflowToken(workflow),
        })),
      ...definitions
        .filter((definition) => matches(query, definition.name, definition.description))
        .map((definition) => ({
          id: `agent:${definition.name}`,
          label: definition.name,
          markdown: definitionToken(definition),
        })),
      ...paths.map(({ path }) => ({
        id: `file:${path}`,
        label: path,
        markdown: `@${path}`,
      })),
    ];
  };

  return {
    key: ['todo-mentions', project ?? null, workflows.map((workflow) => workflow.id)],
    label: 'Mentions',
    load,
  };
};
