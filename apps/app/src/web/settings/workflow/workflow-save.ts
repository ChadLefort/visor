import { createContext } from 'react';

import type { EditorSave } from '~/web/shared/markdown-editor/editor-save';

export const WorkflowSaveContext = createContext<EditorSave | undefined>(undefined);
