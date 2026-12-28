import { expect, test } from 'bun:test';

import {
  ExtensionRelayAuthorizationSchema,
  ExtensionRelaySchema,
  LINK_EXTENSION_AUTHORIZE,
  LINK_EXTENSION_CAPTURE,
  LINK_EXTENSION_CONVERSATIONS,
} from '@visor/shared/browser/browser-extension';
import type { ExtensionCapture } from '@visor/shared/browser/browser-extension';
import {
  LINK_EXTENSION_CONTROL_EXECUTE,
  LINK_EXTENSION_CONTROL_LIST,
} from '@visor/shared/browser/browser-extension-control';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import { eventually } from '@visor/testing/eventually.fixture';

import { createMemorySecretRows } from '~/server/database/secret-rows';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';

import { createBrowserExtension } from './service';
import type { BrowserExtensionService } from './service';

const LOCAL = 'https://local.example';
const REMOTE = 'https://remote.example';
const allowed = async () => true;

const capture = (origin: string): ExtensionCapture => ({
  id: crypto.randomUUID(),
  origin,
  key: generalTicket.key,
  pick: {
    kind: 'view',
    url: 'https://fixture.test/page',
    title: 'Fixture',
    image: 'iVBORw0KGgoAAAAAAAAA',
    size: { width: 800, height: 600 },
  },
});

const fixture = () => {
  const services = new Map<string, BrowserExtensionService>();
  const calls: { url: string; path: string; body: unknown }[] = [];

  const state = {
    linked: true,
    exists: true,
    afterRequest: (_path: string) => {},
    status: {} as Record<string, boolean>,
    afterStatus: () => {},
    statusReads: 0,
  };

  const peersOf = (origin: string) =>
    state.linked
      ? [
          { url: LOCAL, name: 'Local' },
          { url: REMOTE, name: 'Remote' },
        ].filter((member) => member.url !== origin)
      : [];

  const make = (origin: string) =>
    createBrowserExtension({
      origin,
      row: createMemorySecretRows()('browser-extension'),
      settings: async () => ({
        ...settingsFixture.settings,
        instanceName: origin === LOCAL ? 'Local' : 'Remote',
        instances: [{ name: 'Unlinked', url: 'https://unlinked.example' }],
      }),
      conversations: async () => ({ tickets: state.exists ? [generalTicket] : [] }),
      instanceStatus: async () => {
        state.statusReads++;
        state.afterStatus();

        return state.status;
      },
      link: {
        peers: () => peersOf(origin),
        peer: (url) => peersOf(origin).find((member) => member.url === url),
        current: ({ url }) => state.linked && [LOCAL, REMOTE].includes(url) && url !== origin,
        extensionRequest: async (url, path, body, signal) => {
          calls.push({ url, path, body });

          const target = services.get(url);
          const headers = { url: origin, name: 'Fixture', key: 'fixture' };

          if (!state.linked || !target || url === origin) {
            throw new Error('Unlinked fixture target');
          }

          let result: unknown;

          if (path === LINK_EXTENSION_CONTROL_LIST) {
            result = await target.control.linkedList(headers, body);
          } else if (path === LINK_EXTENSION_CONTROL_EXECUTE) {
            result = await target.control.linkedExecute(headers, body, signal);
          } else if (path === LINK_EXTENSION_CONVERSATIONS) {
            result = await target.linkedConversations(headers);
          } else if (path === LINK_EXTENSION_AUTHORIZE) {
            result = await target.linkedAuthorize(
              headers,
              ExtensionRelayAuthorizationSchema.parse(body).authorization,
            );
          } else {
            const input = ExtensionRelaySchema.parse(body);

            result = await target.linkedCapture(
              headers,
              input.authorization,
              input.capture,
              signal,
            );
          }

          state.afterRequest(path);

          return result as never;
        },
      },
    });

  const local = make(LOCAL);
  const remote = make(REMOTE);

  services.set(LOCAL, local);
  services.set(REMOTE, remote);

  return {
    local,
    remote,
    calls,
    state,
    close: () => {
      local.close();
      remote.close();
    },
  };
};

const waitForCapture = (service: BrowserExtensionService, receiverId: string) =>
  eventually(
    async () => {
      const inbox = await service.inbox.poll('session', receiverId);

      return inbox.captures.length ? inbox : undefined;
    },
    { message: 'Expected a pending capture.' },
  );

