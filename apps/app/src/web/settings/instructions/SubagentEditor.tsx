import type { SubagentFile, SubagentLook } from '@visor/shared/agents/subagent-files';
import type { FC } from 'react';

import { AgentGlyph } from '~/web/runs/agents/agent-identity';

import { DefinitionEditor } from './DefinitionEditor';
import type { DefinitionEditorProps } from './DefinitionEditor';
import { SUBAGENT_KIND, subagentOff } from './kinds';

const summary = (file: SubagentFile, look: SubagentLook | undefined) =>
  [
    SUBAGENT_KIND.scopes[file.scope],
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

type SubagentEditorProps = Pick<
  DefinitionEditorProps<SubagentFile, SubagentLook>,
  'file' | 'project' | 'draft' | 'onDraft' | 'onMoved' | 'isNew' | 'onSaved'
>;

export const SubagentEditor: FC<SubagentEditorProps> = (props) => (
  <DefinitionEditor {...props} kind={SUBAGENT_KIND} heading={heading} off={subagentOff} />
);
