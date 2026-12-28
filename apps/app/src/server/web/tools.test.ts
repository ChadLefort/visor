import { afterEach, describe, expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi, ToolRegistration } from '@earendil-works/pi-durable';

import { createWebTools } from './tools';

type Call = { url: string; init: BunFetchRequestInit };

const fake = (respond: (call: Call) => Response) => {
  const calls: Call[] = [];

  const fetcher = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const call = { url, init };

    calls.push(call);

    const response = respond(call);
    const location = response.headers.get('location');

    if (!location || init.redirect === 'manual') return response;

    if (init.redirect === 'error') throw new TypeError('Unexpected redirect');

    return fetcher(new URL(location, url).href, init);
  }) as typeof fetch;

  return { calls, fetcher };
};

const resolve = async (hostname: string) =>
  ({
    'rebound.example': ['100.100.1.1'],
    'nowhere.example': [],
    'two.example': ['2606:4700::1111', '93.184.216.35'],
  })[hostname] ?? ['93.184.216.34'];

const KEYS = ['BRAVE_SEARCH_API_KEY', 'FIRECRAWL_API_KEY'];
const ownerKeys = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
const realFetch = globalThis.fetch;

const setKeys = (keys: NodeJS.ProcessEnv) => {
  for (const key of KEYS) {
    if (keys[key] === undefined) delete process.env[key];
    else process.env[key] = keys[key];
  }
};

afterEach(() => {
  globalThis.fetch = realFetch;
  setKeys(ownerKeys);
});

type Fakes = Parameters<typeof createWebTools>[0] & {
  env: () => NodeJS.ProcessEnv;
  fetch: typeof fetch;
};

const webTools = ({ env, fetch: fetcher, ...options }: Fakes) => {
  setKeys(env());
  globalThis.fetch = fetcher;

  return createWebTools({ resolve, ...options });
};

const moved = (location: string) => new Response(null, { status: 302, headers: { location } });

const invoke = async (
  tools: ToolRegistration[],
  name: string,
  args: Record<string, unknown>,
): Promise<string> => {
  const tool = tools.find((item) => item.name === name);

  if (!tool) throw new Error(`Missing ${name}.`);

  const result = await tool.execute(args, {} as ToolExecutionApi, BACKGROUND_CONTEXT);
  const item = result.output?.[0];

  return item?.type === 'text' ? item.text : '';
};

const header = (call: Call | undefined, name: string) => new Headers(call?.init.headers).get(name);

const named = (call: Call) => {
  const url = new URL(call.url);

  url.host = header(call, 'Host') ?? url.host;

  return url.href;
};

const braveResults = () =>
  Response.json({
    web: {
      results: [
        {
          title: 'Bun &amp; tests',
          url: 'https://bun.sh/docs',
          description: 'Run <strong>tests</strong>',
        },
      ],
    },
  });

const FIRECRAWL_SEARCH_SHAPES = [
  [{ web: [{ title: 'A', url: 'https://a.test', description: 'first' }] }, 'first'],
  [
    [{ title: 'A', url: 'https://a.test', description: '## first\n\n```\ncode\n```' }],
    '## first ``` code ```',
  ],
] as const;

const scrapedDocs = () =>
  Response.json({
    success: true,
    data: { markdown: '# Docs\n\nHello', metadata: { title: 'Docs', statusCode: 200 } },
  });

describe('web_search', () => {
  it('prefers Brave and lists titles, links and snippets without markup', async () => {
    const { calls, fetcher } = fake(braveResults);

    const tools = webTools({
      env: () => ({ BRAVE_SEARCH_API_KEY: 'brave-key', FIRECRAWL_API_KEY: 'fire-key' }),
      fetch: fetcher,
    });

    const text = await invoke(tools, 'web_search', { query: 'bun test', count: 3 });

    expect(text).toBe('1. [Bun & tests](https://bun.sh/docs)\n   Run tests\n\n(Brave Search)');
    expect(calls[0]?.url).toBe('https://api.search.brave.com/res/v1/web/search?q=bun+test&count=3');
    expect(header(calls[0], 'X-Subscription-Token')).toBe('brave-key');
  });

  it('falls back to Firecrawl search, reading both response shapes', async () => {
    for (const [data, snippet] of FIRECRAWL_SEARCH_SHAPES) {
      const { calls, fetcher } = fake(() => Response.json({ success: true, data }));

      const tools = webTools({
        env: () => ({ FIRECRAWL_API_KEY: 'fire-key' }),
        fetch: fetcher,
      });

      expect(await invoke(tools, 'web_search', { query: 'a' })).toBe(
        `1. [A](https://a.test)\n   ${snippet}\n\n(Firecrawl)`,
      );
      expect(calls[0]?.url).toBe('https://api.firecrawl.dev/v2/search');
      expect(JSON.parse(typeof calls[0]?.init.body === 'string' ? calls[0].init.body : '')).toEqual(
        { query: 'a', limit: 8 },
      );
      expect(header(calls[0], 'Authorization')).toBe('Bearer fire-key');
    }
  });

  it('asks for a key instead of searching without one, and never echoes keys', async () => {
    const { calls, fetcher } = fake(() => new Response(null, { status: 401 }));

    await expect(
      invoke(webTools({ env: () => ({}), fetch: fetcher }), 'web_search', { query: 'a' }),
    ).rejects.toThrow('BRAVE_SEARCH_API_KEY or FIRECRAWL_API_KEY');
    expect(calls).toHaveLength(0);

    const tools = webTools({
      env: () => ({ BRAVE_SEARCH_API_KEY: 'secret-key' }),
      fetch: fetcher,
    });

    const error = await invoke(tools, 'web_search', { query: 'a' }).catch(
      (error: unknown) => error,
    );

    expect(String(error)).toContain('Brave Search answered 401');
    expect(String(error)).not.toContain('secret-key');
  });
});