test('discovery uses only local settings identity and linked members, not arbitrary saved URLs', async () => {
  const f = fixture();

  expect(await f.local.instances(allowed)).toEqual({
    instances: [
      { name: 'Local', url: LOCAL, availability: 'available' },
      { name: 'Remote', url: REMOTE, availability: 'unknown' },
    ],
  });
  expect(await f.local.conversations(REMOTE, allowed)).toEqual({
    conversations: [{ key: generalTicket.key, title: generalTicket.summary }],
  });
  await expect(f.local.conversations('https://unlinked.example', allowed)).rejects.toThrow();
  expect(f.calls).toHaveLength(1);
  f.close();
});

test.each([true, false])(
  'discovery uses the app instance status without exposing unrelated saved instances: %s',
  async (online) => {
    const f = fixture();

    f.state.status = { [REMOTE]: online, 'https://unlinked.example': true };

    const result = await f.local.instances(allowed);

    expect(result.instances).toHaveLength(2);
    expect(result.instances[0]?.availability).toBe('available');
    expect(result.instances[1]?.availability).toBe(online ? 'available' : 'unavailable');
    f.close();
  },
);

test('instance status discovery checks authority before and after its async read', async () => {
  const f = fixture();
  let authorized = false;
  const current = async () => authorized;

  await expect(f.local.instances(current)).rejects.toThrow();
  expect(f.state.statusReads).toBe(0);
  authorized = true;
  f.state.afterStatus = () => {
    authorized = false;
  };
  await expect(f.local.instances(current)).rejects.toThrow();
  expect(f.state.statusReads).toBe(1);
  f.close();
});

test('remote delivery rechecks the originating capability through the keyed relay before acknowledgment', async () => {
  const f = fixture();
  const target = { id: crypto.randomUUID(), key: generalTicket.key };

  f.remote.inbox.register('session', target, allowed);

  const input = capture(REMOTE);
  const result = f.local.capture(input, allowed);

  await waitForCapture(f.remote, target.id);
  await f.remote.inbox.acknowledge('session', { receiverId: target.id, id: input.id });
  expect(await result).toEqual({ id: input.id, delivered: true });
  expect(f.calls.some(({ path }) => path === LINK_EXTENSION_CAPTURE)).toBe(true);
  expect(
    f.calls.filter(({ path }) => path === LINK_EXTENSION_AUTHORIZE).length,
  ).toBeGreaterThanOrEqual(3);
  expect(JSON.stringify(f.calls)).not.toContain('token');
  expect(await f.local.capture(input, allowed)).toEqual({ id: input.id, delivered: true });
  f.close();
});

test.each(['revocation', 'link removal', 'conversation deletion'] as const)(
  'remote pending delivery fails on late %s',
  async (change) => {
    const f = fixture();
    const target = { id: crypto.randomUUID(), key: generalTicket.key };
    let active = true;

    f.remote.inbox.register('session', target, allowed);

    const input = capture(REMOTE);
    const result = f.local.capture(input, async () => active).catch((error: unknown) => error);

    await waitForCapture(f.remote, target.id);

    if (change === 'revocation') active = false;

    if (change === 'link removal') f.state.linked = false;

    if (change === 'conversation deletion') f.state.exists = false;

    expect((await f.remote.inbox.poll('session', target.id)).captures).toEqual([]);
    expect(await result).toBeInstanceOf(Error);
    f.close();
  },
);

test('linked discovery rechecks links after awaiting responses', async () => {
  const f = fixture();

  f.state.afterRequest = () => {
    f.state.linked = false;
  };
  await expect(f.local.conversations(REMOTE, allowed)).rejects.toThrow();
  f.close();
});

const waitForCommand = (service: BrowserExtensionService, pairingId: string, grantId: string) =>
  eventually(async () => (await service.control.poll(pairingId, grantId)).command, {
    message: 'Expected control command',
  });

