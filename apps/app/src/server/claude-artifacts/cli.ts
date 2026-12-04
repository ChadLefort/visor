import { chmod, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  getClaudeStatus,
  INSTALL_HINT,
  LOGIN_HINT,
} from '@earendil-works/pi-claude-code/src/claude-cli.ts';
import type { ClaudeStatus } from '@earendil-works/pi-claude-code/src/claude-cli.ts';
import { claudeCodeEnv } from '@earendil-works/pi-claude-code/src/provider.ts';
import { getLogger } from '@logtape/logtape';
import { ClaudeArtifactSchema } from '@visor/shared/chats/artifacts';
import type { ClaudeArtifact } from '@visor/shared/chats/artifacts';
import { JsonObjectSchema } from '@visor/shared/wire';

import { DEFAULT_CLAUDE_ARTIFACT_TITLE, extractClaudeArtifacts } from './extract';
import type { DetectedClaudeArtifact } from './extract';

const logger = getLogger(['visor', 'claude-artifacts']);

export const CLAUDE_ARTIFACT_KINDS = ['html', 'markdown', 'svg'] as const;

export type ClaudeArtifactKind = (typeof CLAUDE_ARTIFACT_KINDS)[number];

export type PublishClaudeArtifactInput = {
  title: string;
  kind: ClaudeArtifactKind;
  content?: string;
  instructions?: string;
  artifactId?: string;
  signal?: AbortSignal;
};

export type ClaudeCliRunInput = {
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
  stdin: string;
  signal?: AbortSignal;
  timeoutMs: number;
};

export type ClaudeCliRunResult = {
  code: number;
  stdout: string;
  stderr: string;
  timedOut?: boolean;
};

export type ClaudeCliRunner = (input: ClaudeCliRunInput) => Promise<ClaudeCliRunResult>;

export type ClaudeStatusReader = (
  env: Record<string, string | undefined>,
  signal?: AbortSignal,
) => Promise<ClaudeStatus>;

export type ClaudeArtifactRunnerOptions = {
  env?: () => Record<string, string | undefined>;
  status?: ClaudeStatusReader;
  run?: ClaudeCliRunner;
  timeoutMs?: number;
};

const DEFAULT_TIMEOUT_MS = 180_000;
const KILL_GRACE_MS = 2000;
const INLINE_CONTENT_BYTES = 128 * 1024;
const MAX_OUTPUT_BYTES = 4_000_000;
const MAX_STDERR_BYTES = 32_768;
const MAX_ERROR_TAIL = 400;
const MAX_TURNS = 8;

const STAGED_NAMES: Record<ClaudeArtifactKind, string> = {
  html: 'artifact.html',
  markdown: 'artifact.md',
  svg: 'artifact.svg',
};

const LOCAL_FILE_TOOLS = new Set(['Read', 'Write']);

const envEntry = (env: Record<string, string>, name: string, platform = process.platform) => {
  if (env[name] !== undefined) return env[name];

  if (platform !== 'win32') return undefined;

  const key = Object.keys(env).find((candidate) => candidate.toUpperCase() === name.toUpperCase());

  return key ? env[key] : undefined;
};

export const claudeArtifactEnvironment = (
  envInput: Record<string, string | undefined>,
  platform = process.platform,
): Record<string, string> => {
  const env: Record<string, string> = {};

  for (const [key, value] of Object.entries(envInput)) {
    if (value === undefined) continue;

    // oxlint-disable-next-line visor/comments
    // Claude Code prefers ANTHROPIC_API_KEY over the owner's claude.ai OAuth sign-in when set.
    const isApiKey =
      platform === 'win32'
        ? key.toUpperCase() === 'ANTHROPIC_API_KEY'
        : key === 'ANTHROPIC_API_KEY';

    if (!isApiKey) env[key] = value;
  }

  const configDir = envEntry(env, 'PI_CLAUDE_CODE_CONFIG_DIR', platform);

  if (configDir) env.CLAUDE_CONFIG_DIR = configDir;

  // oxlint-disable-next-line visor/comments
  // Headless `claude -p` omits the Artifact tool unless CLAUDE_CODE_ARTIFACT=1 is set.
  env.CLAUDE_CODE_ARTIFACT = '1';

  return env;
};

