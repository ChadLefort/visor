import { defineDocFamily } from '@earendil-works/pi-durable';
import type { ShellCommand } from '@visor/shared/terminal/shell-command';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';

export const SHELL_ENTRY = 'durable.owner-shell';
export const SHELL_CONTEXT_ENTRY = 'durable.owner-shell-context';

export const ShellCommandDoc = defineDocFamily<ShellCommand & { task?: string }, ShellCommand>({
  kind: SHELL_ENTRY,
  family: true,
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: (command) => command,
});
