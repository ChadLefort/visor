import { INTERACTIVE_ONLY, interactiveOnly } from '@visor/shared/agent-turn';
import {
  fallbackNote,
  markFor,
  missingReason,
  type ModelFallback,
  type ModelMark,
} from '@visor/shared/models/model-availability';
import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import { WorkflowControlError } from '@visor/shared/responses';
import type { AgentSettings } from '@visor/shared/types';

import { modelOption } from './agent';
import type { ApplicationModelState } from './application-models';
import type { ModelAvailabilityStore } from './model-availability';

type ModelRef = { provider: string; modelId: string };

/** Something that runs on its own, as its fallback names it. */
export type FallbackSource = Pick<ModelFallback, 'source' | 'label' | 'view'>;

/**
 * The model an unattended run starts on: its own while it can run, else the owner's default, with a
 * note for the transcript saying why. With no model of its own it checks the default can run.
 */
export type UnattendedAgent = (
  source: FallbackSource,
  model: AgentSettings | undefined,
  fast: boolean,
) => Promise<{ agent: AgentSettings; note?: string }>;

type Checked =
  { ok: true; settings: AgentSettings } | { ok: false; kind: ModelMark['kind']; reason: string };

const named = (state: ApplicationModelState, model: ModelRef) => ({
  provider: model.provider,
  modelId: model.modelId,
  name: state.models.getModel(model.provider, model.modelId)?.name ?? model.modelId,
});

// A model runs when its provider lists it here and no run since has been refused. A thinking level
// it doesn't have becomes the nearest one it does.
const check = async (
  state: ApplicationModelState,
  marks: readonly ModelMark[],
  model: AgentSettings,
): Promise<Checked> => {
  await state.whenLoaded();

  const listed = state.models.getProvider(model.provider)
    ? (await state.availableModels(model.provider)).find((item) => item.id === model.modelId)
    : undefined;

  if (!listed) return { ok: false, kind: 'missing', reason: missingReason(model.provider) };

  const mark = markFor(marks, model);

  if (mark?.kind === 'refused') return { ok: false, kind: 'refused', reason: mark.reason };

  const levels = modelOption(listed).thinkingLevels;

  const thinkingLevel = levels.includes(model.thinkingLevel)
    ? model.thinkingLevel
    : (chooseThinkingLevel(levels, model.thinkingLevel) ?? 'off');

  return { ok: true, settings: { ...model, thinkingLevel } };
};

/**
 * Stops a chat the owner is in from sending to a model that can't run, with why, rather than
 * failing partway through. Chats never fall back; the owner picks another model.
 */
export const requireRunnable = async (
  state: ApplicationModelState,
  availability: Pick<ModelAvailabilityStore, 'read'>,
  model: AgentSettings,
) => {
  const checked = await check(state, Object.values((await availability.read()).marks), model);

  if (!checked.ok)
    throw new WorkflowControlError(
      'unavailable',
      `${named(state, model).name} is unavailable: ${checked.reason}. Pick another model.`,
    );

  return checked.settings;
};

// A model that only answers an owner in a chat never starts a run of its own.
const checkUnattended = async (
  state: ApplicationModelState,
  marks: readonly ModelMark[],
  model: AgentSettings,
): Promise<Checked> =>
  interactiveOnly(model.provider)
    ? { ok: false, kind: 'missing', reason: INTERACTIVE_ONLY }
    : check(state, marks, model);

const checkDefault = async (
  state: ApplicationModelState,
  marks: readonly ModelMark[],
  model: ModelRef | undefined,
): Promise<Checked> => {
  // Only a default that's missing or unset counts; a credential store that can't be read now fails
  // the run as it is, without marking anything.
  const settings = await state.initialAgentSettings().catch((error: unknown) => {
    if (error instanceof WorkflowControlError) return undefined;

    throw error;
  });

  if (!settings)
    return { ok: false, kind: 'missing', reason: missingReason(model?.provider ?? 'Its provider') };

  return checkUnattended(state, marks, settings);
};

type Unavailable = Pick<ModelFallback, 'model' | 'kind' | 'reason'>;

const stopped = (unavailable: Unavailable | undefined, fallback: Unavailable) =>
  unavailable
    ? `Didn't run: ${unavailable.model.name} is unavailable (${unavailable.reason}), and so is your default model, ${fallback.model.name} (${fallback.reason}). Pick another model.`
    : `Didn't run: your default model, ${fallback.model.name}, is unavailable (${fallback.reason}). Pick another model.`;

type Resolution = {
  state: ApplicationModelState;
  availability: ModelAvailabilityStore;
  source: FallbackSource;
  marks: readonly ModelMark[];
  unavailable?: Unavailable;
  fast: boolean;
};

// The default model runs instead, or, when it can't either, the run stops and says why.
const runOnDefault = async ({
  state,
  availability,
  source,
  marks,
  unavailable,
  fast,
}: Resolution) => {
  const since = new Date().toISOString();
  const model = await state.defaultModel();
  const fallback = await checkDefault(state, marks, model);

  if (fallback.ok) {
    if (!unavailable) {
      await availability.ranOnOwn(source.source);

      return { agent: { ...fallback.settings, fast } };
    }

    const ranOn = named(state, fallback.settings);

    await availability.fellBack({ ...source, ...unavailable, since, ranOn });

    return { agent: { ...fallback.settings, fast }, note: fallbackNote(unavailable, ranOn) };
  }

  // With no default set there's nothing to run on; a model of its own that can't run still says so.
  if (!model) {
    if (unavailable) await availability.fellBack({ ...source, ...unavailable, since });

    throw new WorkflowControlError(
      'unavailable',
      unavailable
        ? `Didn't run: ${unavailable.model.name} is unavailable (${unavailable.reason}), and no default model is set. Pick another model, or a default in Settings, Models.`
        : "Didn't run: no default model is set. Pick one in Settings, Models.",
    );
  }

  const blocked = { model: named(state, model), kind: fallback.kind, reason: fallback.reason };

  await availability.fellBack({ ...source, ...(unavailable ?? blocked), since });

  throw new WorkflowControlError('unavailable', stopped(unavailable, blocked));
};

export const createUnattendedAgent =
  (state: ApplicationModelState, availability: ModelAvailabilityStore): UnattendedAgent =>
  async (source, model, fast) => {
    await state.initialize();

    const marks = Object.values((await availability.read()).marks);
    const chosen = model && (await checkUnattended(state, marks, model));

    if (chosen?.ok) {
      await availability.ranOnOwn(source.source);

      return { agent: { ...chosen.settings, fast } };
    }

    if (!chosen) return runOnDefault({ state, availability, source, marks, fast });

    // A missing model isn't marked: the catalog knows, and says otherwise the moment it's back.
    const unavailable = { model: named(state, model), kind: chosen.kind, reason: chosen.reason };

    return runOnDefault({ state, availability, source, marks, unavailable, fast });
  };