test('linked control binds the exact destination and conversation and checks authority again after results', async () => {
  const f = fixture();

  try {
    const grant = await f.local.control.grant(
      'pairing',
      { origin: REMOTE, key: generalTicket.key, approve: true },
      allowed,
    );

    await expect(
      f.local.control.execute(generalTicket.key, { type: 'snapshot' }),
    ).rejects.toThrow();
    await expect(f.remote.control.execute('wrong', { type: 'snapshot' })).rejects.toThrow();
    await expect(
      f.local.control.linkedExecute(
        { url: 'https://stranger.example', name: 'Stranger', key: 'fixture' },
        {
          grantId: grant.grantId,
          key: generalTicket.key,
          action: { type: 'snapshot' },
        },
      ),
    ).rejects.toThrow();

    const response = f.remote.control.execute(generalTicket.key, { type: 'click', node: 'e1' });
    const command = await waitForCommand(f.local, 'pairing', grant.grantId);

    expect(command.action).toEqual({ type: 'click', node: 'e1' });
    await f.local.control.result('pairing', {
      id: command.id,
      grantId: grant.grantId,
      output: { type: 'text', text: 'clicked' },
    });
    expect(await response).toEqual({ type: 'text', text: 'clicked' });
    expect(f.calls.filter(({ path }) => path === LINK_EXTENSION_CONTROL_EXECUTE)).toHaveLength(1);
    expect(
      f.calls.filter(({ path }) => path === LINK_EXTENSION_CONTROL_LIST).length,
    ).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(f.calls)).not.toContain('token');
  } finally {
    f.close();
  }
});

test.each(['pairing', 'unlink', 'conversation'] as const)(
  'linked control rejects results after %s revocation without replay',
  async (change) => {
    const f = fixture();
    let active = true;

    try {
      const grant = await f.local.control.grant(
        'pairing',
        { origin: REMOTE, key: generalTicket.key, approve: true },
        async () => active,
      );

      const response = f.remote.control
        .execute(generalTicket.key, { type: 'submit', node: 'e1' })
        .catch((error: unknown) => error);

      const command = await waitForCommand(f.local, 'pairing', grant.grantId);

      if (change === 'pairing') active = false;

      if (change === 'unlink') f.state.linked = false;

      if (change === 'conversation') f.state.exists = false;

      await expect(
        f.local.control.result('pairing', {
          id: command.id,
          grantId: grant.grantId,
          output: { type: 'text', text: 'private page' },
        }),
      ).rejects.toThrow();

      const result = await response;

      expect(
        result instanceof Error ||
          (typeof result === 'object' &&
            result !== null &&
            'code' in result &&
            result.code === 'uncertain'),
      ).toBe(true);
      expect(f.calls.filter(({ path }) => path === LINK_EXTENSION_CONTROL_EXECUTE)).toHaveLength(1);
    } finally {
      f.close();
    }
  },
);

test.each(['pairing', 'unlink'] as const)(
  'linked control ends a grant when its %s goes while the linked Visor is being asked',
  async (change) => {
    const f = fixture();
    let active = true;

    try {
      const { grantId } = await f.local.control.grant(
        'pairing',
        { origin: REMOTE, key: generalTicket.key, approve: true },
        async () => active,
      );

      f.state.afterRequest = () => {
        if (change === 'pairing') active = false;
        else f.state.linked = false;
      };

      await expect(f.local.control.poll('pairing', grantId)).rejects.toThrow('unavailable');

      active = true;
      f.state.linked = true;
      f.state.afterRequest = () => {};
      await expect(f.local.control.poll('pairing', grantId)).rejects.toThrow('unavailable');
    } finally {
      f.close();
    }
  },
);

test('linked control never retries a mutation after losing its response', async () => {
  const f = fixture();

  try {
    const grant = await f.local.control.grant(
      'pairing',
      { origin: REMOTE, key: generalTicket.key, approve: true },
      allowed,
    );

    f.state.afterRequest = (path) => {
      if (path === LINK_EXTENSION_CONTROL_EXECUTE) {
        throw new Error('Fixture dropped the response after execution');
      }
    };

    const response = f.remote.control
      .execute(generalTicket.key, { type: 'click', node: 'e1' })
      .catch((error: unknown) => error);

    const command = await waitForCommand(f.local, 'pairing', grant.grantId);

    await f.local.control.result('pairing', {
      id: command.id,
      grantId: grant.grantId,
      output: { type: 'text', text: 'clicked' },
    });
    expect(await response).toBeInstanceOf(Error);
    expect(f.calls.filter(({ path }) => path === LINK_EXTENSION_CONTROL_EXECUTE)).toHaveLength(1);
    expect((await f.local.control.poll('pairing', grant.grantId)).command).toBeNull();
  } finally {
    f.close();
  }
});

