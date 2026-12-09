import { defineTool } from '@earendil-works/pi-durable';
import { int, obj, opt, str } from '@earendil-works/pi-schema';
import type { WebFetchProvider, WebSearchProvider } from '@visor/shared/settings/settings';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';
import { webUrl } from '@visor/shared/wire';
import type { Element, Nodes, Root } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { fromParse5 } from 'hast-util-from-parse5';
import { toMdast } from 'hast-util-to-mdast';
import { toText } from 'hast-util-to-text';
import { gfmToMarkdown } from 'mdast-util-gfm';
import { toMarkdown } from 'mdast-util-to-markdown';
import { parse } from 'parse5';
import * as z from 'zod';

import { publicRequests, publicUrl, resolveHost } from '~/server/browser/local-address';
import type { ResolveHost } from '~/server/browser/local-address';
import { fetchVetted } from '~/server/images/remote-image';
import { textOutput } from '~/server/tools/text-output';

type WebPreferences = {
  webSearchProvider?: WebSearchProvider;
  webFetchProvider?: WebFetchProvider;
};

type WebOptions = {
  /** The owner's environment, read on each call so a restarted backend picks up new keys. */
  env?: () => NodeJS.ProcessEnv;
  preferences?: () => Promise<WebPreferences>;
  fetch?: typeof fetch;
  resolve?: ResolveHost;
};

type SearchResult = { title: string; url: string; description: string };

const PAGE_CHARACTERS = 20_000;
const MAX_BODY_BYTES = 5 * 1024 * 1024;

const NOT_PUBLIC =
  'web_fetch reads only public pages, and this address is on this computer, the local network or another private range, or its name does not resolve. For a local dev server, use the screen tool or curl.';

const NO_SEARCH_KEY =
  'Web search needs BRAVE_SEARCH_API_KEY or FIRECRAWL_API_KEY in the shell profile. Restart the backend after setting one.';

const missingKey = (name: string, service: string) =>
  new Error(
    `Settings choose ${service}, which needs ${name} in the shell profile. Set it and restart the backend, or pick another provider.`,
  );

// Comments, `<noscript>` and `<object>` fallbacks are only noise to an agent.
const IGNORED = { noscript: () => undefined, object: () => undefined };
const NODES = { comment: () => undefined };

const HIDING_STYLE =
  /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\s*(?:!important\s*)?(?:;|$)/i;

// What a reader never sees stays out too, so a page can't slip an agent hidden instructions.
const hidden = ({ properties }: Element) =>
  (properties.hidden !== undefined && properties.hidden !== false) ||
  properties.ariaHidden === 'true' ||
  (typeof properties.style === 'string' && HIDING_STYLE.test(properties.style));

const dropHidden = (node: Root | Element) => {
  node.children = node.children.filter((child) => child.type !== 'element' || !hidden(child));

  for (const child of node.children) if (child.type === 'element') dropHidden(child);
};

const findTitle = (node: Nodes): Element | undefined => {
  if (node.type === 'element' && node.tagName === 'title') return node;

  if (!('children' in node) || (node.type === 'element' && node.tagName === 'svg')) {
    return undefined;
  }

  for (const child of node.children) {
    const title = findTitle(child);

    if (title) return title;
  }

  return undefined;
};

const plainText = (html: string) => toText(fromHtml(html, { fragment: true })).trim();

export const htmlText = (html: string) => {
  // Parsed with scripting on, as a browser reads it, so a `<noscript>` stays out whole.
  const tree = fromParse5(parse(html));

  if (tree.type !== 'root') return { title: '', text: '' };

  const title = findTitle(tree);

  dropHidden(tree);

  const markdown = toMarkdown(toMdast(tree, { handlers: IGNORED, nodeHandlers: NODES }), {
    bullet: '-',
    extensions: [gfmToMarkdown()],
    handlers: { break: () => '\n' },
  });

  return { title: title ? toText(title).trim() : '', text: markdown.trim() };
};

const string = (value: unknown) => (typeof value === 'string' ? value : '');

const snippet = (text: string) => {
  const line = plainText(text).replaceAll(/\s+/g, ' ');

  return line.length > 300 ? `${line.slice(0, 300)}…` : line;
};

const ResultsSchema = z.array(z.unknown()).catch([]);

const ResultSchema = z.object({
  url: z.string(),
  title: z.unknown().optional(),
  description: z.unknown().optional(),
});

const BraveSchema = z.object({ web: z.object({ results: z.unknown().optional() }) });

const FirecrawlSchema = z.object({ data: z.unknown().optional() });

const FirecrawlDataSchema = z.object({ web: z.unknown().optional() });

