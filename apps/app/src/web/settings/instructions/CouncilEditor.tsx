import type { CouncilFile, CouncilLook } from '@visor/shared/council-files';
import { Users } from 'lucide-react';
import type { FC } from 'react';

import { councilSummary } from './council-summary';
import { DefinitionEditor, type DefinitionEditorProps } from './DefinitionEditor';
import { COUNCIL_KIND } from './kinds';

/** A council's mark, as its `@` mention chip has it, in a subagent's place. */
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

/** One council file, with who it runs and on what above, as the text reads now. */
export const CouncilEditor: FC<CouncilEditorProps> = (props) => (
  <DefinitionEditor {...props} kind={COUNCIL_KIND} heading={heading} />
);
