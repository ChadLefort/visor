import { describe, expect, it, mock } from 'bun:test';

import { managedClient, ManagedFailure, type ManagedRunner, selectProvider } from './client';

const docker = { ready: async () => true, workspaces: async () => [] };

// A fixture runner: records what it was asked and answers with the reply it's given.
const fixture = (reply: unknown) => {
  const calls: [string, object][] = [];

  const run: ManagedRunner = async (command, input) => {
    calls.push([command, input]);

    return reply;
  };

  return {
    calls,
    client: managedClient({
      select: async () => ({ name: 'fixture', services: [], launches: () => [] }),
      run,
      docker,
    }),
  };
};

describe('managedClient', () => {
  it('sends the protocol request and parses the result', async () => {
    const { calls, client } = fixture({
      ok: true,
      result: {
        services: [
          { service: 'astro-site', port: 54001, origin: 'http://proj-1.astro-site.repo.localhost' },
        ],
        container: { project: 'pi-proj-1' },
      },
    });

    const started = await client.start({
      workspace: '/w/proj-1',
      services: ['astro-site'],
      mode: 'container',
    });

    expect(started.container?.project).toBe('pi-proj-1');
    expect(calls).toEqual([
      ['start', { workspace: '/w/proj-1', services: ['astro-site'], mode: 'container' }],
    ]);
  });

  it("gives the CLI's own refusal as a ManagedFailure", async () => {
    const { client } = fixture({ ok: false, error: 'This worktree uses container mode.' });

    const failure = client.stop('/w/proj-1');

    await expect(failure).rejects.toBeInstanceOf(ManagedFailure);
    await expect(failure).rejects.toThrow('This worktree uses container mode.');
  });

  it('refuses an answer outside the protocol', async () => {
    const { client } = fixture({ ok: true, result: { stopped: -1 } });

    await expect(client.stop('/w/proj-1')).rejects.toThrow(
      'visor managed stop gave an invalid answer.',
    );
  });

  it('checks a request before running anything', async () => {
    const { calls, client } = fixture({ ok: true, result: { removed: true } });

    await expect(client.remove('relative/path')).rejects.toThrow();
    expect(calls).toEqual([]);
  });

  it('fills in protocol defaults, like no setup files for a prepare', async () => {
    const { calls, client } = fixture({
      ok: true,
      result: { workspace: '/w/proj-1', branch: 'PROJ-1', baseCommit: 'abc123' },
    });

    await client.prepare({
      sourceRepo: '/repo',
      root: '/w',
      name: 'proj-1',
      branch: 'PROJ-1',
      mode: 'container',
      host: 'proj-1',
    });

    expect(calls[0]?.[1]).toMatchObject({ setupFiles: [], mode: 'container', host: 'proj-1' });
  });
});

describe('in-process managed commands', () => {
  const provider = { name: 'personal', services: [], launches: () => [] };

  it("answers with the CLI's provider for the request's repository", async () => {
    const client = managedClient({
      select: selectProvider({ generic: async () => provider }),
      docker,
    });

    expect(await client.services('/w/repo')).toEqual([]);
  });

  it('picks the first provider that claims a repository, and the generic one otherwise', async () => {
    const claimed = { ...provider, name: 'monorepo' };
    const claims = mock((repository: string) => repository === '/w/monorepo');

    const select = selectProvider({
      claimed: [{ claims, load: async () => claimed }],
      generic: async () => provider,
    });

    expect(await select('/w/monorepo')).toBe(claimed);
    expect(await select('/w/site')).toEqual({ ...provider, generic: true });
    expect(claims.mock.calls).toEqual([['/w/monorepo'], ['/w/site']]);
  });
});