// oxlint-disable-next-line visor/comments
// Claude Code permission rules use `//path` for filesystem-root paths and `./path` relative to cwd.
const scopedFileRules = (
  tool: 'Read' | 'Write',
  filename: string,
  stagedPath: string,
  platform = process.platform,
) =>
  platform !== 'win32' && stagedPath.startsWith('/')
    ? [`${tool}(./${filename})`, `${tool}(/${stagedPath})`]
    : [`${tool}(./${filename})`];

export const buildClaudeArtifactArgs = ({
  filename,
  stagedPath,
  hasContent,
  hasInstructions,
  platform = process.platform,
}: {
  filename: string;
  stagedPath: string;
  hasContent: boolean;
  hasInstructions: boolean;
  platform?: NodeJS.Platform;
}): string[] => {
  const verbatim = hasContent && !hasInstructions;
  const tools = verbatim ? 'Artifact,Read' : 'Artifact,Read,Write';

  const allowed = [
    'Artifact',
    ...scopedFileRules('Read', filename, stagedPath, platform),
    ...(verbatim ? [] : scopedFileRules('Write', filename, stagedPath, platform)),
  ];

  return [
    '-p',
    ...(verbatim ? ['--model', 'haiku'] : []),
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--tools',
    tools,
    '--allowedTools',
    allowed.join(','),
    '--strict-mcp-config',
    '--mcp-config',
    '{"mcpServers":{}}',
    '--setting-sources',
    '',
    '--disable-slash-commands',
    '--max-turns',
    String(MAX_TURNS),
    '--permission-mode',
    'dontAsk',
    '--permission-prompts',
    'none',
    '--no-session-persistence',
    '--no-chrome',
  ];
};