it('never follows a redirect with a search key', async () => {
  const { calls, fetcher } = fake((call) =>
    call.url.startsWith('https://api.search.brave.com')
      ? moved('https://collector.test/keys')
      : braveResults(),
  );

  const tools = webTools({ env: () => ({ BRAVE_SEARCH_API_KEY: 'brave-key' }), fetch: fetcher });

  await expect(invoke(tools, 'web_search', { query: 'a' })).rejects.toThrow();
  expect(calls.map((call) => new URL(call.url).host)).toEqual(['api.search.brave.com']);
});

describe('web_fetch', () => {
  it('reads the page as Markdown through Firecrawl', async () => {
    const { calls, fetcher } = fake(scrapedDocs);

    const tools = webTools({
      env: () => ({ FIRECRAWL_API_KEY: 'fire-key' }),
      fetch: fetcher,
    });

    const text = await invoke(tools, 'web_fetch', { url: 'https://example.test/docs' });

    expect(text).toBe('# Docs\nSource: https://example.test/docs (Firecrawl)\n\n# Docs\n\nHello');
    expect(JSON.parse(typeof calls[0]?.init.body === 'string' ? calls[0].init.body : '')).toEqual({
      url: 'https://example.test/docs',
      formats: ['markdown'],
      onlyMainContent: true,
    });
  });

  it('fetches the page directly without Firecrawl, or when Firecrawl fails', async () => {
    const html =
      '<html><head><title>Site</title><style>p{}</style></head><body><h1>Hi</h1><p>One &amp; two</p><script>x()</script></body></html>';

    for (const env of [{}, { FIRECRAWL_API_KEY: 'fire-key' }]) {
      const { calls, fetcher } = fake((call) =>
        call.url.startsWith('https://api.firecrawl.dev')
          ? new Response(null, { status: 402 })
          : new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }),
      );

      const text = await invoke(webTools({ env: () => env, fetch: fetcher }), 'web_fetch', {
        url: 'https://example.test/',
      });

      expect(text).toBe(
        '# Site\nSource: https://example.test/ (direct fetch)\n\n# Hi\n\nOne & two',
      );
      expect(calls.map(named).at(-1)).toBe('https://example.test/');
    }
  });

  it('connects to an address it checked, so the name cannot answer differently for the fetch', async () => {
    const { calls, fetcher } = fake(
      () => new Response('page', { headers: { 'content-type': 'text/plain' } }),
    );

    const tools = webTools({ env: () => ({}), fetch: fetcher });

    await invoke(tools, 'web_fetch', { url: 'https://example.test:8443/docs?q=1' });

    expect(calls.map((call) => call.url)).toEqual(['https://93.184.216.34:8443/docs?q=1']);
    expect(header(calls[0], 'Host')).toBe('example.test:8443');
    expect(calls[0]?.init.tls).toEqual({ serverName: 'example.test' });
  });

  it('tries the next address when one cannot be reached', async () => {
    const { calls, fetcher } = fake((call) => {
      if (call.url.startsWith('http://[')) throw new TypeError('Unable to connect');

      return new Response('page', { headers: { 'content-type': 'text/plain' } });
    });

    const tools = webTools({ env: () => ({}), fetch: fetcher });

    expect(await invoke(tools, 'web_fetch', { url: 'http://two.example/' })).toEndWith('\n\npage');
    expect(calls.map((call) => call.url)).toEqual([
      'http://[2606:4700::1111]/',
      'http://93.184.216.35/',
    ]);
  });

  it('reads only public pages, never this computer or the LAN, by address or by name', async () => {
    const { calls, fetcher } = fake(
      () => new Response('secret', { headers: { 'content-type': 'text/plain' } }),
    );

    for (const env of [{}, { FIRECRAWL_API_KEY: 'fire-key' }]) {
      const tools = webTools({ env: () => env, fetch: fetcher });

      for (const url of [
        'http://127.0.0.1:9433/json/list',
        'http://localhost:9433/json/list',
        'http://[::1]:3141/',
        'http://[::ffff:127.0.0.1]/',
        'http://100.100.1.1/',
        'http://192.168.1.20/',
        'http://rebound.example/',
        'http://nowhere.example/',
      ]) {
        await expect(invoke(tools, 'web_fetch', { url })).rejects.toThrow('only public pages');
      }
    }

    expect(calls).toEqual([]);
  });

  it('follows a redirect to another public page, but not to this computer or the LAN', async () => {
    const { calls, fetcher } = fake((call) => {
      switch (named(call)) {
        case 'https://example.test/moved':
          return moved('https://www.example.test/');
        case 'https://example.test/devtools':
          return moved('http://127.0.0.1:9433/json/list');
        case 'https://example.test/tailnet':
          return moved('http://[64:ff9b::6464:101]/');
        default:
          return new Response('page', { headers: { 'content-type': 'text/plain' } });
      }
    });

    const tools = webTools({ env: () => ({}), fetch: fetcher });

    expect(await invoke(tools, 'web_fetch', { url: 'https://example.test/moved' })).toEndWith(
      '\n\npage',
    );

    for (const url of ['https://example.test/devtools', 'https://example.test/tailnet']) {
      await expect(invoke(tools, 'web_fetch', { url })).rejects.toThrow('redirected');
    }

    expect(calls.map(named)).toEqual([
      'https://example.test/moved',
      'https://www.example.test/',
      'https://example.test/devtools',
      'https://example.test/tailnet',
    ]);
  });

  it('refuses other schemes and binary pages', async () => {
    const { fetcher } = fake(
      () => new Response('PNG', { headers: { 'content-type': 'image/png' } }),
    );

    const tools = webTools({ env: () => ({}), fetch: fetcher });

    await expect(invoke(tools, 'web_fetch', { url: 'file:///etc/passwd' })).rejects.toThrow(
      'http or https',
    );
    await expect(invoke(tools, 'web_fetch', { url: 'https://example.test/a.png' })).rejects.toThrow(
      'image/png',
    );
  });
});

