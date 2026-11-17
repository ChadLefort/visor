import { createContext } from 'react';

import type { EditorSave } from '@/web/shared/markdown-editor/editor-save';

/** The workflow's Save, which a stage's instructions save with, from focus mode too. */
export const WorkflowSaveContext = createContext<EditorSave | undefined>(undefined);
