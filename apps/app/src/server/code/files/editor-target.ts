import { realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { EditorLineSchema, EditorTargetSchema } from '@visor/shared/code/editor';
import type { EditorTarget } from '@visor/shared/code/editor';
import { WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

// oxlint-disable-next-line visor/comments
// The caller has already checked the known directory and, for files, FFF membership.
export const resolveEditorTarget = async (
  directory: string,
  path: string,
  line: string,
): Promise<EditorTarget> => {
  if (line && (!path || !/^\d+$/.test(line) || !z.validate(EditorLineSchema, Number(line)))) {
    throw new WorkflowControlError('invalid-request', 'Choose a positive file line.');
  }

  const project = await realpath(directory);
  const file = path ? await realpath(join(project, path)) : undefined;

  const target = { project, ...(file ? { file } : {}), ...(line ? { line: Number(line) } : {}) };

  if (!z.validate(EditorTargetSchema, target) || !(await stat(project)).isDirectory()) {
    throw new WorkflowControlError('invalid-request', 'Choose a project and a file inside it.');
  }

  return target;
};