test('approved tab discovery returns bounded page metadata and explicit targets stay in the current conversation', async () => {
  const f = fixture();

  try {
    const page = { sourceOrigin: 'https://fixture.example', title: 'Approved tab' };

    const first = await f.local.control.grant(
      'pairing',
      { origin: REMOTE, key: generalTicket.key, approve: true, page },
      allowed,
    );

    const second = await f.local.control.grant(
      'pairing',
      {
        origin: REMOTE,
        key: generalTicket.key,
        approve: true,
        page: { ...page, title: 'Other approved tab' },
      },
      allowed,
    );

    expect(await f.remote.control.list(generalTicket.key)).toEqual({
      grants: [
        { grantId: first.grantId, page },
        { grantId: second.grantId, page: { ...page, title: 'Other approved tab' } },
      ],
    });
    expect(await f.remote.control.list('another')).toEqual({ grants: [] });
    await expect(
      f.remote.control.execute('another', { type: 'snapshot' }, undefined, first.grantId),
    ).rejects.toThrow();

    const response = f.remote.control.execute(
      generalTicket.key,
      { type: 'snapshot' },
      undefined,
      second.grantId,
    );

    const command = await waitForCommand(f.local, 'pairing', second.grantId);

    expect((await f.local.control.poll('pairing', first.grantId)).command).toBeNull();
    await f.local.control.result('pairing', {
      id: command.id,
      grantId: second.grantId,
      output: { type: 'text', text: 'snapshot' },
    });
    expect(await response).toEqual({ type: 'text', text: 'snapshot' });

    for (const badPage of [
      { ...page, sourceOrigin: 'https://fixture.example/?secret=1' },
      { ...page, sourceOrigin: 'https://user:secret@fixture.example' },
      { ...page, title: 'x'.repeat(301) },
    ]) {
      await expect(
        f.local.control.grant(
          'pairing',
          { origin: REMOTE, key: generalTicket.key, approve: true, page: badPage },
          allowed,
        ),
      ).rejects.toThrow();
    }
  } finally {
    f.close();
  }
});

test('control refuses unlinked destinations, missing conversations, malformed grants and ambiguous tabs', async () => {
  const f = fixture();

  try {
    for (const input of [
      { origin: 'https://unlinked.example', key: generalTicket.key, approve: true },
      { origin: LOCAL, key: 'missing', approve: true },
      { origin: LOCAL, key: generalTicket.key, approve: false },
    ]) {
      await expect(f.local.control.grant('pairing', input, allowed)).rejects.toThrow();
    }

    await f.local.control.grant(
      'pairing',
      { origin: REMOTE, key: generalTicket.key, approve: true },
      allowed,
    );
    await f.remote.control.grant(
      'pairing',
      { origin: REMOTE, key: generalTicket.key, approve: true },
      allowed,
    );
    await expect(
      f.remote.control.execute(generalTicket.key, { type: 'click', node: 'e1' }),
    ).rejects.toThrow();
    expect(f.calls.filter(({ path }) => path === LINK_EXTENSION_CONTROL_EXECUTE)).toHaveLength(0);
  } finally {
    f.close();
  }
});

test('linked grants aggregate local limits independently', async () => {
  const f = fixture();

  try {
    for (let count = 0; count < 20; count++) {
      await f.local.control.grant(
        'pairing',
        { origin: REMOTE, key: generalTicket.key, approve: true },
        allowed,
      );
      await f.remote.control.grant(
        'pairing',
        { origin: REMOTE, key: generalTicket.key, approve: true },
        allowed,
      );
    }

    expect((await f.remote.control.list(generalTicket.key)).grants).toHaveLength(40);
    await f.local.pairings.revoke('pairing');
    expect((await f.remote.control.list(generalTicket.key)).grants).toHaveLength(20);
  } finally {
    f.close();
  }
});

test('linked discovery skips unavailable peers without losing local grants', async () => {
  const f = fixture();

  try {
    const grant = await f.local.control.grant(
      'pairing',
      { origin: LOCAL, key: generalTicket.key, approve: true },
      allowed,
    );

    f.state.afterRequest = (path) => {
      if (path === LINK_EXTENSION_CONTROL_LIST) throw new Error('Not authorized');
    };
    expect(await f.local.control.list(generalTicket.key)).toEqual({
      grants: [{ grantId: grant.grantId }],
    });
  } finally {
    f.close();
  }
});

