import { capture } from '~/lib/processes/capture';

import { ghFailure, startFailure } from './failures';
import { boundJobLog } from './rest';

const GH_ENVIRONMENT = { GH_PROMPT_DISABLED: '1', GH_PAGER: '', PAGER: '' } as const;

export type GhCommand = (
  args: string[],
  options?: { signal?: AbortSignal; input?: string },
) => Promise<string>;

const GH_STDOUT_LIMIT = 16 * 1024 * 1024;

/**
 * gh at `executable` in Visor's own process, for the GitHub view. Its stderr is read only to tell
 * why it failed, since it can echo request details; a failure's cause says how gh ended instead.
 */
export const ghAt =
  (executable: string): GhCommand =>
  async (args, { signal, input } = {}) => {
    const result = await capture([executable, ...args], {
      env: { ...process.env, ...GH_ENVIRONMENT },
      input,
      signal,
      timeout: 30_000,
      maxBuffer: GH_STDOUT_LIMIT,
    }).catch((error: unknown) => {
      throw startFailure(error);
    });

    if (!result.ok) {
      throw ghFailure(result, {
        cause: {
          command: args.slice(0, 2),
          code: result.code,
          signal: result.signal,
          overLimit: result.overLimit,
        },
      });
    }

    return result.stdout;
  };

// The byte-order mark stays: it starts each step's section in the log view.
const stripLogControls = (value: string) =>
  Bun.stripANSI(value).replaceAll(/[\p{Cc}\p{Cf}]/gu, (character) =>
    character === '\n' || character === '\t' || character === '﻿' ? character : '',
  );

export const cleanJobLog = (log: string) => boundJobLog(stripLogControls(log));
