import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import { arr, obj, opt, str } from '@earendil-works/pi-schema';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';

import { personalSection, requirePersonal } from '~/server/chats/capabilities';
import { howToReach } from '~/server/runtime/codemode-guidance';
import { textOutput } from '~/server/tools/text-output';

import { describeFailure, fenced } from './scripts';
import type { Scripts } from './scripts';

const runScriptTool = (scripts: Scripts) =>
  defineTool({
    ...toolRegistration('run_script'),
    description:
      "Run one of the owner's scripts from their scripts directory and read what it prints. Scripts collect data, like a morning briefing's home and calendar state, or do a job the owner set up.",
    parameters: obj({
      name: str({
        minLength: 1,
        maxLength: 200,
        description: 'The file name. A wrong one is answered with the names there are.',
      }),
      args: opt(arr(str({ maxLength: 1000 }), { maxItems: 20 })),
    }),
    execute: async (args, api, context) => {
      await requirePersonal(api, api.conversationId, 'Scripts', context);

      const result = await scripts.run(args.name, {
        args: args.args,
        signal: context.abortSignal,
      });

      const ok = result.exitCode === 0 && !result.timedOut;

      return textOutput(
        [
          ok ? `${args.name} finished.` : `${describeFailure(args.name, result)}.`,
          ...(result.stdout.trim() ? [`Output:\n${fenced(result.stdout)}`] : []),
          ...(result.stderr.trim() ? [`Errors:\n${fenced(result.stderr)}`] : []),
        ].join('\n\n'),
      );
    },
  });

export const createScriptsExtension = (scripts: Scripts) =>
  defineExtension({
    name: 'durable.scripts',
    sections: [
      personalSection('scripts', async (input) => {
        const names = await scripts.list();

        if (!names.length) {
          return `The owner's scripts folder, ${scripts.folder}, is empty. A script for a cron goes at its top level, and its extension picks what runs it.`;
        }

        return `The owner keeps scripts in ${scripts.folder}: ${names.join(', ')}. Run one with run_script, ${howToReach(input)}, when they ask for it or a cron's prompt calls for it.`;
      }),
    ],
    tools: [runScriptTool(scripts)],
  });