test('revocation after a linked mutation stays uncertain rather than becoming a refusal', async () => {
  const f = fixture();

  try {
    const grant = await f.local.control.grant(
      'pairing',
      { origin: REMOTE, key: generalTicket.key, approve: true },
      allowed,
    );

    f.state.afterRequest = (path) => {
      if (path === LINK_EXTENSION_CONTROL_EXECUTE) f.local.control.revoke('pairing', grant.grantId);
    };

    const executing = f.remote.control.execute(generalTicket.key, {
      type: 'click',
      node: 'current',
    });

    const command = await waitForCommand(f.local, 'pairing', grant.grantId);

    await f.local.control.result('pairing', {
      grantId: grant.grantId,
      id: command.id,
      output: { type: 'text', text: 'Clicked' },
    });
    expect(await executing).toEqual({ type: 'error', code: 'uncertain' });
    expect(f.calls.filter(({ path }) => path === LINK_EXTENSION_CONTROL_EXECUTE)).toHaveLength(1);
  } finally {
    f.close();
  }
});

test('explicit local grants dispatch without discovering an unresponsive peer', async () => {
  const f = fixture();

  try {
    const grant = await f.local.control.grant(
      'pairing',
      { origin: LOCAL, key: generalTicket.key, approve: true },
      allowed,
    );

    f.state.afterRequest = (path) => {
      if (path === LINK_EXTENSION_CONTROL_LIST) throw new Error('Peer offline');
    };

    const response = f.local.control
      .execute(generalTicket.key, { type: 'click', node: 'e1' }, undefined, grant.grantId)
      .catch((error: unknown) => error);

    const command = await waitForCommand(f.local, 'pairing', grant.grantId);

    await f.local.control.result('pairing', {
      id: command.id,
      grantId: grant.grantId,
      output: { type: 'text', text: 'clicked' },
    });
    expect(await response).toEqual({ type: 'text', text: 'clicked' });
    expect(f.calls).toEqual([]);
  } finally {
    f.close();
  }
});

test('peer discovery cancellation never dispatches a command', async () => {
  const f = fixture();
  const controller = new AbortController();

  try {
    const grant = await f.local.control.grant(
      'pairing',
      { origin: LOCAL, key: generalTicket.key, approve: true },
      allowed,
    );

    f.state.afterRequest = () => controller.abort();
    await expect(
      f.local.control.execute(generalTicket.key, { type: 'snapshot' }, controller.signal),
    ).rejects.toThrow();
    expect((await f.local.control.poll('pairing', grant.grantId)).command).toBeNull();
  } finally {
    f.close();
  }
});

test.each(['grant', 'link'])(
  'a linked action revoked before polling stays undispatched after %s removal',
  async (change) => {
    const f = fixture();

    try {
      const grant = await f.local.control.grant(
        'pairing',
        { origin: REMOTE, key: generalTicket.key, approve: true },
        allowed,
      );

      const response = f.remote.control.execute(generalTicket.key, { type: 'click', node: 'e1' });

      setImmediate(() => {
        f.local.control.revoke('pairing', grant.grantId);

        if (change === 'link') f.state.linked = false;
      });
      expect(await response).toEqual({ type: 'error', code: 'refused' });
      expect(f.calls.filter(({ path }) => path === LINK_EXTENSION_CONTROL_EXECUTE)).toHaveLength(1);
    } finally {
      f.close();
    }
  },
);

test('pairing and revoking an extension tell desktop windows to listen again', async () => {
  const f = fixture();
  let told = 0;
  const stop = f.local.pairings.subscribe(() => told++);

  await expect(
    f.local.pairings.redeem('not-a-code', `chrome-extension://${'a'.repeat(32)}`),
  ).rejects.toThrow();
  expect(told).toBe(0);

  const { id } = await f.local.pairings.redeem(
    (await f.local.pairings.create()).code,
    `chrome-extension://${'a'.repeat(32)}`,
  );

  expect(told).toBe(1);
  await f.local.pairings.revoke(id);
  expect(told).toBe(2);
  stop();
  await f.local.pairings.revoke(id);
  expect(told).toBe(2);
  f.close();
});
