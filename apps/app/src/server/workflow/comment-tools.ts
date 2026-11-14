import { createHash } from 'node:crypto';
import { join } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import { StringEnum } from '@earendil-works/pi-ai';
import { type ConversationId, defineTool, type ToolExecutionApi } from '@earendil-works/pi-durable';
import { int, obj, opt, type Static, str } from '@earendil-works/pi-schema';
import { toolRegistration } from '@visor/shared/tool-catalog';

import type { CodeFinders } from '@/server/code/search/finders';
import { hiddenBy, type SandboxRule } from '@/server/sandbox/rules';

import { addAgentComment, addCommentReply, resolveComment } from './code-comments';
import { readOwnedItem, requireItem, type StoredItem } from './documents';

// As many lines as a diff comment can cover.
const MAX_LINES = 100;

// From the call, so running it again after a restart finds what it already left.
const callKey = (api: Pick<ToolExecutionApi, 'callId' | 'conversationId'>) =>
  `c-${createHash('sha256').update(`${api.conversationId}:${api.callId}`).digest('hex').slice(0, 16)}`;

const text = (maxLength: number) => str({ minLength: 1, maxLength });

const answer = (reply: string) => ({ output: [{ type: 'text' as const, text: reply }] });

const nowIso = (api: Pick<ToolExecutionApi, 'now'>) => new Date(api.now()).toISOString();

const PARAMETERS = obj({
  action: StringEnum(['create', 'reply', 'resolve'] as const),
  path: opt(str({ minLength: 1, maxLength: 4096 })),
  line: opt(int({ minimum: 1 })),
  endLine: opt(int({ minimum: 1 })),
  id: opt(text(64)),
  text: opt(text(2000)),
  reason: opt(text(500)),
});

type Args = Static<typeof PARAMETERS>;

type Action = Args['action'];

// What each action takes, so a field meant for another one is refused rather than ignored.
const FIELDS: Record<Action, ReadonlySet<string>> = {
  create: new Set(['path', 'line', 'endLine', 'text']),
  reply: new Set(['id', 'text']),
  resolve: new Set(['id', 'reason']),
};

const requireField = <T>(value: T | undefined, action: Action, field: string) => {
  if (value === undefined) throw new Error(`${action} needs \`${field}\`.`);

  return value;
};

type Lines = { path: string; line: number; endLine?: number };

const lastLine = ({ line, endLine = line }: Lines) => {
  if (endLine < line) throw new Error('`endLine` comes after `line`.');

  if (endLine - line >= MAX_LINES)
    throw new Error(`Comment on up to ${MAX_LINES} lines at a time.`);

  return endLine;
};

// What the Code view would show for it, so a card can't name anything the owner couldn't open: a
// file in this folder that Git doesn't ignore and a sandbox doesn't hide, with these lines in it.
const requireFileLines = async (
  finders: CodeFinders,
  rules: readonly SandboxRule[],
  folder: string,
  lines: Lines,
  sandboxed: boolean,
) => {
  if (sandboxed && hiddenBy(rules, join(folder, lines.path)))
    throw new Error('That file is not in this folder, or Git ignores it.');

  const file = await finders.read(folder, lines.path);

  if ('unavailable' in file) throw new Error(file.unavailable);

  const count = file.text.replace(/\n$/, '').split('\n').length;

  if (lastLine(lines) > count) throw new Error(`${lines.path} has ${count} lines.`);
};

const conversationFolderOf = (item: StoredItem | undefined) => {
  const folder = item?.workspace || item?.sourceRepo;

  if (!folder) throw new Error('This conversation has no folder to comment in.');

  return folder;
};

type ActionOptions = {
  args: Args;
  api: ToolExecutionApi;
  context: Context;
  owner: ConversationId;
  /** The owner's item as the tool call started. */
  item: StoredItem | undefined;
};

const resolveAction = async ({ args, api, context, owner }: ActionOptions) => {
  const id = requireField(args.id, args.action, 'id');

  const result = await api.commit(
    async (tx) => resolveComment(await requireItem(tx, owner), id, args.reason, nowIso(api)),
    context,
  );

  return result === 'already' ? `${id} was already resolved.` : `Resolved ${id}.`;
};

const replyAction = async ({ args, api, context, owner }: ActionOptions) => {
  const to = requireField(args.id, args.action, 'id');
  const reply = requireField(args.text, args.action, 'text');

  await api.commit(async (tx) => {
    addCommentReply(await requireItem(tx, owner), {
      id: callKey(api),
      to,
      text: reply,
      at: nowIso(api),
    });
  }, context);

  return `Replied on ${to}.`;
};

const createAction = async (
  finders: CodeFinders,
  rules: readonly SandboxRule[],
  { args, api, context, owner, item }: ActionOptions,
) => {
  const lines = {
    path: requireField(args.path, args.action, 'path'),
    line: requireField(args.line, args.action, 'line'),
    ...(args.endLine === undefined ? {} : { endLine: args.endLine }),
  };

  const comment = requireField(args.text, args.action, 'text');

  await requireFileLines(
    finders,
    rules,
    conversationFolderOf(item),
    lines,
    item?.sandboxed === true,
  );

  const id = callKey(api);

  await api.commit(async (tx) => {
    addAgentComment(await requireItem(tx, owner), {
      id,
      ...lines,
      endLine: lines.endLine ?? lines.line,
      text: comment,
      at: nowIso(api),
    });
  }, context);

  return `Left comment ${id} on ${lines.path}:${lines.line}.`;
};

/** How the agent takes part in code comments. None of it touches a file, so stages don't limit it. */
export const createCommentTool = (finders: CodeFinders, rules: readonly SandboxRule[]) =>
  defineTool({
    ...toolRegistration('comment'),
    description: [
      'Take part in code comments on files in this folder. None of it changes a file.',
      "`create` leaves a short comment on lines of a file: `path`, `line`, an optional `endLine` and `text`. It shows as a card on those lines, in the file and in its diff, for the owner to reply to, resolve or dismiss. Use it for what's worth pointing at in place, like a risk you noticed or a question about specific lines; keep the summary of your work for your reply. Paths are relative to the folder, and only files Git doesn't ignore count.",
      "`reply` answers in a comment's thread without resolving it, when the owner asked something about those lines: its `id` and your `text`.",
      "`resolve` marks one of the owner's comments, or one of your own, as dealt with: its `id` and a short `reason`, like what you changed, which the owner reads on the comment's card. Leave a comment you have only answered, or still need them to decide on.",
      'Ids come from the review message, or from `create`.',
    ].join(' '),
    parameters: PARAMETERS,
    replay: 'safe',
    execute: async (args, api, context) => {
      const extra = Object.keys(args).filter(
        (field) => field !== 'action' && !FIELDS[args.action].has(field),
      );

      if (extra.length)
        throw new Error(
          `${args.action} doesn't take ${extra.map((field) => `\`${field}\``).join(', ')}.`,
        );

      const options = {
        args,
        api,
        context,
        ...(await readOwnedItem(api, api.conversationId, context)),
      };

      if (args.action === 'resolve') return answer(await resolveAction(options));

      if (args.action === 'reply') return answer(await replyAction(options));

      return answer(await createAction(finders, rules, options));
    },
  });