const ScrapeSchema = z.object({
  data: z.object({
    markdown: z.string(),
    metadata: z.object({ title: z.unknown().optional() }).catch({}),
  }),
});

const results = (items: unknown): SearchResult[] =>
  ResultsSchema.parse(items).flatMap((item) => {
    const result = ResultSchema.safeParse(item);

    return result.success
      ? [
          {
            title: plainText(string(result.data.title)),
            url: result.data.url,
            description: snippet(string(result.data.description)),
          },
        ]
      : [];
  });

const key = (env: NodeJS.ProcessEnv, name: string) => env[name]?.trim() || undefined;

// Errors name the service and status only, never the request headers that carry a key.
const failed = (service: string, response: Response) =>
  new Error(
    `${service} answered ${response.status}${response.statusText ? ` ${response.statusText}` : ''}.`,
  );

const readJson = async (service: string, response: Response) => {
  if (!response.ok) throw failed(service, response);

  return (await response.json()) as unknown;
};

const httpUrl = (value: string) => {
  const url = webUrl(value);

  if (!url) throw new Error('Give a full http or https URL, without a user or password in it.');

  return url.href;
};

export const page = (text: string, offset = 0) => {
  const slice = text.slice(offset, offset + PAGE_CHARACTERS);
  const rest = text.length - offset - slice.length;

  return rest > 0
    ? `${slice}\n\n[${rest} more characters. Call web_fetch again with offset ${offset + slice.length}.]`
    : slice;
};

type Send = (url: string, init: BunFetchRequestInit, signal?: AbortSignal) => Promise<Response>;

const within = (signal?: AbortSignal) =>
  AbortSignal.any([AbortSignal.timeout(45_000), ...(signal ? [signal] : [])]);

type WebClient = {
  env: () => NodeJS.ProcessEnv;
  preferences: () => Promise<WebPreferences>;
  send: Send;
  resolve: ResolveHost;
};

const braveSearch = async (
  send: Send,
  brave: string,
  query: string,
  count: number,
  signal?: AbortSignal,
) => {
  const url = new URL('https://api.search.brave.com/res/v1/web/search');

  url.search = new URLSearchParams({ q: query, count: String(count) }).toString();

  const body = await readJson(
    'Brave Search',
    await send(
      url.href,
      { headers: { Accept: 'application/json', 'X-Subscription-Token': brave } },
      signal,
    ),
  );

  return {
    source: 'Brave Search',
    results: results(BraveSchema.safeParse(body).data?.web.results),
  };
};

const firecrawlSearch = async (
  send: Send,
  firecrawl: string,
  query: string,
  count: number,
  signal?: AbortSignal,
) => {
  const body = await readJson(
    'Firecrawl',
    await send(
      'https://api.firecrawl.dev/v2/search',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${firecrawl}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, limit: count }),
      },
      signal,
    ),
  );

  const data = FirecrawlSchema.safeParse(body).data?.data;
  const web = FirecrawlDataSchema.safeParse(data);

  return { source: 'Firecrawl', results: results(web.success ? web.data.web : data) };
};

const search = async (client: WebClient, query: string, count: number, signal?: AbortSignal) => {
  const brave = key(client.env(), 'BRAVE_SEARCH_API_KEY');
  const firecrawl = key(client.env(), 'FIRECRAWL_API_KEY');

  switch ((await client.preferences()).webSearchProvider) {
    case 'brave':
      if (!brave) throw missingKey('BRAVE_SEARCH_API_KEY', 'Brave Search');

      return braveSearch(client.send, brave, query, count, signal);
    case 'firecrawl':
      if (!firecrawl) throw missingKey('FIRECRAWL_API_KEY', 'Firecrawl');

      return firecrawlSearch(client.send, firecrawl, query, count, signal);
    default:
      if (brave) return braveSearch(client.send, brave, query, count, signal);

      if (firecrawl) return firecrawlSearch(client.send, firecrawl, query, count, signal);

      throw new Error(NO_SEARCH_KEY);
  }
};

const scrape = async (send: Send, url: string, firecrawl: string, signal?: AbortSignal) => {
  const body = await readJson(
    'Firecrawl',
    await send(
      'https://api.firecrawl.dev/v2/scrape',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${firecrawl}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, formats: ['markdown'], onlyMainContent: true }),
      },
      signal,
    ),
  );

  const scraped = ScrapeSchema.safeParse(body);

  if (!scraped.success) throw new Error('Firecrawl returned no page content.');

  const { markdown, metadata } = scraped.data.data;

  return { title: string(metadata.title), text: markdown, source: 'Firecrawl' };
};

