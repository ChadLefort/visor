import type { PortRange } from '@visor/shared/network';
import { SettingsSnapshotSchema } from '@visor/shared/settings/settings';
import type { SettingsValues } from '@visor/shared/settings/settings';
import * as z from 'zod/mini';

import { createInstructions } from '~/server/instructions/instructions';
import { agentSettings } from '~/server/settings/scope';

import { answerOf } from './answers';
import type { Guest } from './guest';
import { GUEST_MODELS_PATH } from './guest-route';

type Request = Guest['request'];

const held = new WeakMap<Request, Map<string, string>>();

export const giveChanged = async (request: Request, path: string, body: unknown) => {
  const given = held.get(request) ?? new Map<string, string>();
  const text = JSON.stringify(body);

  if (given.get(path) === text) return;

  await answerOf(await request(path, sent('PUT', body)));
  held.set(request, given.set(path, text));
};

const sent = (method: 'POST' | 'PUT', body: unknown) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export type ClaudeModels = () => Promise<readonly unknown[]>;

export const giveModels = async (request: Request, claudeModels: ClaudeModels) => {
  const models = await claudeModels();

  if (models.length) await answerOf(await request(GUEST_MODELS_PATH, sent('PUT', { models })));
};

export const giveSettings = async (
  request: Request,
  owners: SettingsValues,
  managedPortRange?: PortRange,
) => {
  const { settings, revision } = z.parse(
    SettingsSnapshotSchema,
    await answerOf(await request('/api/settings')),
  );

  const next = {
    ...settings,
    ...agentSettings(owners),
    ...(managedPortRange ? { managedPortRange } : {}),
  };

  if (Bun.deepEquals(settings, next)) return;

  await answerOf(await request('/api/settings', sent('PUT', { revision, settings: next })));
};

const InstructionsSchema = z.array(z.object({ name: z.string(), text: z.string() }));

export const giveInstructions = async (request: Request, profile: string) => {
  const name = 'AGENTS.md';
  const text = await createInstructions(profile).text(name);

  const held = z.parse(InstructionsSchema, await answerOf(await request('/api/instructions')));

  if (held.find((file) => file.name === name)?.text.trim() === text) return;

  await answerOf(await request('/api/instructions', sent('POST', { name, text })));
};
