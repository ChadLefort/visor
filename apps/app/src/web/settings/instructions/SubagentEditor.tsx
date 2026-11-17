import type { SubagentFile, SubagentLook } from '@visor/shared/subagent-files';
import type { FC } from 'react';

import { AgentGlyph } from '@/web/runs/agents/agent-identity';

import { DefinitionEditor, type DefinitionEditorProps } from './DefinitionEditor';
import { SUBAGENT_KIND } from './kinds';

const summary = (file: SubagentFile, look: SubagentLook | undefined) =>
  [
    file.scope === 'project' ? 'Project subagent' : 'Subagent for all projects',
    look?.model && `on ${look.model}`,
    look?.thinking && `with ${look.thinking} thinking`,
  ]
    .filter(Boolean)
    .join(' ');

const heading = (look: SubagentLook | undefined, file: SubagentFile) => ({
  glyph: <AgentGlyph agent={{ icon: look?.icon }} />,
  color: look?.color,
  summary: summary(file, look),
});

const off = (look: SubagentLook | undefined) => Boolean(look && !look.enabled);

type SubagentEditorProps = Pick<
  DefinitionEditorProps<SubagentFile, SubagentLook>,
  'file' | 'project' | 'draft' | 'onDraft' | 'onMoved' | 'isNew' | 'onSaved'
>;

/** One subagent definition, with its model and thinking above. */
export const SubagentEditor: FC<SubagentEditorProps> = (props) => (
  <DefinitionEditor {...props} kind={SUBAGENT_KIND} heading={heading} off={off} />
);