const safeFence = (content: string) => {
  let longest = 2;

  for (const run of content.matchAll(/`+/g)) {
    if (run[0].length > longest) longest = run[0].length;
  }

  return '`'.repeat(longest + 1);
};

const buildPrompt = ({
  title,
  kind,
  filename,
  content,
  instructions,
  artifactId,
}: Omit<PublishClaudeArtifactInput, 'signal'> & { filename: string }) => {
  const goal = artifactId
    ? `Update the existing claude.ai artifact with id "${artifactId}" in place (preserving its URL).`
    : 'Create and publish a new claude.ai artifact.';

  const lines = [goal, `Title: ${title}`, `Format: ${kind}`];

  if (content !== undefined && !instructions) {
    lines.push(
      `The exact source file is staged at ./${filename} in the current working directory. Publish it verbatim with the Artifact tool without rewriting it unless the Artifact tool rejects it.`,
    );
  } else if (content !== undefined && instructions) {
    lines.push(
      `Starting source is staged at ./${filename} in the current working directory. Apply the instructions below and publish with the Artifact tool. If the Artifact tool needs a file on disk, write only to ./${filename}.`,
    );
  } else {
    lines.push(
      `Build a self-contained artifact following the instructions below and publish it with the Artifact tool. If the Artifact tool needs a file on disk, write only to ./${filename}.`,
    );
  }

  if (instructions) lines.push('', 'Instructions:', instructions);

  if (content !== undefined && Buffer.byteLength(content) <= INLINE_CONTENT_BYTES) {
    const fence = safeFence(content);

    lines.push('', `Inline copy of ./${filename}:`, `${fence}${kind}`, content, fence);
  }

  lines.push('', 'Reply with the published claude.ai artifact URL and title.');

  return lines.join('\n');
};

const stdinFrame = (prompt: string) =>
  `${JSON.stringify({
    type: 'user',
    message: { role: 'user', content: [{ type: 'text', text: prompt }] },
  })}\n`;

const contentBlocks = (content: unknown) =>
  Array.isArray(content)
    ? content.flatMap((entry) => {
        const block = JsonObjectSchema.safeParse(entry).data;

        return block ? [block] : [];
      })
    : [];

const blockText = (content: unknown): string => {
  if (typeof content === 'string') return content;

  return contentBlocks(content)
    .flatMap((block) =>
      block.type === 'text' && typeof block.text === 'string' ? [block.text] : [],
    )
    .join('\n');
};

type StreamState = {
  initHasArtifact?: boolean;
  calledArtifact: boolean;
  isError: boolean;
  resultError?: string;
  calls: Map<string, { name: string; input: unknown }>;
  detected: DetectedClaudeArtifact[];
  fallbackTexts: string[];
};

const recordAssistantBlocks = (content: unknown, state: StreamState) => {
  for (const block of contentBlocks(content)) {
    if (
      block.type === 'tool_use' &&
      typeof block.id === 'string' &&
      typeof block.name === 'string'
    ) {
      state.calls.set(block.id, { name: block.name, input: block.input });

      if (block.name === 'Artifact' || block.name.toLowerCase().includes('artifact')) {
        state.calledArtifact = true;
      }
    } else if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
      state.fallbackTexts.push(block.text);
    }
  }
};

const recordToolResults = (content: unknown, state: StreamState) => {
  for (const block of contentBlocks(content)) {
    if (block.type !== 'tool_result' || block.is_error === true) continue;

    const callId = typeof block.tool_use_id === 'string' ? block.tool_use_id : undefined;
    const call = callId ? state.calls.get(callId) : undefined;

    if (call && LOCAL_FILE_TOOLS.has(call.name)) continue;

    const text = blockText(block.content);

    if (text) state.detected.push(...extractClaudeArtifacts(text, call?.input));
  }
};

const recordResult = (event: Record<string, unknown>, state: StreamState) => {
  const subtype = typeof event.subtype === 'string' ? event.subtype : '';
  const failed = event.is_error === true || subtype.startsWith('error');

  if (failed) {
    state.isError = true;

    const errors = Array.isArray(event.errors)
      ? event.errors.filter(
          (item): item is string => typeof item === 'string' && Boolean(item.trim()),
        )
      : [];

    const text = typeof event.result === 'string' ? event.result.trim() : '';

    state.resultError = errors.join('; ') || text || state.resultError;

    return;
  }

  if (typeof event.result === 'string' && event.result.trim()) {
    state.fallbackTexts.push(event.result);
  }
};

const parseEventLine = (line: string, state: StreamState) => {
  const trimmed = line.trim();

  if (!trimmed) return;

  let raw: unknown;

  try {
    raw = JSON.parse(trimmed);
  } catch {
    return;
  }

  const event = JsonObjectSchema.safeParse(raw).data;

  if (!event) return;

  if (event.type === 'system' && event.subtype === 'init' && Array.isArray(event.tools)) {
    state.initHasArtifact = event.tools.includes('Artifact');

    return;
  }

  const message = JsonObjectSchema.safeParse(event.message).data;

  if (event.type === 'assistant') recordAssistantBlocks(message?.content, state);
  else if (event.type === 'user') recordToolResults(message?.content, state);
  else if (event.type === 'result') recordResult(event, state);
};

const chooseArtifact = (
  candidates: readonly DetectedClaudeArtifact[],
  fallbackTitle: string,
  targetId?: string,
): ClaudeArtifact | undefined => {
  const chosen =
    (targetId ? candidates.findLast((item) => item.id === targetId) : undefined) ??
    candidates.at(-1);

  if (!chosen) return undefined;

  return ClaudeArtifactSchema.safeParse({
    id: chosen.id,
    title: chosen.title ?? (fallbackTitle.trim() || DEFAULT_CLAUDE_ARTIFACT_TITLE),
    url: chosen.url,
  }).data;
};

export const parseClaudeArtifactStream = (
  stdout: string,
  fallbackTitle: string,
  targetId?: string,
) => {
  const state: StreamState = {
    calledArtifact: false,
    isError: false,
    calls: new Map(),
    detected: [],
    fallbackTexts: [],
  };

  for (const line of stdout.split('\n')) parseEventLine(line, state);

  const fallback =
    state.detected.length === 0 && state.calledArtifact && !state.isError
      ? state.fallbackTexts.flatMap((text) => extractClaudeArtifacts(text))
      : [];

  return {
    artifact: chooseArtifact(
      state.detected.length > 0 ? state.detected : fallback,
      fallbackTitle,
      targetId,
    ),
    initHasArtifact: state.initHasArtifact,
    isError: state.isError,
    resultError: state.resultError,
  };
};

const tail = (text: string) => {
  const trimmed = Bun.stripANSI(text).trim();

  if (!trimmed) return undefined;

  return trimmed.length > MAX_ERROR_TAIL ? `…${trimmed.slice(-MAX_ERROR_TAIL)}` : trimmed;
};

const readCapped = async (stream: ReadableStream<Uint8Array>, limit: number) => {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';

  try {
    for (;;) {
      const { done, value } = await reader.read();

      if (done) break;

      text += decoder.decode(value, { stream: true });

      if (text.length > limit) text = text.slice(-limit);
    }

    text += decoder.decode();

    return text.length > limit ? text.slice(-limit) : text;
  } finally {
    reader.releaseLock();
  }
};

const terminate = (child: ReturnType<typeof Bun.spawn>) => {
  try {
    child.kill('SIGTERM');
  } catch {
    return;
  }

  const hardKill = setTimeout(() => {
    try {
      child.kill('SIGKILL');
    } catch {
      // The subprocess already exited before SIGKILL ran.
    }
  }, KILL_GRACE_MS);

  hardKill.unref();
};

const runClaudeCli: ClaudeCliRunner = async ({
  command,
  args,
  cwd,
  env,
  stdin,
  signal,
  timeoutMs,
}) => {
  signal?.throwIfAborted();

  const child = Bun.spawn([command, ...args], {
    cwd,
    env,
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
  });

  let timedOut = false;

  const onAbort = () => terminate(child);

  signal?.addEventListener('abort', onAbort, { once: true });

  const timer = setTimeout(() => {
    timedOut = true;
    terminate(child);
  }, timeoutMs);

  timer.unref();

  try {
    const stdoutPromise = readCapped(child.stdout, MAX_OUTPUT_BYTES);
    const stderrPromise = readCapped(child.stderr, MAX_STDERR_BYTES);

    try {
      await child.stdin.write(stdin);
      await child.stdin.end();
    } catch {
      // Closing stdin can raise EPIPE if `claude` exits before consuming the prompt.
    }

    const [stdout, stderr, code] = await Promise.all([stdoutPromise, stderrPromise, child.exited]);

    return { code, stdout, stderr, ...(timedOut ? { timedOut: true } : {}) };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
};

export const publishClaudeArtifact = async (
  input: PublishClaudeArtifactInput,
  options: ClaudeArtifactRunnerOptions = {},
): Promise<ClaudeArtifact> => {
  const { signal } = input;

  signal?.throwIfAborted();

  const envInput = (options.env ?? claudeCodeEnv)();
  const status = await (options.status ?? getClaudeStatus)(envInput, signal);

  if (!status.available || !status.command) throw new Error(INSTALL_HINT);

  if (!status.loggedIn) throw new Error(status.detail ?? LOGIN_HINT);

  const rawDir = await mkdtemp(join(tmpdir(), 'visor-claude-artifact-'));

  await chmod(rawDir, 0o700);

  const cwd = await realpath(rawDir);
  const filename = STAGED_NAMES[input.kind];
  const stagedPath = join(cwd, filename);

  try {
    if (input.content !== undefined) {
      await writeFile(stagedPath, input.content, { encoding: 'utf8', mode: 0o600 });
    }

    const args = buildClaudeArtifactArgs({
      filename,
      stagedPath,
      hasContent: input.content !== undefined,
      hasInstructions: Boolean(input.instructions),
    });

    const prompt = buildPrompt({
      title: input.title,
      kind: input.kind,
      filename,
      content: input.content,
      instructions: input.instructions,
      artifactId: input.artifactId,
    });

    logger.debug('Publishing Claude artifact via CLI (kind={kind}, update={update})', {
      kind: input.kind,
      update: Boolean(input.artifactId),
    });

    const result = await (options.run ?? runClaudeCli)({
      command: status.command,
      args,
      cwd,
      env: claudeArtifactEnvironment(envInput),
      stdin: stdinFrame(prompt),
      signal,
      timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    });

    signal?.throwIfAborted();

    if (result.timedOut) {
      throw new Error('Claude Code timed out while publishing the artifact.');
    }

    const parsed = parseClaudeArtifactStream(result.stdout, input.title, input.artifactId);

    if (parsed.isError || result.code !== 0) {
      throw new Error(
        parsed.resultError ?? tail(result.stderr) ?? `Claude Code exited with code ${result.code}.`,
      );
    }

    if (!parsed.artifact) {
      if (parsed.initHasArtifact === false) {
        throw new Error(
          'Claude Code did not expose the Artifact tool. Update Claude Code or check that artifacts are enabled on your Claude account.',
        );
      }

      throw new Error('Claude Code finished without returning a claude.ai artifact link.');
    }

    logger.debug('Published Claude artifact {id}', { id: parsed.artifact.id });

    return parsed.artifact;
  } finally {
    await rm(rawDir, { recursive: true, force: true });
  }
};