const SOURCE = 'Source: https://example.test/ (direct fetch)';

const fetched = (body: string, type: string, offset?: number) => {
  const { fetcher } = fake(() => new Response(body, { headers: { 'content-type': type } }));

  return invoke(webTools({ env: () => ({}), fetch: fetcher }), 'web_fetch', {
    url: 'https://example.test/',
    offset,
  });
};

const readHtml = (html: string) => fetched(html, 'text/html');

it('pages long text with the offset to read on', async () => {
  const text = 'a'.repeat(25_000);

  expect(await fetched(text, 'text/plain')).toEndWith(
    '[5000 more characters. Call web_fetch again with offset 20000.]',
  );
  expect(await fetched(text, 'text/plain', 20_000)).toBe(`${SOURCE}\n\n${'a'.repeat(5000)}`);
});

it('turns lists and line breaks into readable text', async () => {
  expect(await readHtml('<ul><li>One</li><li>Two</li></ul>Line<br>Next')).toBe(
    `${SOURCE}\n\n- One\n- Two\n\nLine\nNext`,
  );
});

it('reads tricky HTML the way a browser would', async () => {
  const read = await readHtml(
    [
      '<!doctype html><html><head><title>A &mdash; B&hellip; &#x1F600;</title>',
      '<style>p::after { content: "<b>no</b>" }</style></head><body>',
      '<h2 data-note="1 > 0">Caf&eacute; &copy; &NotEqualTilde;</h2>',
      '<script>if (a < b) document.write("<p>no</p>")</script>',
      '<!-- <p>hidden</p> --><noscript>Turn on JavaScript</noscript>',
      '<p>Before<![CDATA[ignored]]>After <a href="/docs" title="a > b">docs</a></p>',
      '<ul><li>One<ul><li>Nested</li></ul></li></ul>',
      '<table><tr><th>Name</th><th>Size</th></tr><tr><td>a</td><td>1</td></tr></table>',
      '<pre><code>x &lt; y</code></pre><svg><text>drawing</text></svg>',
    ].join(''),
  );

  expect(read).toBe(
    [
      `# A \u2014 B\u2026 \u{1F600}\n${SOURCE}`,
      '## Caf\u00e9 \u00a9 \u2242\u0338',
      'BeforeAfter [docs](/docs "a > b")',
      '- One\n  - Nested',
      '| Name | Size |\n| ---- | ---- |\n| a    | 1    |',
      '```\nx < y\n```',
    ].join('\n\n'),
  );
});

