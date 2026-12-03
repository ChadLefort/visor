import { realpath, stat } from 'node:fs/promises';
import { hostname } from 'node:os';
import { join } from 'node:path';

import { EditorLineSchema, EditorTargetSchema } from '@visor/shared/code/editor';
import type { EditorTarget } from '@visor/shared/code/editor';
import { WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

// The caller has already checked the known folder and, for files, FFF membership.
export const resolveEditorTarget = async (
  folder: string,
  path: string,
  line: string,
): Promise<EditorTarget> => {
  if (line && (!path || !/^\d+$/.test(line) || !z.validate(EditorLineSchema, Number(line)))) {
    throw new WorkflowControlError('invalid-request', 'Choose a positive file line.');
  }

  const project = await realpath(folder);
  const file = path ? await realpath(join(project, path)) : undefined;

  const target = {
    project,
    ...(file ? { file } : {}),
    ...(line ? { line: Number(line) } : {}),
    host: hostname(),
  };

  if (!z.validate(EditorTargetSchema, target) || !(await stat(project)).isDirectory()) {
    throw new WorkflowControlError('invalid-request', 'Choose a project and a file inside it.');
  }

  return target;
};
