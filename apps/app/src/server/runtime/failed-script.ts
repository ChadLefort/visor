import { defineExtension, hook, ToolTask } from '@earendil-works/pi-durable';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import * as z from 'zod/mini';

const DetailsSchema = z.object({
  calls: z.array(z.object({ name: z.string(), args: z.string(), status: z.string() })),
});

const SHOWN = 20;

// oxlint-disable-next-line visor/comments -- what Pi Durable's own message leaves out
/** Pi Durable names the tools a failed script called, which can't tell one press on a page from the next. */
export const failedScriptExtension = defineExtension({
  name: 'durable.failed-script',
  hooks: [
    hook(ToolTask, {
      afterTool: (call, result) => {
        if (call.name !== TOOL_NAMES.codemode || !result.isError) return undefined;

        const calls = DetailsSchema.safeParse(result.details).data?.calls ?? [];

        if (calls.length < 2) return undefined;

        const lines = calls.map(
          ({ name, args, status }, index) => `${index + 1}. ${name} ${args} ${status}`,
        );

        const earlier = lines.length - SHOWN;

        const text = [
          'What it had run by then, so go on from there rather than from the start:',
          ...(earlier > 0 ? [`... ${earlier} earlier calls`] : []),
          ...lines.slice(-SHOWN),
        ].join('\n');

        return { ...result, output: [...(result.output ?? []), { type: 'text', text }] };
      },
    }),
  ],
});
