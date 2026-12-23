import { expect } from 'bun:test';

import type { JsonObject } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { SettingsSnapshotSchema } from '@visor/shared/settings/settings';
import { eventually } from '@visor/testing/eventually.fixture';
import * as z from 'zod/mini';

import { agentFor, asOwner, said, settle } from '~/server/orchestration/peer-runs.fixture';
import type { Transcript } from '~/server/orchestration/peer-runs.fixture';
import type { Application } from '~/server/runtime/application';
import { FIXTURE_OWNER } from '~/server/runtime/application.fixture';
import type { ApplicationOptions } from '~/server/runtime/options';
import type { VmVisor } from '~/server/vm-runs/vm-visor.fixture';

type VmOutside = NonNullable<ApplicationOptions['vmVisors']>;

const usual = agentFor();

export const callTool = (name: string, args: JsonObject) =>
  `Call ${JSON.stringify({ name, args })}`;

const CallSchema = z.object({ name: z.string(), args: z.record(z.string(), z.unknown()) });

export const toolAgent = (transcript: Transcript) => {
  const { messages } = transcript;
  const last = messages.findLast(({ role }) => role !== 'system');

  const asked = messages.findLast(
    ({ role, content }) => role === 'user' && said({ role, content }).startsWith('Call '),
  );

  if (!asked || (last !== asked && last?.toolName !== 'tool_search')) return usual(transcript);

  if (last === asked) {
    return fauxAssistantMessage(fauxToolCall('tool_search', { query: 'runs' }), {
      stopReason: 'toolUse',
    });
  }

  const { name, args } = z.parse(CallSchema, JSON.parse(said(asked).slice('Call '.length)));

  return fauxAssistantMessage(fauxToolCall(name, args as JsonObject), { stopReason: 'toolUse' });
};

export const allowVms = async (self: string, on: boolean) => {
  const { settings, revision } = z.parse(
    SettingsSnapshotSchema,
    await (await asOwner(self, '/settings')).json(),
  );

  const response = await asOwner(self, '/settings', {
    method: 'PUT',
    body: JSON.stringify({
      revision,
      settings: { ...settings, instanceName: 'Tower', vmsUseInstances: on || undefined },
    }),
  });

  expect(response.status).toBe(200);
};

export const sideBySide = (...vms: VmVisor[]): VmOutside => ({
  vms: async () =>
    (await Promise.all(vms.map(async ({ outside }) => (await outside.vms?.()) ?? []))).flat(),
  publish: async () => undefined,
  watch: (changed) => {
    const watches = vms.flatMap(({ outside }) => outside.watch?.(changed) ?? []);

    return {
      start: () => watches.forEach((watch) => watch.start()),
      close: () => watches.forEach((watch) => watch.close()),
    };
  },
  open: (folder, options) => {
    const found = vms.find((vm) => vm.folder === folder);

    if (!found?.outside.open) throw new Error(`No VM holds ${folder}.`);

    return found.outside.open(folder, options);
  },
});

export const chatIn = async (
  owner: Application,
  self: string,
  vm: VmVisor,
  content = 'Plan it',
) => {
  const { folder } = vm;

  const { key } = await owner.vmVisors.start(
    { content, mode: 'folder', folder, vm: folder },
    { owner: FIXTURE_OWNER },
  );

  const texts = async () =>
    (await settle(vm.app, key)).messages.map(({ text }) => text).join('\n---\n');

  await eventually(async () => (await texts().catch(() => '')).includes('\n---\n'));

  const post = async (path: string, body: object = {}) => {
    const response = await asOwner(self, `/tickets/${key}/${path}`, {
      method: 'POST',
      body: JSON.stringify(body),
    });

    return { status: response.status, body: await response.text() };
  };

  return {
    key,
    texts,
    post,
    say: (content: string, requestId: string, handOff?: object) =>
      post('messages', { content, requestId, ...(handOff ? { handOff } : {}) }),
    handOff: async () => (await vm.app.conversations.snapshot(key)).handOffs?.at(-1),
    shown: async () => (await asOwner(self, `/tickets/${key}`)).text(),
  };
};
