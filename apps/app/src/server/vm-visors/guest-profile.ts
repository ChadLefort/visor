import type { PortRange } from '@visor/shared/network';
import { SettingsSnapshotSchema } from '@visor/shared/settings/settings';
import * as z from 'zod/mini';

import { createInstructions } from '~/server/instructions/instructions';

import { answerOf } from './answers';
import type { Guest } from './guest';
import { GUEST_MODELS_PATH } from './guest-route';

type Request = Guest['request'];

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

export const givePorts = async (request: Request, managedPortRange: PortRange) => {
  const { settings, revision } = z.parse(
    SettingsSnapshotSchema,
    await answerOf(await request('/api/settings')),
  );

  if (Bun.deepEquals(settings.managedPortRange, managedPortRange)) return;

  await answerOf(
    await request(
      '/api/settings',
      sent('PUT', { revision, settings: { ...settings, managedPortRange } }),
    ),
  );
};

const InstructionsSchema = z.array(z.object({ name: z.string(), text: z.string() }));

export const giveInstructions = async (request: Request, profile: string) => {
  const name = 'AGENTS.md';
  const text = await createInstructions(profile).text(name);

  const held = z.parse(InstructionsSchema, await answerOf(await request('/api/instructions')));

  if (held.find((file) => file.name === name)?.text.trim() === text) return;

  await answerOf(await request('/api/instructions', sent('POST', { name, text })));
};
