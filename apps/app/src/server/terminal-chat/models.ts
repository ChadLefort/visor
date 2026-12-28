import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { TerminalChatHarness, TerminalChatModel } from '@visor/shared/terminal/terminal-chat';
import { LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { capture } from '~/lib/processes/capture';
import { which } from '~/server/processes/search-path';
import { codexDirectory, homeDirectory } from '~/server/runtime/home';

import { parseOpenCodeModelState } from './adapters/opencode';
import { looseRecord } from './normalize';

const CodexModelsCacheSchema = z.object({
  models: z.array(
    looseRecord({
      slug: LooseTextSchema,
      id: LooseTextSchema,
      display_name: LooseTextSchema,
      name: LooseTextSchema,
    }),
  ),
});

const DEFAULT_CACHE_TTL_MS = 5 * 60_000;
const FAILURE_CACHE_TTL_MS = 15_000;
const CLI_MODELS_TIMEOUT_MS = 10_000;

const CLAUDE_MODELS: readonly TerminalChatModel[] = [
  { id: 'opus', label: 'Claude Opus' },
  { id: 'sonnet', label: 'Claude Sonnet' },
  { id: 'haiku', label: 'Claude Haiku' },
  { id: 'opusplan', label: 'Opus Plan' },
];

const CODEX_FALLBACK_MODELS: readonly TerminalChatModel[] = [
  { id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra' },
  { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol' },
  { id: 'gpt-6.2-astra', label: 'GPT-6.2 Astra' },
  { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra' },
  { id: 'gpt-6-luna', label: 'GPT-6 Luna' },
];

const ANTIGRAVITY_FALLBACK_MODELS: readonly TerminalChatModel[] = [
  { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
  { id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)' },
  { id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' },
  { id: 'gemini-4-neon-low', label: 'Gemini 4 Neon (Low)' },
  { id: 'gemini-3.8-flash-high', label: 'Gemini 3.8 Flash (High)' },
  { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)' },
  { id: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)' },
];

// Claude has a 1M window from Opus and Sonnet 4.6 on and 200k before; an alias like `opus` is the latest.
const claudeWindow = (model: string) => {
  const version = /claude-(?:[a-z]+-)?(\d+)(?:-(\d{1,2})(?!\d))?/.exec(model);

  if (!version) return 1_000_000;

  const major = Number(version[1]);
  const minor = Number(version[2] ?? 0);

  return major > 4 || (major === 4 && minor >= 6) ? 1_000_000 : 200_000;
};

const contextWindowOf = (harness: TerminalChatHarness, model?: string): number | null => {
  const lower = (model ?? '').toLowerCase();

  if (lower.includes('[1m]') || lower.includes('gemini') || harness === 'antigravity') {
    return 1_000_000;
  }

  if (lower.includes('claude') || harness === 'claude') return claudeWindow(lower);

  if (
    lower.includes('gpt-5') ||
    lower.includes('gpt-6') ||
    lower.includes('codex') ||
    harness === 'codex'
  ) {
    return 272_000;
  }

  if (lower.includes('o3') || lower.includes('o4') || lower.includes('gpt-4')) return 200_000;

  return null;
};

const parseCliModelLines = (
  output: string,
  parseLine: (cleaned: string) => TerminalChatModel | undefined,
): TerminalChatModel[] => {
  const models: TerminalChatModel[] = [];
  const seen = new Set<string>();

  for (const rawLine of output.split('\n')) {
    const cleaned = Bun.stripANSI(rawLine.split('\r').at(-1) ?? '').trim();

    if (!cleaned) continue;

    const parsed = parseLine(cleaned);

    if (!parsed || seen.has(parsed.id)) continue;

    seen.add(parsed.id);
    models.push(parsed);
  }

  return models;
};

const parseAgyModelsOutput = (output: string): TerminalChatModel[] =>
  parseCliModelLines(output, (cleaned) => {
    if (cleaned.startsWith('Fetching ')) return undefined;

    const match = /^([a-z0-9][a-z0-9._:/-]{1,80})\s{2,}(.+)$/.exec(cleaned);
    const [, id, label] = match ?? [];

    return id && label ? { id, label: label.trim() } : undefined;
  });

const runCliModels = async (command: string): Promise<string> => {
  const bin = which(command);

  if (!bin) return '';

  const result = await capture([bin, 'models'], {
    stderr: 'ignore',
    timeout: CLI_MODELS_TIMEOUT_MS,
  });

  return result.ok ? result.stdout : '';
};

const parseOpenCodeModelsOutput = (output: string): TerminalChatModel[] =>
  parseCliModelLines(output, (cleaned) => {
    if (/\s/.test(cleaned)) return undefined;

    const slash = cleaned.indexOf('/');

    return slash > 0 && slash < cleaned.length - 1
      ? { id: cleaned, label: cleaned.slice(slash + 1) }
      : undefined;
  });

const readOpenCodeStateModels = async (env: NodeJS.ProcessEnv): Promise<TerminalChatModel[]> => {
  const raw = await readFile(
    join(homeDirectory(env), '.local', 'state', 'opencode', 'model.json'),
    'utf8',
  ).catch(() => '');

  return raw ? parseOpenCodeModelState(raw) : [];
};

const parseCodexModelsCache = (raw: string): TerminalChatModel[] => {
  try {
    const parsed = CodexModelsCacheSchema.safeParse(JSON.parse(raw));

    if (!parsed.success) return [];

    const models: TerminalChatModel[] = [];
    const seen = new Set<string>();

    for (const entry of parsed.data.models) {
      const id = entry.slug || entry.id;

      if (!id || seen.has(id)) continue;

      seen.add(id);
      models.push({ id, label: entry.display_name || entry.name || id });
    }

    return models;
  } catch {
    return [];
  }
};

const readCodexModels = async (
  env: NodeJS.ProcessEnv,
): Promise<{ models: TerminalChatModel[]; discovered: boolean }> => {
  const raw = await readFile(join(codexDirectory(env), 'models_cache.json'), 'utf8').catch(
    () => '',
  );

  const parsed = raw ? parseCodexModelsCache(raw) : [];

  return parsed.length > 0
    ? { models: parsed, discovered: true }
    : { models: [...CODEX_FALLBACK_MODELS], discovered: false };
};

const canonicalModelId = (
  models: readonly TerminalChatModel[],
  activeModel: string | undefined,
): string | undefined => {
  const trimmed = activeModel?.trim();

  if (!trimmed) return undefined;

  const matched = models.find((entry) => entry.id === trimmed || entry.label === trimmed);

  return matched ? matched.id : trimmed;
};

const formatActiveModelLabel = (model: string): string => {
  const claude = /^claude-(opus|sonnet|haiku)-(\d+)[.-](\d+)(?:-\d{8})?$/i.exec(model);

  if (claude) {
    const [, family, major, minor] = claude;

    if (family) {
      return `${family[0]?.toUpperCase()}${family.slice(1).toLowerCase()} ${major}.${minor}`;
    }
  }

  return model;
};

const resolveActiveModels = (
  base: readonly TerminalChatModel[],
  activeModel: string | undefined,
): { models: TerminalChatModel[]; model: string | undefined } => {
  const model = canonicalModelId(base, activeModel);

  const models =
    !model || base.some((entry) => entry.id === model)
      ? [...base]
      : [{ id: model, label: formatActiveModelLabel(model) }, ...base];

  return { models, model };
};

type PiModel = TerminalChatModel & { contextWindow?: number };

export type TerminalModelCatalogOptions = {
  runAgyModels?: () => Promise<string>;
  runOpenCodeModels?: () => Promise<string>;
  piModels?: () => Promise<PiModel[]>;
};

type FetchResult = {
  models: TerminalChatModel[];
  discovered: boolean;
  windows?: ReadonlyMap<string, number>;
};

type CacheEntry = Omit<FetchResult, 'discovered'> & { expiresAt: number };

const fallbackFor = (harness: TerminalChatHarness): TerminalChatModel[] => {
  switch (harness) {
    case 'claude':
      return [...CLAUDE_MODELS];
    case 'codex':
      return [...CODEX_FALLBACK_MODELS];
    case 'antigravity':
      return [...ANTIGRAVITY_FALLBACK_MODELS];
    case 'pi':
    case 'opencode':
      return [];
  }
};

const fetchHarnessModels = async (
  harness: TerminalChatHarness,
  env: NodeJS.ProcessEnv,
  sources: Required<Pick<TerminalModelCatalogOptions, 'runAgyModels' | 'runOpenCodeModels'>> &
    Pick<TerminalModelCatalogOptions, 'piModels'>,
): Promise<FetchResult> => {
  switch (harness) {
    case 'claude':
      return { models: [...CLAUDE_MODELS], discovered: true };
    case 'codex':
      return readCodexModels(env);
    case 'antigravity': {
      const parsed = parseAgyModelsOutput(await sources.runAgyModels().catch(() => ''));

      return parsed.length > 0
        ? { models: parsed, discovered: true }
        : { models: [...ANTIGRAVITY_FALLBACK_MODELS], discovered: false };
    }
    case 'pi': {
      const listed = (await sources.piModels?.().catch(() => [])) ?? [];

      return {
        models: listed.map(({ id, label }) => ({ id, label })),
        discovered: listed.length > 0,
        windows: new Map(
          listed.flatMap(({ id, contextWindow }) =>
            contextWindow ? [[id, contextWindow] as const] : [],
          ),
        ),
      };
    }
    case 'opencode': {
      const cliModels = parseOpenCodeModelsOutput(
        await sources.runOpenCodeModels().catch(() => ''),
      );

      if (cliModels.length > 0) return { models: cliModels, discovered: true };

      return { models: await readOpenCodeStateModels(env), discovered: false };
    }
  }
};

export const createTerminalModelCatalog = ({
  runAgyModels = () => runCliModels('agy'),
  runOpenCodeModels = () => runCliModels('opencode'),
  piModels,
}: TerminalModelCatalogOptions = {}) => {
  const cache = new Map<TerminalChatHarness, CacheEntry>();
  const inflight = new Map<TerminalChatHarness, Promise<FetchResult>>();
  const sources = { runAgyModels, runOpenCodeModels, piModels };

  const peek = (
    harness: TerminalChatHarness,
    env: NodeJS.ProcessEnv,
    activeModel: string | undefined,
    onLoaded?: () => void,
  ): { models: TerminalChatModel[]; model: string | undefined } => {
    const now = Date.now();
    const cached = cache.get(harness);

    if (cached && cached.expiresAt > now) return resolveActiveModels(cached.models, activeModel);

    if (!inflight.has(harness)) {
      const task = fetchHarnessModels(harness, env, sources)
        .then((result) => {
          const entryTtl = result.discovered ? DEFAULT_CACHE_TTL_MS : FAILURE_CACHE_TTL_MS;

          cache.set(harness, {
            models: result.models,
            windows: result.windows,
            expiresAt: Date.now() + entryTtl,
          });

          return result;
        })
        .finally(() => {
          inflight.delete(harness);
          onLoaded?.();
        });

      inflight.set(harness, task);
    }

    return resolveActiveModels(cached?.models ?? fallbackFor(harness), activeModel);
  };

  // oxlint-disable-next-line visor/comments -- only Pi's catalog lists context windows
  // Pi's catalog records each model's window; the other CLIs' windows are guessed from the name.
  const contextWindow = (harness: TerminalChatHarness, model: string | undefined) =>
    (model === undefined ? undefined : cache.get(harness)?.windows?.get(model)) ??
    contextWindowOf(harness, model);

  return { peek, contextWindow };
};

export type TerminalModelCatalog = ReturnType<typeof createTerminalModelCatalog>;