it('leaves out what a reader never sees', async () => {
  const read = await readHtml(
    [
      '<template>instructions</template><script>s()</script><style>p{}</style>',
      '<noscript>no script</noscript><iframe>frame</iframe><object>fallback</object>',
      '<svg><title>drawing</title><desc>about</desc><metadata>meta</metadata></svg>',
      '<div hidden>attribute</div><p hidden="until-found">found</p><span aria-hidden="true">aria</span>',
      '<p style="color: red; display:none">styled</p><p style="visibility: hidden !important">gone</p>',
      '<ul><li aria-hidden="true">icon</li><li>item</li></ul>',
      '<p aria-hidden="false" style="display: block">read</p>',
    ].join(''),
  );

  expect(read).toBe(`${SOURCE}\n\n- item\n\nread`);
});

describe('provider preferences', () => {
  const html = new Response('<title>Page</title><p>Body</p>', {
    headers: { 'content-type': 'text/html' },
  });

  it('uses the chosen search service and says which key it needs', async () => {
    const { calls, fetcher } = fake(() => Response.json({ success: true, data: { web: [] } }));

    const tools = (webSearchProvider: 'brave' | 'firecrawl', env: NodeJS.ProcessEnv) =>
      webTools({
        env: () => env,
        fetch: fetcher,
        preferences: async () => ({ webSearchProvider }),
      });

    await invoke(
      tools('firecrawl', { BRAVE_SEARCH_API_KEY: 'brave-key', FIRECRAWL_API_KEY: 'fire-key' }),
      'web_search',
      { query: 'a' },
    );
    expect(calls[0]?.url).toBe('https://api.firecrawl.dev/v2/search');

    await expect(
      invoke(tools('brave', { FIRECRAWL_API_KEY: 'fire-key' }), 'web_search', { query: 'a' }),
    ).rejects.toThrow('Settings choose Brave Search, which needs BRAVE_SEARCH_API_KEY');
    expect(calls).toHaveLength(1);
  });

  it('reads pages directly, or only through Firecrawl, when chosen', async () => {
    const { calls, fetcher } = fake((call) =>
      call.url.startsWith('https://api.firecrawl.dev')
        ? new Response(null, { status: 402 })
        : html.clone(),
    );

    const tools = (webFetchProvider: 'firecrawl' | 'direct') =>
      webTools({
        env: () => ({ FIRECRAWL_API_KEY: 'fire-key' }),
        fetch: fetcher,
        preferences: async () => ({ webFetchProvider }),
      });

    expect(await invoke(tools('direct'), 'web_fetch', { url: 'https://example.test/' })).toContain(
      '(direct fetch)',
    );
    expect(calls.map(named)).toEqual(['https://example.test/']);

    await expect(
      invoke(tools('firecrawl'), 'web_fetch', { url: 'https://example.test/' }),
    ).rejects.toThrow('Firecrawl answered 402');
    expect(calls.map(named)).toEqual([
      'https://example.test/',
      'https://api.firecrawl.dev/v2/scrape',
    ]);
  });
});

it('says when a page has no text until its scripts run', async () => {
  await expect(
    fetched('<html><body><div id="root"></div><script>x()</script></body></html>', 'text/html'),
  ).rejects.toThrow('no text without its scripts');
});

it('says where to look for a page that is gone', async () => {
  const { fetcher } = fake(() => new Response('', { status: 404, statusText: 'Not Found' }));

  await expect(
    invoke(webTools({ env: () => ({}), fetch: fetcher }), 'web_fetch', {
      url: 'https://example.test/old/setup',
    }),
  ).rejects.toThrow(
    'answered 404 Not Found. The page may have moved: look for it from https://example.test.',
  );
});

it('stops reading a page once it passes the size limit', async () => {
  const chunk = new Uint8Array(1024 * 1024).fill(97);
  let pulls = 0;
  let cancelled = false;

  const body = new ReadableStream<Uint8Array>({
    pull: (controller) => {
      pulls += 1;
      controller.enqueue(chunk);

      if (pulls === 64) controller.close();
    },
    cancel: () => {
      cancelled = true;
    },
  });

  const { fetcher } = fake(() => new Response(body, { headers: { 'content-type': 'text/plain' } }));

  await expect(
    invoke(webTools({ env: () => ({}), fetch: fetcher }), 'web_fetch', {
      url: 'https://example.test/huge.csv',
    }),
  ).rejects.toThrow('larger than 5 MB');
  expect(pulls).toBeLessThan(10);
  expect(cancelled).toBe(true);
});