const hop = async ({ send, resolve }: WebClient, url: string, signal?: AbortSignal) => {
  let failure: Error | undefined;

  for (const { url: address, headers, tls } of await publicRequests(url, resolve)) {
    try {
      return await send(
        address,
        {
          redirect: 'manual',
          headers: {
            ...headers,
            Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9',
          },
          tls,
        },
        signal,
      );
    } catch (error) {
      failure = error instanceof Error ? error : new Error(String(error), { cause: error });
    }
  }

  if (failure) throw failure;

  return undefined;
};

// oxlint-disable-next-line visor/comments -- fetch follows redirects to private hosts
// Runs outside the sandbox, so every hop is vetted, or a page could redirect to this computer's
// DevTools or the LAN.
const direct = async (client: WebClient, url: string, signal?: AbortSignal) => {
  const deadline = within(signal);

  const response = await fetchVetted(
    url,
    (next) => next,
    (next) => hop(client, next, deadline),
  );

  if (!response) {
    throw new Error(
      'The page redirected to a private address or too many times, which web_fetch does not follow.',
    );
  }

  if (!response.ok) throw failed(new URL(url).host, response);

  const type = response.headers.get('content-type') ?? '';

  if (!/^(text\/|application\/(json|xml|xhtml\+xml))/.test(type)) {
    throw new Error(`The page is ${type || 'not text'}, which web_fetch cannot read.`);
  }

  const bytes = await response.arrayBuffer();

  if (bytes.byteLength > MAX_BODY_BYTES) throw new Error('The page is larger than 5 MB.');

  const body = new TextDecoder().decode(bytes);

  if (!type.includes('html')) return { title: '', text: body, source: 'direct fetch' };

  return { ...htmlText(body), source: 'direct fetch' };
};

const read = async (client: WebClient, url: string, signal?: AbortSignal) => {
  const firecrawl = key(client.env(), 'FIRECRAWL_API_KEY');

  switch ((await client.preferences()).webFetchProvider) {
    case 'direct':
      return direct(client, url, signal);
    case 'firecrawl':
      if (!firecrawl) throw missingKey('FIRECRAWL_API_KEY', 'Firecrawl');

      return scrape(client.send, url, firecrawl, signal);
    default:
      if (!firecrawl) return direct(client, url, signal);

      try {
        return await scrape(client.send, url, firecrawl, signal);
      } catch (error) {
        if (signal?.aborted) throw error;

        return direct(client, url, signal).catch(() => {
          throw error;
        });
      }
  }
};

const webSearchTool = (client: WebClient) =>
  defineTool({
    ...toolRegistration('web_search'),
    description:
      'Search the web. Returns titles, URLs and snippets; read a result with `web_fetch`. Supports operators like site: and quotes.',
    parameters: obj({
      query: str({ minLength: 1, maxLength: 400 }),
      count: opt(int({ minimum: 1, maximum: 20 })),
    }),
    replay: 'safe',
    execute: async (args, _api, context) => {
      const found = await search(client, args.query, args.count ?? 8, context.abortSignal);

      const text = found.results.length
        ? found.results
            .map(
              (result, index) =>
                `${index + 1}. [${result.title || result.url}](${result.url})${result.description ? `\n   ${result.description}` : ''}`,
            )
            .join('\n')
        : 'No results.';

      return textOutput(`${text}\n\n(${found.source})`);
    },
  });

const webFetchTool = (client: WebClient) =>
  defineTool({
    ...toolRegistration('web_fetch'),
    description:
      'Read a public web page as Markdown or text. Long pages come in parts; pass the offset the reply gives to read on.',
    parameters: obj({
      url: str({ minLength: 1, maxLength: 2000 }),
      offset: opt(int({ minimum: 0 })),
    }),
    replay: 'safe',
    execute: async (args, _api, context) => {
      const url = httpUrl(args.url);

      if (!(await publicUrl(url, client.resolve))) throw new Error(NOT_PUBLIC);

      const fetched = await read(client, url, context.abortSignal);

      const heading = [fetched.title && `# ${fetched.title}`, `Source: ${url} (${fetched.source})`]
        .filter(Boolean)
        .join('\n');

      return textOutput(`${heading}\n\n${page(fetched.text, args.offset)}`);
    },
  });

export const createWebTools = (options: WebOptions = {}) => {
  const request = options.fetch ?? fetch;

  const client: WebClient = {
    env: options.env ?? (() => process.env),
    preferences: options.preferences ?? (async (): Promise<WebPreferences> => ({})),
    resolve: options.resolve ?? resolveHost,
    // oxlint-disable-next-line visor/comments -- fetch forwards headers on redirect
    // A redirect would carry a search key's header to wherever it points.
    send: (url, init, signal) =>
      request(url, {
        redirect: 'error',
        ...init,
        signal: within(signal),
      }),
  };

  return [webSearchTool(client), webFetchTool(client)];
};
