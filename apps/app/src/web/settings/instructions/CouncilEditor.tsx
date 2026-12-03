import type { CouncilFile, CouncilLook } from '@visor/shared/agents/council-files';
import { Users } from 'lucide-react';
import type { FC } from 'react';

import { councilSummary } from './council-summary';
import { DefinitionEditor } from './DefinitionEditor';
import type { DefinitionEditorProps } from './DefinitionEditor';
import { COUNCIL_KIND } from './kinds';

export const CouncilGlyph: FC = () => (
  <span className="agent-glyph" aria-hidden="true">
    <Users size={16} />
  </span>
);

type CouncilEditorProps = Pick<
  DefinitionEditorProps<CouncilFile, CouncilLook>,
  'file' | 'project' | 'draft' | 'onDraft' | 'onMoved' | 'isNew' | 'onSaved'
>;

const heading = (look: CouncilLook | undefined, file: CouncilFile) => ({
  glyph: <CouncilGlyph />,
  summary: councilSummary(file.scope, look),
});

export const CouncilEditor: FC<CouncilEditorProps> = (props) => (
  <DefinitionEditor {...props} kind={COUNCIL_KIND} heading={heading} />
);
